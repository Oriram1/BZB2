ALTER TABLE private.charge_disputes
 ADD COLUMN found_at timestamptz,
 ADD COLUMN refund_due date,
 ADD COLUMN manual_by uuid,
 ADD COLUMN proof text,
 ADD COLUMN verified_amount numeric;

CREATE UNIQUE INDEX dispute_manual_proof_once ON private.charge_disputes(lower(btrim(proof))) WHERE proof IS NOT NULL;
CREATE UNIQUE INDEX dispute_order_once ON private.charge_disputes(order_id) WHERE found_at IS NOT NULL;
CREATE UNIQUE INDEX dispute_charge_once ON private.charge_disputes(charge_id) WHERE found_at IS NOT NULL;

-- Only completed, matched transfers count. A batch can include several payments.
CREATE FUNCTION private.dispute_credit(d private.charge_disputes) RETURNS numeric
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN d.order_id IS NOT NULL THEN (
   SELECT o.refunded_amount FROM public.payment_orders o
   WHERE o.id=d.order_id AND o.user_id=d.user_id AND o.refunded_at IS NOT NULL
     AND EXISTS(SELECT FROM public.billing_refund_attempts a WHERE a.target_id=o.id
       AND a.status='succeeded' AND a.completed_at IS NOT NULL AND a.amount=o.refunded_amount
       AND ((a.target_kind IN ('payment_order','prorata') AND a.transaction_id=o.deal_number)
         OR (a.target_kind='cancellation' AND a.staff_request)))
 ) ELSE (
   SELECT c.amount FROM public.billing_charges c WHERE c.id=d.charge_id AND c.user_id=d.user_id
    AND c.status='refunded' AND c.refunded_at IS NOT NULL AND c.deal_number IS NOT NULL
    AND ((c.purpose='task' AND EXISTS(SELECT FROM public.task_refunds t
      WHERE t.task_id=c.task_id AND t.status='succeeded' AND t.completed_at IS NOT NULL))
     OR EXISTS(SELECT FROM public.billing_refund_attempts a WHERE a.target_id=c.id
       AND a.target_kind='plan_change' AND a.transaction_id=c.deal_number AND a.amount=c.amount
       AND a.status='succeeded' AND a.completed_at IS NOT NULL))
 ) END
$$;
REVOKE ALL ON FUNCTION private.dispute_credit(private.charge_disputes) FROM PUBLIC;

