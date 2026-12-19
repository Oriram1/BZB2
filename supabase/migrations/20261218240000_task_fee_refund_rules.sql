-- When the publication fee of a task comes back.
--
-- The fee pays for publishing. It is returned when that service was not
-- given: the task was rejected, or deleted or cancelled before any worker took
-- it. Once a worker took the task the publication did its job, so deleting or
-- cancelling it no longer returns the fee. Before, deleting returned the fee
-- in every state, even after the task was done, and cancelling never did.
--
-- task_fee_outcome tells the owner, before they act, what will happen.

ALTER TABLE public.task_refunds DROP CONSTRAINT IF EXISTS task_refunds_reason_check;
ALTER TABLE public.task_refunds
  ADD CONSTRAINT task_refunds_reason_check CHECK (reason IN ('deleted', 'rejected', 'cancelled'));

-- A worker took the task: it was accepted at some point, or an application to
-- it was accepted.
CREATE OR REPLACE FUNCTION private.task_was_taken(_task public.tasks)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT _task.accepted_count > 0
      OR _task.status IN ('accepted', 'in_progress', 'completed')
      OR EXISTS (SELECT FROM public.task_applications a WHERE a.task_id = _task.id AND a.status = 'accepted');
$$;

CREATE OR REPLACE FUNCTION public.queue_task_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  paid NUMERIC;
  why TEXT;
BEGIN
  IF OLD.publish_state <> 'rejected' AND NEW.publish_state = 'rejected' THEN
    why := 'rejected';
  ELSIF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
    why := 'deleted';
  ELSIF OLD.status <> 'cancelled' AND NEW.status = 'cancelled' THEN
    why := 'cancelled';
  ELSE
    RETURN NEW;
  END IF;

  -- Deleted or cancelled after a worker took it: the service was given.
  IF why <> 'rejected' AND private.task_was_taken(OLD) THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(sum(amount), 0) INTO paid
    FROM public.billing_charges
   WHERE task_id = NEW.id AND purpose = 'task' AND status = 'paid' AND deal_number IS NOT NULL
     AND refunded_at IS NULL;

  IF paid > 0 THEN
    INSERT INTO public.task_refunds (task_id, user_id, task_name, reason, amount)
    VALUES (NEW.id, NEW.creator_id, NEW.name, why, paid)
    ON CONFLICT (task_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS queue_task_refund ON public.tasks;
CREATE TRIGGER queue_task_refund
  AFTER UPDATE OF archived_at, publish_state, status ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.queue_task_refund();

-- What deleting or cancelling this task would do to its fee, for its owner.
-- paid: the fee charged and not yet returned (0 when nothing was paid).
CREATE OR REPLACE FUNCTION public.task_fee_outcome(_task_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _task public.tasks;
  _paid numeric;
BEGIN
  SELECT * INTO _task FROM public.tasks WHERE id = _task_id;
  IF NOT FOUND OR _task.creator_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_found';
  END IF;
  SELECT coalesce(sum(amount), 0) INTO _paid
    FROM public.billing_charges
   WHERE task_id = _task_id AND purpose = 'task' AND status = 'paid' AND deal_number IS NOT NULL
     AND refunded_at IS NULL
     AND NOT EXISTS (SELECT FROM public.task_refunds r WHERE r.task_id = _task_id);
  RETURN jsonb_build_object('paid', _paid, 'refundable', _paid > 0 AND NOT private.task_was_taken(_task));
END;
$$;
REVOKE ALL ON FUNCTION public.task_fee_outcome(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.task_fee_outcome(uuid) TO authenticated;

-- The claim also says why, so the customer's email can.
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
