-- The admin switch that pauses every charge on the site. Run against a local stack:
--   psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/charges_switch.test.sql
-- Everything runs in one transaction that is rolled back, so it leaves nothing.
BEGIN;

UPDATE public.billing_settings SET value = 'on' WHERE key = 'task_billing';
UPDATE public.billing_settings SET value = '3.00' WHERE key = 'task_fee';
UPDATE public.billing_settings SET value = '5.00' WHERE key = 'insurance_fee';
-- Exercise the enabled path with a test-only approval inside the rolled-back transaction.
INSERT INTO private.insurance_clearance VALUES(true,'fixture','test','test','test','https://example.invalid/policy','test',now(),now()+interval '1 day');
UPDATE public.billing_settings SET value = 'on' WHERE key = 'insurance_enabled';
UPDATE public.billing_settings SET value = 'on' WHERE key = 'charges_enabled';
DELETE FROM public.billing_settings WHERE key = 'charges_paused_at';

CREATE FUNCTION pg_temp.expect(_what TEXT, _ok BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(_ok, false) THEN RAISE EXCEPTION 'FAILED: %', _what; END IF;
  RAISE NOTICE 'ok: %', _what;
END $$;

CREATE FUNCTION pg_temp.mk_user(_email TEXT, _role TEXT DEFAULT 'tasker') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE u UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email, instance_id, aud, role) VALUES (u, _email, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  INSERT INTO private.user_birth_dates(user_id,birth_date) VALUES (u, (CURRENT_DATE - interval '25 years')::date);
  INSERT INTO public.user_roles (user_id, role) VALUES (u, _role::public.app_role);
  RETURN u;
END $$;

CREATE FUNCTION pg_temp.mk_task(_user UUID, _insurance BOOLEAN DEFAULT false) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE t UUID;
BEGIN
  INSERT INTO public.tasks (creator_id, category, name, short_desc, payment, insurance)
  VALUES (_user, 'housework', 'task', 'desc', 50, _insurance) RETURNING id INTO t;
  RETURN t;
END $$;

CREATE FUNCTION pg_temp.act_as(_user UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', _user)::TEXT, true);
END $$;

DO $$
DECLARE
  admin_id UUID; paying UUID; newcomer UUID; outsider UUID; member UUID;
  before_pause UUID; t UUID; r JSONB; row_ public.tasks%ROWTYPE; failed BOOLEAN;
  renewing UUID; leaving UUID; renewing_end TIMESTAMPTZ; leaving_end TIMESTAMPTZ;
BEGIN
  admin_id := pg_temp.mk_user('charges-admin@test.local', 'admin');
  paying := pg_temp.mk_user('charges-paying@test.local');
  newcomer := pg_temp.mk_user('charges-newcomer@test.local');
  outsider := pg_temp.mk_user('charges-outsider@test.local');
  member := pg_temp.mk_user('charges-member@test.local');

  PERFORM pg_temp.expect('switch is on by default', public.charges_enabled());

  -- A payer whose free first task is gone owes the fee while charges are on.
  INSERT INTO public.billing_user_state (user_id, free_task_used_at) VALUES (paying, now() - interval '30 days');
  INSERT INTO public.payment_methods (user_id, token) VALUES (paying, 'tok-charges');
  r := public.task_publish_quote(paying, false);
  PERFORM pg_temp.expect('on: fee is quoted', (r->>'due')::NUMERIC = 3);
  before_pause := pg_temp.mk_task(paying);
  SELECT * INTO row_ FROM public.tasks WHERE id = before_pause;
  PERFORM pg_temp.expect('on: task waits for review owing the fee', row_.publish_state = 'pending_review' AND row_.payment_due = 3);

  -- Running subscriptions: one due for renewal, one cancelled at period end.
  INSERT INTO public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
  VALUES (member, 'quarterly', 'active', now() - interval '91 days', now() - interval '1 day') RETURNING id INTO renewing;
  INSERT INTO public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end)
  VALUES (outsider, 'quarterly', 'active', now() - interval '10 days', now() + interval '80 days', true) RETURNING id INTO leaving;

  -- Only an admin may flip the switch.
  PERFORM pg_temp.act_as(outsider);
  failed := false;
  BEGIN
    PERFORM public.admin_set_charges_enabled(false);
  EXCEPTION WHEN insufficient_privilege THEN failed := true;
  END;
  PERFORM pg_temp.expect('non-admin cannot pause charges', failed);

  PERFORM pg_temp.act_as(admin_id);
  r := public.admin_set_charges_enabled(false);
  PERFORM pg_temp.expect('admin paused charges', (r->>'changed')::BOOLEAN AND NOT public.charges_enabled());
  PERFORM pg_temp.expect('pause start is recorded', EXISTS (SELECT 1 FROM public.billing_settings WHERE key = 'charges_paused_at'));
  PERFORM pg_temp.expect('pause is audited', EXISTS (
    SELECT 1 FROM public.admin_audit_log WHERE admin_user_id = admin_id AND action = 'set_charges_enabled'));
  r := public.admin_set_charges_enabled(false);
  PERFORM pg_temp.expect('pausing twice changes nothing', NOT (r->>'changed')::BOOLEAN);

  -- Publishing is free, insurance is not sold, the free first task is kept.
  r := public.task_publish_quote(paying, true);
  PERFORM pg_temp.expect('paused: quote is free', (r->>'due')::NUMERIC = 0 AND (r->>'charges_paused')::BOOLEAN);
  r := public.get_task_fees();
  PERFORM pg_temp.expect('paused: insurance not offered to clients', NOT (r->>'insurance_enabled')::BOOLEAN AND NOT (r->>'charges_enabled')::BOOLEAN);

  t := pg_temp.mk_task(paying, true);
  SELECT * INTO row_ FROM public.tasks WHERE id = t;
  PERFORM pg_temp.expect('paused: task still waits for review, owes nothing, no insurance',
    row_.publish_state = 'pending_review' AND row_.payment_due = 0 AND NOT row_.insurance AND NOT row_.uses_free_slot);

  t := pg_temp.mk_task(newcomer);
  SELECT * INTO row_ FROM public.tasks WHERE id = t;
  PERFORM pg_temp.expect('paused: newcomer does not ride the free slot', NOT row_.uses_free_slot AND row_.payment_due = 0);
  r := public.task_review_decide(t, admin_id, true, null);
  SELECT * INTO row_ FROM public.tasks WHERE id = t;
  PERFORM pg_temp.expect('paused: approval publishes for free', r->>'state' = 'live' AND row_.publish_state = 'live' AND row_.payment_due = 0);
  PERFORM pg_temp.expect('paused: free first task is still unused', NOT EXISTS (
    SELECT 1 FROM public.billing_user_state WHERE user_id = newcomer AND free_task_used_at IS NOT NULL));

  -- A task quoted before the pause is not charged when approved during it.
  r := public.task_review_decide(before_pause, admin_id, true, null);
  SELECT * INTO row_ FROM public.tasks WHERE id = before_pause;
  PERFORM pg_temp.expect('paused: earlier quote is waived on approval', r->>'state' = 'live' AND row_.payment_due = 0);

  -- No renewal is claimed and no reminder goes out.
  PERFORM pg_temp.expect('paused: no renewal claimed', NOT EXISTS (SELECT 1 FROM public.billing_claim_due_renewals(50)));
  UPDATE public.subscriptions SET current_period_end = now() + interval '2 days' WHERE id = leaving;
  UPDATE public.subscriptions SET cancel_at_period_end = false WHERE id = leaving;
  PERFORM pg_temp.expect('paused: no reminder claimed', NOT EXISTS (SELECT 1 FROM public.billing_claim_reminders()));
  UPDATE public.subscriptions SET cancel_at_period_end = true, current_period_end = now() + interval '80 days' WHERE id = leaving;
  PERFORM pg_temp.expect('paused: the overdue subscriber keeps access', public.has_active_subscription(member));

  -- Resume after ten days: running periods move forward by the pause.
  UPDATE public.billing_settings SET value = (now() - interval '10 days')::TEXT WHERE key = 'charges_paused_at';
  SELECT current_period_end INTO renewing_end FROM public.subscriptions WHERE id = renewing;
  SELECT current_period_end INTO leaving_end FROM public.subscriptions WHERE id = leaving;
  r := public.admin_set_charges_enabled(true);
  PERFORM pg_temp.expect('admin resumed charges', public.charges_enabled() AND (r->>'subscriptions_moved')::INTEGER = 1);
  PERFORM pg_temp.expect('renewing period moved by the pause',
    (SELECT current_period_end FROM public.subscriptions WHERE id = renewing) = renewing_end + interval '10 days');
  PERFORM pg_temp.expect('cancelled-at-period-end period not moved',
    (SELECT current_period_end FROM public.subscriptions WHERE id = leaving) = leaving_end);
  PERFORM pg_temp.expect('pause start cleared', NOT EXISTS (SELECT 1 FROM public.billing_settings WHERE key = 'charges_paused_at'));

  r := public.task_publish_quote(paying, false);
  PERFORM pg_temp.expect('on again: fee is quoted', (r->>'due')::NUMERIC = 3 AND r->>'charges_paused' IS NULL);
  -- It was a day overdue when paused; ten frozen days later it still has nine to run.
  PERFORM pg_temp.expect('on again: the moved period is not billed early', NOT EXISTS (SELECT 1 FROM public.billing_claim_due_renewals(50) WHERE id = renewing));
  UPDATE public.subscriptions SET current_period_end = now() - interval '1 minute', next_attempt_at = NULL WHERE id = renewing;
  INSERT INTO private.renewal_notices (subscription_id, period_end, kind, sent_at) VALUES (renewing, now(), 'final', now() - interval '2 days');
  PERFORM pg_temp.expect('on again: due renewals are claimed', EXISTS (SELECT 1 FROM public.billing_claim_due_renewals(50) WHERE id = renewing));

  PERFORM set_config('request.jwt.claims', '', true);
END $$;

ROLLBACK;
