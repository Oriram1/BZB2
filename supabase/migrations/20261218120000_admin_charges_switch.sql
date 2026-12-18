-- Admin master switch for every charge on the site. On by default.
--
-- While it is off ("paused"):
--   * publishing a task is free: the quote is 0, insurance is not offered, and
--     the free first task is not used up. Tasks still go through admin review.
--   * an approval publishes the task without charging, even one quoted earlier.
--   * subscriptions are not renewed and no renewal reminders go out. Nobody is
--     expired for not paying, so every subscriber keeps access.
--   * the billing endpoints that take money (task-pay, checkout, plan change,
--     trial) answer 503 charges_paused. Refunds keep working.
--
-- Renewals start the next period at the end of the previous one, so resuming
-- after a long pause would bill the paused months, possibly several times in a
-- row. Instead, turning the switch back on moves every running subscription's
-- period end (and pending retry) forward by the length of the pause: the time
-- is frozen, nobody pays for it and nobody loses days they had paid for.

INSERT INTO public.billing_settings (key, value) VALUES ('charges_enabled', 'on')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.charges_enabled()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT value <> 'off' FROM public.billing_settings WHERE key = 'charges_enabled'), true);
$$;
REVOKE ALL ON FUNCTION public.charges_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.charges_enabled() TO service_role;

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------

-- The quote is 0 while paused. Same keys as before, plus charges_paused.
CREATE OR REPLACE FUNCTION public.task_publish_quote(_user_id UUID, _insurance BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  st public.billing_user_state%ROWTYPE;
  subscriber BOOLEAN;
  free_slot_taken BOOLEAN;
  fee NUMERIC := public.billing_setting_number('task_fee', 3);
  ins NUMERIC := public.billing_setting_number('insurance_fee', 5);
  base NUMERIC := 0;
  uses_free BOOLEAN := false;
  due NUMERIC;
  has_card BOOLEAN;
  pending_payment_count INTEGER;
BEGIN
  SELECT * INTO st FROM public.billing_user_state WHERE user_id = _user_id;
  subscriber := public.has_active_subscription(_user_id);
  SELECT EXISTS (SELECT 1 FROM public.payment_methods WHERE user_id = _user_id) INTO has_card;
  SELECT count(*) INTO pending_payment_count
    FROM public.tasks WHERE creator_id = _user_id AND publish_state = 'pending_payment';

  IF NOT public.charges_enabled() THEN
    RETURN jsonb_build_object(
      'due', 0,
      'task_fee', 0,
      'insurance_fee', 0,
      'fee_amount', 0,
      'free_slot', false,
      'subscriber', subscriber,
      'has_card', has_card,
      'pending_payment_count', pending_payment_count,
      'charges_paused', true
    );
  END IF;

  -- A free slot is also taken while another task of this user is still waiting
  -- for review on it, so two submissions cannot both ride the same free slot.
  free_slot_taken := st.free_task_used_at IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM public.tasks
       WHERE creator_id = _user_id AND uses_free_slot
         AND publish_state IN ('pending_review', 'awaiting_charge', 'pending_payment', 'live')
    );

  IF subscriber THEN
    base := 0;
  ELSIF NOT free_slot_taken THEN
    base := 0;
    uses_free := true;
  ELSE
    base := fee;
  END IF;

  due := base + CASE WHEN COALESCE(_insurance, false) THEN ins ELSE 0 END;

  RETURN jsonb_build_object(
    'due', due,
    'task_fee', base,
    'insurance_fee', CASE WHEN COALESCE(_insurance, false) THEN ins ELSE 0 END,
    'fee_amount', CASE WHEN subscriber THEN 0 ELSE fee END,
    'free_slot', uses_free,
    'subscriber', subscriber,
    'has_card', has_card,
    'pending_payment_count', pending_payment_count
  );
END;
$$;

-- Insurance is bought with the task; while charges are paused it is not sold.
CREATE OR REPLACE FUNCTION public.task_insurance_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.insurance AND (NOT public.task_insurance_enabled() OR NOT public.charges_enabled()) THEN
    NEW.insurance := false;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.task_insurance_gate() FROM PUBLIC, anon, authenticated;

