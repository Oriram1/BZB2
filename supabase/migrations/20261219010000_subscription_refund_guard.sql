-- One durable reservation per order, including uncertain outcomes. The
-- payment_order and plan_change rows are individual transfers, not new claims.
CREATE UNIQUE INDEX subscription_refund_once ON public.billing_refund_attempts(target_id)
  WHERE target_kind IN ('cancellation','prorata');
-- No second base transfer, including a worker bypassing the batch insert.
CREATE UNIQUE INDEX subscription_base_transfer_once ON public.billing_refund_attempts(target_id)
  WHERE target_kind IN ('payment_order','prorata');
ALTER TABLE public.payment_orders ADD CONSTRAINT refund_within_payment
  CHECK (refunded_amount IS NULL OR refunded_amount <= amount);
ALTER TABLE public.billing_refund_attempts
  ADD COLUMN staff_request boolean NOT NULL DEFAULT false,
  ADD COLUMN review_raised_at timestamptz;

-- The processor receives the original transaction number. Check each transfer
-- against its own source, even when the batch includes paid plan upgrades.
CREATE FUNCTION private.validate_refund_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.target_kind='plan_change' THEN
    PERFORM 1 FROM public.billing_charges WHERE id=NEW.target_id AND purpose='plan_change'
      AND user_id=NEW.user_id AND status='paid' AND refunded_at IS NULL
      AND deal_number=NEW.transaction_id AND amount=NEW.amount FOR UPDATE;
  ELSIF NEW.target_kind IN ('payment_order','prorata') THEN
    PERFORM 1 FROM public.payment_orders WHERE id=NEW.target_id AND user_id IS NOT DISTINCT FROM NEW.user_id
      AND status='paid' AND refunded_amount IS NULL AND deal_number=NEW.transaction_id
      AND (amount=NEW.amount OR (NEW.target_kind='prorata' AND NEW.amount <= amount)) FOR UPDATE;
  ELSE
    RETURN NEW;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund_requires_review'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validate_refund_source BEFORE INSERT ON public.billing_refund_attempts
  FOR EACH ROW EXECUTE FUNCTION private.validate_refund_source();

