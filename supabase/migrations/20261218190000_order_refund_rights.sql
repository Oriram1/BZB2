-- Only record actual receipt of the complete disclosure, never infer it from
-- opening checkout, a receipt URL or a successful outbound mail API call.
CREATE TABLE private.order_disclosure_receipts (
  order_id uuid PRIMARY KEY REFERENCES public.payment_orders(id) ON DELETE CASCADE,
  received_at timestamptz NOT NULL CHECK (received_at <= now()),
  document_version text NOT NULL CHECK (btrim(document_version) <> ''),
  evidence_ref text NOT NULL CHECK (btrim(evidence_ref) <> '')
);
CREATE TABLE private.refund_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.payment_orders(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolution text
);
CREATE UNIQUE INDEX one_pending_refund_review ON private.refund_reviews(order_id) WHERE resolved_at IS NULL;
ALTER TABLE private.order_disclosure_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.refund_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.order_disclosure_receipts, private.refund_reviews FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.request_refund_review(_order_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item private.refund_reviews;
BEGIN
  PERFORM 1 FROM public.payment_orders WHERE id=_order_id AND user_id=auth.uid() AND status='paid' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  INSERT INTO private.refund_reviews(order_id) VALUES(_order_id)
    ON CONFLICT (order_id) WHERE resolved_at IS NULL DO UPDATE SET order_id=excluded.order_id
    RETURNING * INTO item;
  RETURN jsonb_build_object('id',item.id,'requested_at',item.requested_at);
END;
$$;
REVOKE ALL ON FUNCTION public.request_refund_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_refund_review(uuid) TO authenticated;

CREATE FUNCTION public.admin_refund_reviews() RETURNS TABLE(
  id uuid, requested_at timestamptz, order_id uuid, user_id uuid, amount numeric,
  kind text, paid_at timestamptz, received_at timestamptz, status text
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY SELECT r.id,r.requested_at,o.id,o.user_id,o.amount,o.kind::text,o.paid_at,d.received_at,o.status::text
    FROM private.refund_reviews r JOIN public.payment_orders o ON o.id=r.order_id
    LEFT JOIN private.order_disclosure_receipts d ON d.order_id=o.id
    WHERE r.resolved_at IS NULL ORDER BY r.requested_at;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_refund_reviews() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_refund_reviews() TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_refund_eligibility(_user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s public.subscriptions; o public.payment_orders;
  receipt timestamptz; last_day date;
BEGIN
  SELECT * INTO s FROM public.subscriptions WHERE user_id=_user_id;
  IF s.id IS NULL OR s.status NOT IN ('active','past_due') OR s.is_trial THEN
    RETURN jsonb_build_object('eligible',false,'reason','no_active_subscription');
  END IF;
  -- Never fall back to an older paid order after a refund or a renewal.
  SELECT * INTO o FROM public.payment_orders WHERE user_id=_user_id AND applied_at IS NOT NULL
    AND error IS DISTINCT FROM 'period_already_paid' ORDER BY applied_at DESC,id DESC LIMIT 1;
  IF o.id IS NULL OR o.status <> 'paid' OR o.paid_at IS NULL OR o.deal_number IS NULL
    OR o.kind <> 'initial' OR o.applied_at <> s.current_period_start OR o.error IS NOT NULL
    OR EXISTS (SELECT FROM public.billing_refund_attempts WHERE target_id=o.id AND target_kind IN ('cancellation','payment_order'))
  THEN RETURN jsonb_build_object('eligible',false,'reason','refund_requires_review'); END IF;
  SELECT received_at INTO receipt FROM private.order_disclosure_receipts WHERE order_id=o.id;
  -- Payment is the commercial minimum. A missing document never creates a
  -- statutory rejection. Later requests go to a person, including holidays.
  last_day := (greatest(o.created_at,o.paid_at,receipt) AT TIME ZONE 'Asia/Jerusalem')::date + 14;
  IF (now() AT TIME ZONE 'Asia/Jerusalem')::date > last_day THEN
    RETURN jsonb_build_object('eligible',false,'reason','refund_requires_review');
  END IF;
  RETURN jsonb_build_object('eligible',true,'order_id',o.id,'deal_number',o.deal_number,
    'amount',o.amount,'paid_at',o.paid_at);
END;
$$;

-- The same unique cancellation claim serializes staff and self-service
-- requests before any external side effect. Validate against current data.
CREATE FUNCTION public.claim_order_refund(_order_id uuid, _user_id uuid, _amount numeric, _staff boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.payment_orders; claim uuid;
BEGIN
  SELECT * INTO o FROM public.payment_orders WHERE id=_order_id AND user_id IS NOT DISTINCT FROM _user_id
    AND status='paid' AND deal_number IS NOT NULL FOR UPDATE;
  IF NOT FOUND OR _staff IS NULL OR _amount < o.amount THEN RETURN NULL; END IF;
  IF NOT _staff AND (public.cancel_refund_eligibility(_user_id)->>'order_id') IS DISTINCT FROM o.id::text THEN RETURN NULL; END IF;
  IF EXISTS (SELECT FROM public.billing_refund_attempts WHERE target_id=o.id AND target_kind='payment_order') THEN RETURN NULL; END IF;
  INSERT INTO public.billing_refund_attempts(user_id,target_kind,target_id,amount)
    VALUES(o.user_id,'cancellation',o.id,_amount) ON CONFLICT DO NOTHING RETURNING id INTO claim;
  RETURN claim;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_order_refund(uuid,uuid,numeric,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_order_refund(uuid,uuid,numeric,boolean) TO service_role;

DROP FUNCTION public.apply_refund_cancellation(uuid,uuid[]);
CREATE FUNCTION public.apply_refund_cancellation(_user_id UUID, _delete_task_ids UUID[], _order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  removed INTEGER;
BEGIN
  PERFORM 1 FROM public.subscriptions s JOIN public.payment_orders o
    ON o.user_id=s.user_id AND o.applied_at=s.current_period_start
    WHERE s.user_id=_user_id AND o.id=_order_id AND o.status='refunded' FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'subscription_changed'; END IF;
  PERFORM set_config('app.task_billing_write', '1', true);
  -- Only tasks nobody has taken, and never the first one.
  DELETE FROM public.tasks t
   WHERE t.creator_id = _user_id
     AND t.id = ANY(COALESCE(_delete_task_ids, ARRAY[]::UUID[]))
     AND t.status = 'open' AND t.accepted_count = 0
     AND t.id IS DISTINCT FROM (SELECT first_task_id FROM public.billing_user_state WHERE user_id = _user_id);
  GET DIAGNOSTICS removed = ROW_COUNT;

  UPDATE public.subscriptions
     SET status = 'canceled', canceled_at = now(), current_period_end = now(),
         cancel_at_period_end = false, next_attempt_at = NULL, pending_plan_id = NULL
   WHERE user_id = _user_id;

  RETURN jsonb_build_object('removed', removed);
END;
$$;
REVOKE ALL ON FUNCTION public.apply_refund_cancellation(uuid,uuid[],uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_refund_cancellation(uuid,uuid[],uuid) TO service_role;

CREATE FUNCTION public.admin_close_refund_review(_id uuid,_resolution text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  IF coalesce(length(btrim(_resolution)),0) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_resolution'; END IF;
  UPDATE private.refund_reviews SET resolved_at=now(),resolution=btrim(_resolution)
    WHERE id=_id AND resolved_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  INSERT INTO public.admin_audit_log(admin_user_id,action,target_identifier,success)
    VALUES(auth.uid(),'refund_review_closed',_id::text,true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_close_refund_review(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_close_refund_review(uuid,text) TO authenticated;