-- A finding starts the clock only once. A separate explicit reservation is
-- required BEFORE going outside the system to pay manually.
CREATE FUNCTION public.mark_dispute_overcharge(_id uuid, _manual boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d private.charge_disputes; task uuid;
BEGIN
 IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'forbidden'; END IF;
 SELECT * INTO d FROM private.charge_disputes WHERE id=_id AND resolved_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
 IF EXISTS(SELECT FROM private.charge_disputes x WHERE x.id<>d.id AND (x.order_id=d.order_id OR x.charge_id=d.charge_id)
    AND (x.outcome='overcharge_refunded' OR x.found_at IS NOT NULL)) THEN RAISE EXCEPTION 'already_refunded'; END IF;
 IF _manual THEN
   IF d.found_at IS NULL OR d.manual_by IS NOT NULL THEN RAISE EXCEPTION 'manual_unavailable'; END IF;
   IF d.order_id IS NOT NULL THEN
     PERFORM 1 FROM public.payment_orders WHERE id=d.order_id AND status='paid' AND refunded_amount IS NULL AND refunded_at IS NULL FOR UPDATE;
   ELSE
     SELECT task_id INTO task FROM public.billing_charges WHERE id=d.charge_id AND status='paid' AND refunded_at IS NULL FOR UPDATE;
   END IF;
   IF NOT FOUND OR EXISTS(SELECT FROM public.billing_refund_attempts WHERE target_id=coalesce(d.order_id,d.charge_id))
     OR EXISTS(SELECT FROM public.task_refunds WHERE task_id=task AND status<>'requested')
     THEN RAISE EXCEPTION 'manual_unavailable'; END IF;
   UPDATE private.charge_disputes SET manual_by=auth.uid() WHERE id=d.id;
 ELSE
   IF d.found_at IS NOT NULL THEN RETURN; END IF;
   UPDATE private.charge_disputes SET found_at=now(),refund_due=private.add_business_days(now(),4) WHERE id=d.id;
 END IF;
 INSERT INTO public.admin_audit_log(admin_user_id,action,target_user_id,target_identifier,success)
 VALUES(auth.uid(),CASE WHEN _manual THEN 'manual_dispute_reserved' ELSE 'overcharge_found' END,d.user_id,d.reference,true);
END $$;
REVOKE ALL ON FUNCTION public.mark_dispute_overcharge(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mark_dispute_overcharge(uuid,boolean) TO authenticated;

-- Take the same payment lock in both directions, including batch reservations.
CREATE FUNCTION private.prevent_duplicate_dispute_credit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.target_kind='plan_change' THEN
   PERFORM 1 FROM public.billing_charges WHERE id=NEW.target_id FOR UPDATE;
 ELSE
   PERFORM 1 FROM public.payment_orders WHERE id=NEW.target_id FOR UPDATE;
 END IF;
 IF EXISTS(SELECT FROM private.charge_disputes WHERE manual_by IS NOT NULL
   AND (order_id=NEW.target_id OR charge_id=NEW.target_id)) THEN RAISE EXCEPTION 'refund_requires_review'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.prevent_duplicate_dispute_credit() FROM PUBLIC;
CREATE TRIGGER dispute_manual_guard BEFORE INSERT ON public.billing_refund_attempts
 FOR EACH ROW EXECUTE FUNCTION private.prevent_duplicate_dispute_credit();

-- Guard the old close RPC too. Never accept a client-supplied amount as evidence.
CREATE FUNCTION private.check_dispute_closure() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.outcome='overcharge_refunded' THEN
   IF OLD.found_at IS NULL THEN RAISE EXCEPTION 'finding_required'; END IF;
   NEW.verified_amount:=private.dispute_credit(OLD);
   IF OLD.manual_by IS NOT NULL THEN
     IF OLD.manual_by<>NEW.resolved_by OR NEW.verified_amount IS NOT NULL OR OLD.proof IS NULL
       THEN RAISE EXCEPTION 'proof_required'; END IF;
   ELSIF NEW.verified_amount IS NULL OR NEW.refund_amount < NEW.verified_amount
     OR (NEW.refund_amount > NEW.verified_amount AND OLD.proof IS NULL) THEN
     RAISE EXCEPTION 'proof_required';
   END IF;
 ELSIF OLD.found_at IS NOT NULL THEN RAISE EXCEPTION 'refund_required';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.check_dispute_closure() FROM PUBLIC;
CREATE TRIGGER verify_dispute_closure BEFORE UPDATE OF resolved_at ON private.charge_disputes
 FOR EACH ROW WHEN (OLD.resolved_at IS NULL AND NEW.resolved_at IS NOT NULL)
 EXECUTE FUNCTION private.check_dispute_closure();

CREATE FUNCTION public.close_charge_dispute(_id uuid,_admin uuid,_outcome text,_refund numeric,_answer text,_proof text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(private.has_role(_admin,'admin'),false) THEN RAISE EXCEPTION 'forbidden'; END IF;
 IF _outcome<>'overcharge_refunded' OR _proof IS NULL OR btrim(_proof) !~ '^[a-zA-Z0-9][-a-zA-Z0-9_./]{5,79}$'
   THEN RAISE EXCEPTION 'proof_required'; END IF;
 UPDATE private.charge_disputes SET proof=btrim(_proof) WHERE id=_id AND resolved_at IS NULL;
 RETURN public.close_charge_dispute(_id,_admin,_outcome,_refund,_answer);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'proof_used';
END $$;
REVOKE ALL ON FUNCTION public.close_charge_dispute(uuid,uuid,text,numeric,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.close_charge_dispute(uuid,uuid,text,numeric,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.task_refund_claim(_refund_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.task_refunds%ROWTYPE;
  charges JSONB;
BEGIN
  UPDATE public.task_refunds SET status = 'started'
   WHERE id = _refund_id AND status = 'requested'
   RETURNING * INTO r;
  IF r.id IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.billing_charges WHERE task_id=r.task_id AND purpose='task' ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT FROM public.billing_charges c JOIN private.charge_disputes d ON d.charge_id=c.id
             WHERE c.task_id=r.task_id AND c.purpose='task' AND d.manual_by IS NOT NULL) THEN
    UPDATE public.task_refunds SET status='failed',error='manual_dispute_review',completed_at=now() WHERE id=r.id;
    RETURN NULL;
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'deal_number', deal_number)), '[]'::JSONB)
    INTO charges
    FROM public.billing_charges
   WHERE task_id = r.task_id AND purpose = 'task' AND status = 'paid' AND deal_number IS NOT NULL
     AND refunded_at IS NULL;
  RETURN jsonb_build_object('id', r.id, 'user_id', r.user_id, 'task_id', r.task_id, 'task_name', r.task_name,
                            'amount', r.amount, 'reason', r.reason, 'charges', charges);
END;
$$;
REVOKE ALL ON FUNCTION public.task_refund_claim(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.task_refund_claim(UUID) TO service_role;
DROP FUNCTION public.admin_charge_disputes(boolean);
CREATE OR REPLACE FUNCTION public.admin_charge_disputes(_include_resolved boolean DEFAULT false)
RETURNS TABLE (
  id uuid, reference text, created_at timestamptz, user_email text, kind text, item_id uuid,
  amount numeric, details text, inquiry_due date, answer_due date,
  resolved_at timestamptz, outcome text, refund_amount numeric, answer text, answer_sent_at timestamptz,
  found_at timestamptz, refund_due date, urgent boolean, reserved boolean, mine boolean, credit numeric, proof text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(), 'admin'),false) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT d.id, d.reference, d.created_at, u.email::text,
         CASE WHEN d.order_id IS NOT NULL THEN 'order' ELSE 'charge' END,
         coalesce(d.order_id, d.charge_id), d.amount, d.details, d.inquiry_due, d.answer_due,
         d.resolved_at, d.outcome, d.refund_amount, d.answer, d.answer_sent_at,
         d.found_at,d.refund_due,d.refund_due<=private.add_business_days(now(),1) AND d.resolved_at IS NULL,
         d.manual_by IS NOT NULL,d.manual_by=auth.uid(),coalesce(d.verified_amount,private.dispute_credit(d)),d.proof
    FROM private.charge_disputes d
    LEFT JOIN auth.users u ON u.id = d.user_id
   WHERE _include_resolved OR d.resolved_at IS NULL
   ORDER BY d.resolved_at IS NOT NULL, least(d.refund_due,d.answer_due), d.created_at
   LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_charge_disputes(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_charge_disputes(boolean) TO authenticated;

CREATE FUNCTION public.due_dispute_count() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(*)::integer FROM private.charge_disputes
 WHERE private.has_role(auth.uid(),'admin') AND resolved_at IS NULL AND refund_due<=private.add_business_days(now(),1)
$$;
REVOKE ALL ON FUNCTION public.due_dispute_count() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.due_dispute_count() TO authenticated;