CREATE OR REPLACE FUNCTION public.claim_order_refund(_order_id uuid, _user_id uuid, _amount numeric, _staff boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.payment_orders; claim uuid; total numeric;
BEGIN
  SELECT * INTO o FROM public.payment_orders WHERE id=_order_id AND user_id IS NOT DISTINCT FROM _user_id
    AND status='paid' AND deal_number IS NOT NULL AND refunded_amount IS NULL FOR UPDATE;
  IF NOT FOUND OR _staff IS NULL THEN RETURN NULL; END IF;
  total := o.amount;
  IF NOT _staff THEN
    IF (public.cancel_refund_eligibility(_user_id)->>'order_id') IS DISTINCT FROM o.id::text THEN RETURN NULL; END IF;
    SELECT o.amount + coalesce(sum(amount),0) INTO total FROM public.billing_charges
      WHERE user_id=_user_id AND purpose='plan_change' AND status='paid' AND refunded_at IS NULL
        AND paid_at >= o.paid_at AND deal_number IS NOT NULL;
  END IF;
  IF _amount IS DISTINCT FROM total OR EXISTS (
    SELECT FROM public.billing_refund_attempts WHERE target_id=o.id AND target_kind='payment_order'
  ) THEN RETURN NULL; END IF;
  INSERT INTO public.billing_refund_attempts(user_id,target_kind,target_id,amount,staff_request)
    VALUES(o.user_id,'cancellation',o.id,total,_staff) ON CONFLICT DO NOTHING RETURNING id INTO claim;
  RETURN claim;
END;
$$;

-- Record uncertain or interrupted operations in the existing staff inbox.
-- A completed review never authorizes another automatic transfer.
CREATE FUNCTION public.flag_refund_review(_claim uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE oid uuid;
BEGIN
  UPDATE public.billing_refund_attempts SET review_raised_at=now()
    WHERE id=_claim AND target_kind IN ('cancellation','prorata') AND review_raised_at IS NULL
    RETURNING target_id INTO oid;
  IF FOUND THEN
    INSERT INTO private.refund_reviews(order_id) VALUES(oid)
      ON CONFLICT (order_id) WHERE resolved_at IS NULL DO NOTHING;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.flag_refund_review(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.flag_refund_review(uuid) TO service_role;

-- A crashed worker cannot run its catch block. Reconcile, never resubmit.
CREATE FUNCTION private.alert_stalled_refunds() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT public.flag_refund_review(id) FROM public.billing_refund_attempts
    WHERE target_kind IN ('cancellation','prorata') AND review_raised_at IS NULL
      AND (status='failed' OR (status='started' AND created_at < now()-interval '10 minutes'));
$$;
REVOKE ALL ON FUNCTION private.alert_stalled_refunds() FROM PUBLIC, anon, authenticated;
SELECT cron.schedule('alert-stalled-refunds','*/5 * * * *','SELECT private.alert_stalled_refunds()');

CREATE OR REPLACE FUNCTION public.claim_prorata_cancellation(_user_id uuid, _expected_refund numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.subscriptions; q jsonb; refund numeric; attempt uuid; choice uuid;
BEGIN
  SELECT * INTO s FROM public.subscriptions WHERE user_id = _user_id FOR UPDATE;
  q := public.prorata_quote(_user_id);
  IF NOT (q->>'eligible')::boolean THEN RAISE EXCEPTION '%', q->>'reason'; END IF;
  IF NOT s.is_trial THEN
    PERFORM 1 FROM public.payment_orders WHERE id=(q->>'order_id')::uuid AND user_id=_user_id
      AND status='paid' AND refunded_amount IS NULL FOR UPDATE;
    IF NOT FOUND OR EXISTS (SELECT FROM public.billing_refund_attempts WHERE target_id=(q->>'order_id')::uuid)
      THEN RAISE EXCEPTION 'refund_requires_review'; END IF;
  END IF;
  refund := (q->>'refund_amount')::numeric;
  IF _expected_refund IS DISTINCT FROM refund THEN RAISE EXCEPTION 'quote_changed'; END IF;
  IF refund > 0 THEN
    INSERT INTO public.billing_refund_attempts(user_id, target_kind, target_id, transaction_id, amount)
      VALUES (_user_id, 'prorata', (q->>'order_id')::uuid, (q->>'deal_number')::bigint, refund)
      ON CONFLICT DO NOTHING RETURNING id INTO attempt;
    IF attempt IS NULL THEN RAISE EXCEPTION 'refund_requires_review'; END IF;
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
CREATE OR REPLACE FUNCTION public.finish_prorata_refund(_choice_id uuid, _attempt_id uuid, _ok boolean, _code integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c private.subscription_end_choices;
BEGIN
  SELECT * INTO c FROM private.subscription_end_choices WHERE id = _choice_id AND refund_status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE public.billing_refund_attempts
     SET status = CASE WHEN _ok THEN 'succeeded' ELSE 'failed' END, response_code = _code, completed_at = now()
   WHERE id = _attempt_id AND status = 'started' AND target_kind='prorata'
     AND target_id=c.order_id AND amount=c.refund_amount;
  IF NOT FOUND THEN RAISE EXCEPTION 'refund_attempt_mismatch'; END IF;
  UPDATE private.subscription_end_choices SET refund_status = CASE WHEN _ok THEN 'succeeded' ELSE 'review' END
   WHERE id = _choice_id;
  IF _ok THEN
    UPDATE public.payment_orders SET refunded_amount = c.refund_amount, refunded_at = now() WHERE id = c.order_id;
  ELSE
    PERFORM public.flag_refund_review(_attempt_id);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_prorata_refund(uuid, uuid, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_prorata_refund(uuid, uuid, boolean, integer) TO service_role;

DROP FUNCTION public.admin_refund_reviews();
CREATE FUNCTION public.admin_refund_reviews() RETURNS TABLE(
  id uuid, requested_at timestamptz, order_id uuid, user_id uuid, amount numeric,
  kind text, paid_at timestamptz, received_at timestamptz, status text, reason text, keep_charge text, refund_alert boolean, refunded_amount numeric
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY SELECT r.id,r.requested_at,o.id,o.user_id,o.amount,o.kind::text,o.paid_at,d.received_at,o.status::text,
      c.reason, c.charge_status,
      EXISTS (SELECT FROM public.billing_refund_attempts a WHERE a.target_id=o.id AND a.review_raised_at IS NOT NULL),
      o.refunded_amount
    FROM private.refund_reviews r JOIN public.payment_orders o ON o.id=r.order_id
    LEFT JOIN private.order_disclosure_receipts d ON d.order_id=o.id
    LEFT JOIN private.refund_cancellations c ON c.order_id=o.id
    WHERE r.resolved_at IS NULL ORDER BY r.requested_at;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_refund_reviews() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_refund_reviews() TO authenticated;
