-- Two ways to cancel a subscription (consumer protection law, sections 13c/13d):
--   period_end  stop the renewal; the paid period stays usable, no refund
--   now         end the service today and refund the unused whole days
--
-- The refund is paid_amount * unused_days / period_days, rounded to agorot.
-- The day of cancellation counts as used. A period that also had a plan-change
-- charge, or an order with any earlier refund attempt, goes to staff review.
-- The service always ends when the customer asks, even if the refund then
-- fails: receiving the notice and paying the money are separate steps.

ALTER TABLE public.billing_refund_attempts DROP CONSTRAINT billing_refund_attempts_target_kind_check;
ALTER TABLE public.billing_refund_attempts ADD CONSTRAINT billing_refund_attempts_target_kind_check
  CHECK (target_kind IN ('cancellation', 'payment_order', 'plan_change', 'prorata'));

ALTER TABLE public.payment_orders ADD COLUMN refunded_amount NUMERIC(10,2)
  CHECK (refunded_amount IS NULL OR refunded_amount > 0);

CREATE TABLE private.subscription_end_choices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  subscription_id uuid,
  plan_id text,
  choice text NOT NULL CHECK (choice IN ('period_end', 'now')),
  chosen_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz NOT NULL,
  order_id uuid REFERENCES public.payment_orders(id),
  paid_amount numeric(10,2),
  period_days integer,
  unused_days integer,
  refund_amount numeric(10,2),
  refund_status text NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'pending', 'succeeded', 'review'))
);
CREATE INDEX subscription_end_choices_user ON private.subscription_end_choices(user_id, chosen_at DESC);
ALTER TABLE private.subscription_end_choices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.subscription_end_choices FROM PUBLIC, anon, authenticated;

-- What ending today would refund. Read-only; the claim below recomputes it.
CREATE FUNCTION public.prorata_quote(_user_id uuid, _at timestamptz DEFAULT now()) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.subscriptions; o public.payment_orders; total int; unused int;
BEGIN
  SELECT * INTO s FROM public.subscriptions WHERE user_id = _user_id;
  IF s.id IS NULL OR s.status <> 'active' OR s.current_period_end <= _at THEN
    RETURN jsonb_build_object('eligible', false, 'reason', 'no_active_subscription');
  END IF;
  IF s.is_trial THEN
    RETURN jsonb_build_object('eligible', true, 'trial', true, 'refund_amount', 0, 'ends_at', _at,
      'period_end', s.current_period_end);
  END IF;
  -- The order that paid for the current period: the latest one applied.
  SELECT * INTO o FROM public.payment_orders WHERE user_id = _user_id AND applied_at IS NOT NULL
    AND error IS DISTINCT FROM 'period_already_paid' ORDER BY applied_at DESC, id DESC LIMIT 1;
  IF o.id IS NULL OR o.status <> 'paid' OR o.deal_number IS NULL OR o.error IS NOT NULL OR o.refunded_amount IS NOT NULL
    OR EXISTS (SELECT FROM public.billing_refund_attempts WHERE target_id = o.id)
    OR EXISTS (SELECT FROM public.billing_charges WHERE user_id = _user_id AND purpose = 'plan_change'
               AND status = 'paid' AND paid_at >= o.paid_at)
  THEN RETURN jsonb_build_object('eligible', false, 'reason', 'refund_requires_review'); END IF;
  total := greatest(1, round(extract(epoch FROM s.current_period_end - s.current_period_start) / 86400)::int);
  unused := least(total, greatest(0, floor(extract(epoch FROM s.current_period_end - _at) / 86400)::int));
  RETURN jsonb_build_object('eligible', true, 'trial', false, 'order_id', o.id, 'deal_number', o.deal_number,
    'paid_amount', o.amount, 'period_days', total, 'unused_days', unused,
    'refund_amount', round(o.amount * unused / total, 2), 'ends_at', _at, 'period_end', s.current_period_end);