-- Approval while paused publishes without a charge and without using the free
-- first task, whatever the task was quoted when it was sent. A task already
-- paid up front keeps the existing path (the money is in).
CREATE OR REPLACE FUNCTION public.task_review_decide(
  _task_id UUID,
  _admin_id UUID,
  _approve BOOLEAN,
  _note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t public.tasks%ROWTYPE;
  insurance_part NUMERIC;
  free_available BOOLEAN;
  takes_free BOOLEAN;
  new_due NUMERIC;
BEGIN
  PERFORM set_config('app.task_billing_write', '1', true);
  SELECT * INTO t FROM public.tasks WHERE id = _task_id FOR UPDATE;
  IF t.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'task_not_found');
  END IF;
  IF t.publish_state <> 'pending_review' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_pending_review', 'state', t.publish_state);
  END IF;

  IF NOT _approve THEN
    UPDATE public.tasks
       SET publish_state = 'rejected', reviewed_by = _admin_id, reviewed_at = now(), review_note = _note
     WHERE id = t.id;
    RETURN jsonb_build_object('ok', true, 'state', 'rejected', 'user_id', t.creator_id, 'due', 0);
  END IF;

  -- Paid up front (Apple Pay, Google Pay or Bit while waiting for review): the
  -- money is in, so approval publishes it at the price that was paid.
  -- charged_at is cleared on resubmission, so a refund still in flight never counts.
  IF t.payment_mode = 'one_time' AND t.charged_at IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.billing_charges
        WHERE task_id = t.id AND purpose = 'task' AND status = 'paid' AND refunded_at IS NULL
     ) THEN
    UPDATE public.tasks
       SET publish_state = 'live', reviewed_by = _admin_id, reviewed_at = now(), review_note = _note,
           pending_payment_since = NULL, payment_reminded_at = NULL
     WHERE id = t.id
     RETURNING * INTO t;
    PERFORM public.task_went_live(t);
    RETURN jsonb_build_object('ok', true, 'state', 'live', 'user_id', t.creator_id, 'due', 0, 'prepaid', true);
  END IF;

  IF NOT public.charges_enabled() THEN
    UPDATE public.tasks
       SET publish_state = 'live', payment_due = 0, uses_free_slot = false, insurance = false, fee_amount = 0,
           reviewed_by = _admin_id, reviewed_at = now(), review_note = _note,
           pending_payment_since = NULL, payment_reminded_at = NULL
     WHERE id = t.id
     RETURNING * INTO t;
    PERFORM public.task_went_live(t);
    RETURN jsonb_build_object('ok', true, 'state', 'live', 'user_id', t.creator_id, 'due', 0, 'charges_paused', true);
  END IF;

  -- Two approvals for the same person must not both take the free slot.
  PERFORM pg_advisory_xact_lock(hashtextextended(t.creator_id::TEXT, 0));

  -- What is owed apart from the fee: the insurance add-on.
  insurance_part := t.payment_due - CASE WHEN t.uses_free_slot THEN 0 ELSE t.fee_amount END;
  IF insurance_part < 0 THEN insurance_part := 0; END IF;

  -- The free slot is open while it has not been used and no approved task is
  -- still waiting on its charge while holding it.
  free_available := NOT EXISTS (
        SELECT 1 FROM public.billing_user_state WHERE user_id = t.creator_id AND free_task_used_at IS NOT NULL
      )
    AND NOT EXISTS (
        SELECT 1 FROM public.tasks o
         WHERE o.creator_id = t.creator_id AND o.id <> t.id AND o.uses_free_slot
           AND o.publish_state IN ('awaiting_charge', 'pending_payment')
      );

  takes_free := t.fee_amount > 0 AND free_available;
  new_due := insurance_part + CASE WHEN takes_free THEN 0 ELSE t.fee_amount END;

  IF new_due = 0 THEN
    UPDATE public.tasks
       SET publish_state = 'live', payment_due = 0, uses_free_slot = takes_free,
           reviewed_by = _admin_id, reviewed_at = now(), review_note = _note
     WHERE id = t.id
     RETURNING * INTO t;
    PERFORM public.task_went_live(t);
    RETURN jsonb_build_object('ok', true, 'state', 'live', 'user_id', t.creator_id, 'due', 0);
  END IF;

  UPDATE public.tasks
     SET publish_state = CASE WHEN t.payment_mode = 'one_time' THEN 'pending_payment'::public.task_publish_state ELSE 'awaiting_charge'::public.task_publish_state END,
         pending_payment_since = CASE WHEN t.payment_mode = 'one_time' THEN now() ELSE NULL END, payment_due = new_due, uses_free_slot = takes_free,
         reviewed_by = _admin_id, reviewed_at = now(), review_note = _note
   WHERE id = t.id;
  RETURN jsonb_build_object('ok', true, 'state', CASE WHEN t.payment_mode = 'one_time' THEN 'pending_payment' ELSE 'awaiting_charge' END, 'user_id', t.creator_id, 'due', new_due);
END;
$$;

