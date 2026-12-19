-- Disputing a charge (an overcharge claim).
--
-- A customer can open a dispute on any of their charges: a subscription order
-- or another charge (task fee, plan change). The dispute keeps when it was
-- opened and the two dates the law sets: the inquiry within 10 business days,
-- a written, reasoned answer within 21. Business days skip Friday and
-- Saturday; public holidays are not counted out, so the dates err early.
-- Staff close each dispute with a written answer, which is emailed and kept;
-- a refund, with any interest and costs, is entered by staff (the amounts the
-- law sets change, so none is fixed here).

CREATE OR REPLACE FUNCTION private.add_business_days(_from timestamptz, _days integer)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  d date := (_from AT TIME ZONE 'Asia/Jerusalem')::date;
  n integer := 0;
BEGIN
  WHILE n < _days LOOP
    d := d + 1;
    IF extract(isodow FROM d) NOT IN (5, 6) THEN n := n + 1; END IF;
  END LOOP;
  RETURN d;
END;
$$;

CREATE TABLE IF NOT EXISTS private.charge_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE DEFAULT ('D-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.payment_orders(id) ON DELETE SET NULL,
  charge_id uuid REFERENCES public.billing_charges(id) ON DELETE SET NULL,
  amount numeric NOT NULL,
  details text NOT NULL CHECK (length(btrim(details)) BETWEEN 5 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  inquiry_due date NOT NULL,
  answer_due date NOT NULL,
  confirmation_sent_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  outcome text CHECK (outcome IN ('overcharge_refunded', 'no_overcharge', 'other')),
  refund_amount numeric CHECK (refund_amount IS NULL OR refund_amount >= 0),
  answer text CHECK (answer IS NULL OR length(btrim(answer)) BETWEEN 10 AND 3000),
  answer_sent_at timestamptz,
  CHECK ((order_id IS NULL) <> (charge_id IS NULL))
);
ALTER TABLE private.charge_disputes ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS charge_disputes_open_idx ON private.charge_disputes (answer_due) WHERE resolved_at IS NULL;
-- One open dispute per charge.
CREATE UNIQUE INDEX IF NOT EXISTS charge_disputes_open_order ON private.charge_disputes (order_id) WHERE resolved_at IS NULL AND order_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS charge_disputes_open_charge ON private.charge_disputes (charge_id) WHERE resolved_at IS NULL AND charge_id IS NOT NULL;

-- Opened by the edge function for the signed-in owner of the charge.
CREATE OR REPLACE FUNCTION public.open_charge_dispute(_user_id uuid, _kind text, _id uuid, _details text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _amount numeric;
  _row private.charge_disputes;
BEGIN
  IF _kind = 'order' THEN
    SELECT amount INTO _amount FROM public.payment_orders
     WHERE id = _id AND user_id = _user_id AND status IN ('paid', 'refunded');
  ELSIF _kind = 'charge' THEN
    SELECT amount INTO _amount FROM public.billing_charges
     WHERE id = _id AND user_id = _user_id AND status IN ('paid', 'refunded');
  END IF;
  IF _amount IS NULL THEN RAISE EXCEPTION 'not_found'; END IF;
  IF (SELECT count(*) FROM private.charge_disputes WHERE user_id = _user_id AND created_at > now() - interval '1 day') >= 5 THEN
    RAISE EXCEPTION 'too_many_disputes';
  END IF;
  BEGIN
    INSERT INTO private.charge_disputes (user_id, order_id, charge_id, amount, details, inquiry_due, answer_due)
    VALUES (_user_id,
            CASE WHEN _kind = 'order' THEN _id END,
            CASE WHEN _kind = 'charge' THEN _id END,
            _amount, btrim(_details),
            private.add_business_days(now(), 10), private.add_business_days(now(), 21))
    RETURNING * INTO _row;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'dispute_already_open';
  END;
  RETURN jsonb_build_object('id', _row.id, 'reference', _row.reference, 'created_at', _row.created_at,
    'amount', _row.amount, 'inquiry_due', _row.inquiry_due, 'answer_due', _row.answer_due);
END;
$$;
REVOKE ALL ON FUNCTION public.open_charge_dispute(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_charge_dispute(uuid, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mark_charge_dispute_mail(_id uuid, _which text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE private.charge_disputes
     SET confirmation_sent_at = CASE WHEN _which = 'confirmation' THEN now() ELSE confirmation_sent_at END,
         answer_sent_at = CASE WHEN _which = 'answer' THEN now() ELSE answer_sent_at END
   WHERE id = _id;
$$;
REVOKE ALL ON FUNCTION public.mark_charge_dispute_mail(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_charge_dispute_mail(uuid, text) TO service_role;

-- Closed by the edge function for an admin; it then emails the answer.
CREATE OR REPLACE FUNCTION public.close_charge_dispute(
  _id uuid, _admin uuid, _outcome text, _refund numeric, _answer text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _row private.charge_disputes;
BEGIN
  IF NOT private.has_role(_admin, 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  IF _outcome = 'overcharge_refunded' AND coalesce(_refund, 0) <= 0 THEN RAISE EXCEPTION 'refund_required'; END IF;
  UPDATE private.charge_disputes
     SET resolved_at = now(), resolved_by = _admin, outcome = _outcome,
         refund_amount = CASE WHEN _outcome = 'overcharge_refunded' THEN _refund END,
         answer = btrim(_answer)
   WHERE id = _id AND resolved_at IS NULL
  RETURNING * INTO _row;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  INSERT INTO public.admin_audit_log (admin_user_id, action, target_user_id, target_identifier, success, details)
  VALUES (_admin, 'charge_dispute_closed', _row.user_id, _row.reference, true,
          jsonb_build_object('outcome', _outcome, 'refund_amount', _row.refund_amount));
  RETURN jsonb_build_object('id', _row.id, 'reference', _row.reference, 'user_id', _row.user_id,
    'amount', _row.amount, 'outcome', _row.outcome, 'refund_amount', _row.refund_amount, 'answer', _row.answer);
END;
$$;
REVOKE ALL ON FUNCTION public.close_charge_dispute(uuid, uuid, text, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_charge_dispute(uuid, uuid, text, numeric, text) TO service_role;

-- The staff queue: open disputes first, by answer date.
CREATE OR REPLACE FUNCTION public.admin_charge_disputes(_include_resolved boolean DEFAULT false)
RETURNS TABLE (
  id uuid, reference text, created_at timestamptz, user_email text, kind text, item_id uuid,
  amount numeric, details text, inquiry_due date, answer_due date,
  resolved_at timestamptz, outcome text, refund_amount numeric, answer text, answer_sent_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT d.id, d.reference, d.created_at, u.email::text,
         CASE WHEN d.order_id IS NOT NULL THEN 'order' ELSE 'charge' END,
         coalesce(d.order_id, d.charge_id), d.amount, d.details, d.inquiry_due, d.answer_due,
         d.resolved_at, d.outcome, d.refund_amount, d.answer, d.answer_sent_at
    FROM private.charge_disputes d
    LEFT JOIN auth.users u ON u.id = d.user_id
   WHERE _include_resolved OR d.resolved_at IS NULL
   ORDER BY d.resolved_at IS NOT NULL, d.answer_due, d.created_at
   LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_charge_disputes(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_charge_disputes(boolean) TO authenticated;