END;
$$;
REVOKE ALL ON FUNCTION public.prorata_quote(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prorata_quote(uuid, timestamptz) TO service_role;

-- Ends the subscription now and reserves the refund in one transaction, before
-- any call to Cardcom. Refuses if the amount differs from what the customer saw.
CREATE FUNCTION public.claim_prorata_cancellation(_user_id uuid, _expected_refund numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.subscriptions; q jsonb; refund numeric; attempt uuid; choice uuid;
BEGIN
  SELECT * INTO s FROM public.subscriptions WHERE user_id = _user_id FOR UPDATE;
  q := public.prorata_quote(_user_id);
  IF NOT (q->>'eligible')::boolean THEN RAISE EXCEPTION '%', q->>'reason'; END IF;
  refund := (q->>'refund_amount')::numeric;
  IF _expected_refund IS DISTINCT FROM refund THEN RAISE EXCEPTION 'quote_changed'; END IF;
  IF refund > 0 THEN
    INSERT INTO public.billing_refund_attempts(user_id, target_kind, target_id, transaction_id, amount)
      VALUES (_user_id, 'prorata', (q->>'order_id')::uuid, (q->>'deal_number')::bigint, refund)
      RETURNING id INTO attempt;
  END IF;
  UPDATE public.subscriptions
     SET status = 'canceled', canceled_at = now(), current_period_end = now(),
         cancel_at_period_end = false, next_attempt_at = NULL, pending_plan_id = NULL
   WHERE id = s.id;
  INSERT INTO private.subscription_end_choices(user_id, subscription_id, plan_id, choice, ends_at, order_id,
      paid_amount, period_days, unused_days, refund_amount, refund_status)
    VALUES (_user_id, s.id, s.plan_id, 'now', now(), (q->>'order_id')::uuid, (q->>'paid_amount')::numeric,
      (q->>'period_days')::int, (q->>'unused_days')::int, refund, CASE WHEN refund > 0 THEN 'pending' ELSE 'none' END)
    RETURNING id INTO choice;
  RETURN q || jsonb_build_object('attempt_id', attempt, 'choice_id', choice, 'plan_id', s.plan_id);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_prorata_cancellation(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_prorata_cancellation(uuid, numeric) TO service_role;

-- Records the Cardcom outcome. A failure or unknown outcome goes to the staff
-- refund queue; it is never retried automatically (it may have gone through).
CREATE FUNCTION public.finish_prorata_refund(_choice_id uuid, _attempt_id uuid, _ok boolean, _code integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c private.subscription_end_choices;
BEGIN
  SELECT * INTO c FROM private.subscription_end_choices WHERE id = _choice_id AND refund_status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE public.billing_refund_attempts
     SET status = CASE WHEN _ok THEN 'succeeded' ELSE 'failed' END, response_code = _code, completed_at = now()
   WHERE id = _attempt_id AND status = 'started';
  UPDATE private.subscription_end_choices SET refund_status = CASE WHEN _ok THEN 'succeeded' ELSE 'review' END
   WHERE id = _choice_id;
  IF _ok THEN
    UPDATE public.payment_orders SET refunded_amount = c.refund_amount, refunded_at = now() WHERE id = c.order_id;
  ELSE
    INSERT INTO private.refund_reviews(order_id) VALUES (c.order_id)
      ON CONFLICT (order_id) WHERE resolved_at IS NULL DO NOTHING;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_prorata_refund(uuid, uuid, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_prorata_refund(uuid, uuid, boolean, integer) TO service_role;

CREATE FUNCTION public.record_period_end_choice(_user_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO private.subscription_end_choices(user_id, subscription_id, plan_id, choice, ends_at)
  SELECT user_id, id, plan_id, 'period_end', current_period_end FROM public.subscriptions WHERE user_id = _user_id;
$$;
REVOKE ALL ON FUNCTION public.record_period_end_choice(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_period_end_choice(uuid) TO service_role;

-- A staff full refund must not follow a pro-rata refund of the same order.
CREATE OR REPLACE FUNCTION public.claim_order_refund(_order_id uuid, _user_id uuid, _amount numeric, _staff boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.payment_orders; claim uuid;
BEGIN
  SELECT * INTO o FROM public.payment_orders WHERE id=_order_id AND user_id IS NOT DISTINCT FROM _user_id
    AND status='paid' AND deal_number IS NOT NULL AND refunded_amount IS NULL FOR UPDATE;
  IF NOT FOUND OR _staff IS NULL OR _amount < o.amount THEN RETURN NULL; END IF;
  IF NOT _staff AND (public.cancel_refund_eligibility(_user_id)->>'order_id') IS DISTINCT FROM o.id::text THEN RETURN NULL; END IF;
  IF EXISTS (SELECT FROM public.billing_refund_attempts WHERE target_id=o.id AND target_kind IN ('payment_order','prorata')) THEN RETURN NULL; END IF;
  INSERT INTO public.billing_refund_attempts(user_id,target_kind,target_id,amount)
    VALUES(o.user_id,'cancellation',o.id,_amount) ON CONFLICT DO NOTHING RETURNING id INTO claim;
  RETURN claim;
END;
$$;
