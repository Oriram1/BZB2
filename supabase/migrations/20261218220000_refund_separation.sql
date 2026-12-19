-- The full refund inside the cancellation window never depends on another
-- charge. Keeping open tasks after the refund is a separate, optional purchase
-- with its own consent, charged only after the refund. If that charge fails,
-- the refund stands and the unpaid tasks are removed.
--
-- The customer may say why they cancel. "service_problem" (defect, mismatch,
-- non-delivery) never allows any deduction; the reason never blocks a request.

CREATE TABLE private.refund_cancellations (
  order_id uuid PRIMARY KEY REFERENCES public.payment_orders(id),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reason text CHECK (reason IN ('regret', 'service_problem', 'other')),
  note text CHECK (note IS NULL OR length(note) <= 500),
  kept_paid boolean NOT NULL,
  kept_task_ids uuid[] NOT NULL DEFAULT '{}',
  keep_amount numeric(10,2) NOT NULL DEFAULT 0,
  charge_status text NOT NULL DEFAULT 'none' CHECK (charge_status IN ('none', 'pending', 'paid', 'failed', 'unknown'))
);
ALTER TABLE private.refund_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.refund_cancellations FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.record_refund_cancellation(
  _order_id uuid, _user_id uuid, _reason text, _note text, _kept_paid boolean, _kept uuid[], _amount numeric
) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO private.refund_cancellations(order_id, user_id, reason, note, kept_paid, kept_task_ids, keep_amount, charge_status)
  VALUES (_order_id, _user_id, _reason, nullif(btrim(coalesce(_note, '')), ''), _kept_paid, coalesce(_kept, '{}'),
          coalesce(_amount, 0), CASE WHEN _kept_paid AND _amount > 0 THEN 'pending' ELSE 'none' END);
$$;
REVOKE ALL ON FUNCTION public.record_refund_cancellation(uuid,uuid,text,text,boolean,uuid[],numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_refund_cancellation(uuid,uuid,text,text,boolean,uuid[],numeric) TO service_role;

-- Outcome of the optional keep-tasks charge. A failed charge removes the tasks
-- it would have paid for (open, untaken, never the first task). An unknown
-- outcome keeps them and goes to the staff refund queue.
CREATE FUNCTION public.finish_keep_tasks_charge(_order_id uuid, _status text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r private.refund_cancellations; removed integer := 0;
BEGIN
  IF _status NOT IN ('paid', 'failed', 'unknown') THEN RAISE EXCEPTION 'invalid_status'; END IF;
  SELECT * INTO r FROM private.refund_cancellations WHERE order_id = _order_id AND charge_status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE private.refund_cancellations SET charge_status = _status WHERE order_id = _order_id;
  IF _status = 'failed' THEN
    PERFORM set_config('app.task_billing_write', '1', true);
    DELETE FROM public.tasks t
     WHERE t.creator_id = r.user_id AND t.id = ANY(r.kept_task_ids)
       AND t.status = 'open' AND t.accepted_count = 0
       AND t.id IS DISTINCT FROM (SELECT first_task_id FROM public.billing_user_state WHERE user_id = r.user_id);
    GET DIAGNOSTICS removed = ROW_COUNT;
  ELSIF _status = 'unknown' THEN
    INSERT INTO private.refund_reviews(order_id) VALUES (_order_id)
      ON CONFLICT (order_id) WHERE resolved_at IS NULL DO NOTHING;
  END IF;
  RETURN removed;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_keep_tasks_charge(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_keep_tasks_charge(uuid,text) TO service_role;

-- Staff see the stated reason next to each refund review.
DROP FUNCTION public.admin_refund_reviews();
CREATE FUNCTION public.admin_refund_reviews() RETURNS TABLE(
  id uuid, requested_at timestamptz, order_id uuid, user_id uuid, amount numeric,
  kind text, paid_at timestamptz, received_at timestamptz, status text, reason text, keep_charge text
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY SELECT r.id,r.requested_at,o.id,o.user_id,o.amount,o.kind::text,o.paid_at,d.received_at,o.status::text,
      c.reason, c.charge_status
    FROM private.refund_reviews r JOIN public.payment_orders o ON o.id=r.order_id
    LEFT JOIN private.order_disclosure_receipts d ON d.order_id=o.id
    LEFT JOIN private.refund_cancellations c ON c.order_id=o.id
    WHERE r.resolved_at IS NULL ORDER BY r.requested_at;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_refund_reviews() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_refund_reviews() TO authenticated;