-- ---------------------------------------------------------------------------
-- Subscriptions: nothing is claimed for renewal or reminded while paused.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.billing_claim_due_renewals(_limit INTEGER DEFAULT 50)
RETURNS SETOF public.subscriptions
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.subscriptions s
     SET next_attempt_at = now() + interval '1 hour'
   WHERE public.charges_enabled()
     AND s.id IN (
     SELECT id FROM public.subscriptions
      WHERE status IN ('active', 'past_due')
        AND cancel_at_period_end = false
        AND current_period_end <= now()
        AND (next_attempt_at IS NULL OR next_attempt_at <= now())
      ORDER BY current_period_end
      LIMIT _limit
      FOR UPDATE SKIP LOCKED
   )
  RETURNING s.*;
$$;

CREATE OR REPLACE FUNCTION public.billing_claim_reminders()
RETURNS TABLE (
  subscription_id UUID,
  user_id UUID,
  plan_id TEXT,
  plan_name TEXT,
  amount NUMERIC,
  current_period_end TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.subscriptions s
     SET reminder_for_period_end = s.current_period_end
    FROM public.billing_plans p
   WHERE public.charges_enabled()
     AND p.id = s.plan_id
     AND s.status = 'active'
     AND s.cancel_at_period_end = false
     AND s.current_period_end > now()
     AND s.current_period_end <= now() + make_interval(days => p.renewal_reminder_days)
     AND s.reminder_for_period_end IS DISTINCT FROM s.current_period_end
  RETURNING s.id, s.user_id, s.plan_id, p.name, p.amount, s.current_period_end;
$$;

-- ---------------------------------------------------------------------------
-- What clients see
-- ---------------------------------------------------------------------------

-- Insurance is not offered while charges are paused; the client learns both.
CREATE OR REPLACE FUNCTION public.get_task_fees()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'task_fee', public.billing_setting_number('task_fee', 3),
    'insurance_fee', public.billing_setting_number('insurance_fee', 5),
    'insurance_enabled', public.task_insurance_enabled() AND public.charges_enabled(),
    'charges_enabled', public.charges_enabled()
  );
$$;
REVOKE ALL ON FUNCTION public.get_task_fees() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_task_fees() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_task_fees()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'task_fee', public.billing_setting_number('task_fee', 3),
    'insurance_fee', public.billing_setting_number('insurance_fee', 5),
    'insurance_enabled', public.task_insurance_enabled(),
    'charges_enabled', public.charges_enabled(),
    'charges_paused_at', (SELECT value FROM public.billing_settings WHERE key = 'charges_paused_at'),
    'defaults', jsonb_build_object('task_fee', 3, 'insurance_fee', 5)
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- The admin switch
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_set_charges_enabled(_enabled BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  old_enabled BOOLEAN;
  paused_at TIMESTAMPTZ;
  pause INTERVAL;
  moved INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _enabled IS NULL THEN
    RAISE EXCEPTION 'invalid_value';
  END IF;

  -- Two admins flipping at once must not both shift the subscriptions.
  PERFORM pg_advisory_xact_lock(hashtextextended('charges_enabled', 0));
  old_enabled := public.charges_enabled();
  IF old_enabled = _enabled THEN
    RETURN jsonb_build_object('old', old_enabled, 'new', _enabled, 'changed', false);
  END IF;

  IF NOT _enabled THEN
    INSERT INTO public.billing_settings (key, value, updated_at)
    VALUES ('charges_paused_at', now()::TEXT, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
  ELSE
    paused_at := (SELECT value::TIMESTAMPTZ FROM public.billing_settings WHERE key = 'charges_paused_at');
    pause := now() - COALESCE(paused_at, now());
    IF pause > interval '0' THEN
      UPDATE public.subscriptions
         SET current_period_end = current_period_end + pause,
             next_attempt_at = next_attempt_at + pause
       WHERE status IN ('active', 'past_due')
         AND cancel_at_period_end = false;
      GET DIAGNOSTICS moved = ROW_COUNT;
    END IF;
    DELETE FROM public.billing_settings WHERE key = 'charges_paused_at';
  END IF;

  INSERT INTO public.billing_settings (key, value, updated_at)
  VALUES ('charges_enabled', CASE WHEN _enabled THEN 'on' ELSE 'off' END, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  INSERT INTO public.admin_audit_log (admin_user_id, action, target_identifier, success, details)
  VALUES (auth.uid(), 'set_charges_enabled', 'charges_enabled', true,
          jsonb_build_object('old', old_enabled, 'new', _enabled, 'paused_for', pause::TEXT, 'subscriptions_moved', moved));

  RETURN jsonb_build_object('old', old_enabled, 'new', _enabled, 'changed', true, 'subscriptions_moved', moved);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_charges_enabled(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_charges_enabled(BOOLEAN) TO authenticated;
