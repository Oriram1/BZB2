-- Renewal notices that a renewal depends on.
--
-- * An early notice for long plans (annual by default, 45 days before the
--   period ends), on top of the existing final notice (3 or 7 days before).
-- * Every notice is recorded per subscription period.
-- * A renewal is charged only if the notices it needs went out in time: the
--   early one at least 30 days before the period ends, the final one at least
--   a day before. Otherwise the subscription ends at the period end with no
--   charge, and the customer is told why.
-- * The wording of the renewal consent the customer accepted is recorded with
--   each checkout and free month.
-- * Staff set the notice days per plan.

ALTER TABLE public.billing_plans
  ADD COLUMN IF NOT EXISTS early_reminder_days integer;

-- The early notice belongs in the 60-30 day window before the end; the final
-- one must leave the cron time to send it more than a day before the end.
UPDATE public.billing_plans SET early_reminder_days = 45 WHERE id = 'annual' AND early_reminder_days IS NULL;
UPDATE public.billing_plans SET renewal_reminder_days = 2 WHERE renewal_reminder_days < 2;
ALTER TABLE public.billing_plans
  DROP CONSTRAINT IF EXISTS billing_plans_early_reminder_days_range,
  ADD CONSTRAINT billing_plans_early_reminder_days_range
    CHECK (early_reminder_days IS NULL OR early_reminder_days BETWEEN 35 AND 60),
  DROP CONSTRAINT IF EXISTS billing_plans_renewal_reminder_days_range,
  ADD CONSTRAINT billing_plans_renewal_reminder_days_range
    CHECK (renewal_reminder_days BETWEEN 2 AND 30);

-- Periods that began before this rule existed never had an early notice
-- planned, so only later periods need one.
INSERT INTO public.billing_settings (key, value)
VALUES ('renewal_notice_enforced_from', now()::text)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS private.renewal_notices (
  subscription_id uuid NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  period_end timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('early', 'final')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, period_end, kind)
);
ALTER TABLE private.renewal_notices ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS private.renewal_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id text NOT NULL,
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 40),
  source text NOT NULL CHECK (source IN ('checkout', 'trial')),
  ref_id uuid NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, ref_id)
);
ALTER TABLE private.renewal_consents ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS renewal_consents_user_idx ON private.renewal_consents (user_id, accepted_at DESC);

CREATE OR REPLACE FUNCTION public.record_renewal_consent(
  _user_id uuid, _plan_id text, _version text, _source text, _ref_id uuid
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.renewal_consents (user_id, plan_id, version, source, ref_id)
  VALUES (_user_id, _plan_id, _version, _source, _ref_id)
  ON CONFLICT (source, ref_id) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.record_renewal_consent(uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_renewal_consent(uuid, text, text, text, uuid) TO service_role;

-- Whether this period needs an early notice: a long paid period of a plan
-- that has one, which began after the rule existed.
CREATE OR REPLACE FUNCTION private.early_notice_required(_s public.subscriptions)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT p.early_reminder_days IS NOT NULL
       AND NOT coalesce(_s.is_trial, false)
       AND _s.current_period_start IS NOT NULL
       AND _s.current_period_end - _s.current_period_start > make_interval(days => p.early_reminder_days)
       AND _s.current_period_start >= coalesce(
             (SELECT value::timestamptz FROM public.billing_settings WHERE key = 'renewal_notice_enforced_from'),
             '-infinity'::timestamptz)
      FROM public.billing_plans p
     WHERE p.id = _s.plan_id
  ), false);
$$;

-- Whether the notices this period needs went out in time. A notice counts if it
-- was sent during the current period, so a period moved by a charges pause
-- keeps the notices already sent (and gets a fresh one for its new date).
CREATE OR REPLACE FUNCTION private.renewal_notices_ok(_s public.subscriptions)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (
      -- A final notice sent under the earlier mechanism still counts.
      _s.reminder_for_period_end = _s.current_period_end
      OR EXISTS (
        SELECT FROM private.renewal_notices n
         WHERE n.subscription_id = _s.id AND n.kind = 'final'
           AND n.sent_at >= coalesce(_s.current_period_start, '-infinity')
           AND n.sent_at <= _s.current_period_end - interval '1 day')
    )
    AND (
      NOT private.early_notice_required(_s)
      OR EXISTS (
        SELECT FROM private.renewal_notices n
         WHERE n.subscription_id = _s.id AND n.kind = 'early'
           AND n.sent_at >= coalesce(_s.current_period_start, '-infinity')
           AND n.sent_at <= _s.current_period_end - interval '30 days')
    );
$$;

-- Due renewals, without the ones whose notices did not go out in time. A
-- renewal already in its retry window passed this check on its first attempt.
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
     SELECT x.id FROM public.subscriptions x
      WHERE x.status IN ('active', 'past_due')
        AND x.cancel_at_period_end = false
        AND x.current_period_end <= now()
        AND (x.next_attempt_at IS NULL OR x.next_attempt_at <= now())
        AND (x.status = 'past_due' OR private.renewal_notices_ok(x))
      ORDER BY x.current_period_end
      LIMIT _limit
      FOR UPDATE SKIP LOCKED
   )
  RETURNING s.*;
$$;
REVOKE ALL ON FUNCTION public.billing_claim_due_renewals(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_claim_due_renewals(integer) TO service_role;

-- Ends, with no charge, the subscriptions whose period is over and whose
-- notices did not go out in time.
CREATE OR REPLACE FUNCTION public.billing_end_unnotified()
RETURNS SETOF public.subscriptions
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.subscriptions s
     SET status = 'expired', next_attempt_at = NULL
   WHERE public.charges_enabled()
     AND s.status = 'active'
     AND s.cancel_at_period_end = false
     AND s.current_period_end <= now()
     AND NOT private.renewal_notices_ok(s)
  RETURNING s.*;
$$;
REVOKE ALL ON FUNCTION public.billing_end_unnotified() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_end_unnotified() TO service_role;

-- Notices to send now, recorded in the same statement so each goes out once.
-- The early one is sent only inside its own window; once the final window
-- opens, only the final one goes out.
DROP FUNCTION IF EXISTS public.billing_claim_reminders();
CREATE FUNCTION public.billing_claim_reminders()
RETURNS TABLE (
  subscription_id uuid,
  user_id uuid,
  plan_id text,
  plan_name text,
  amount numeric,
  current_period_end timestamptz,
  kind text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH due AS (
    SELECT s.id, s.user_id, s.plan_id, p.name, p.amount, s.current_period_end,
           CASE WHEN s.current_period_end <= now() + make_interval(days => p.renewal_reminder_days)
                THEN 'final' ELSE 'early' END AS kind,
           private.early_notice_required(s) AS early_required
      FROM public.subscriptions s
      JOIN public.billing_plans p ON p.id = s.plan_id
     WHERE public.charges_enabled()
       AND s.status = 'active'
       AND s.cancel_at_period_end = false
       AND s.current_period_end > now()
       AND s.current_period_end <= now() + make_interval(days => greatest(p.renewal_reminder_days, coalesce(p.early_reminder_days, 0)))
  ), sent AS (
    INSERT INTO private.renewal_notices (subscription_id, period_end, kind)
    SELECT d.id, d.current_period_end, d.kind
      FROM due d
     WHERE d.kind = 'final' OR d.early_required
    ON CONFLICT DO NOTHING
    RETURNING private.renewal_notices.subscription_id, private.renewal_notices.period_end, private.renewal_notices.kind
  )
  SELECT d.id, d.user_id, d.plan_id, d.name, d.amount, d.current_period_end, d.kind
    FROM due d
    JOIN sent ON sent.subscription_id = d.id AND sent.period_end = d.current_period_end AND sent.kind = d.kind;
$$;
REVOKE ALL ON FUNCTION public.billing_claim_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_claim_reminders() TO service_role;

-- Staff set the notice days of a plan.
CREATE OR REPLACE FUNCTION public.admin_set_plan_reminders(_plan_id text, _early_days integer, _final_days integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _old record;
BEGIN
  IF NOT private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF _final_days IS NULL OR _final_days NOT BETWEEN 2 AND 30
     OR (_early_days IS NOT NULL AND (_early_days NOT BETWEEN 35 AND 60 OR _early_days <= _final_days)) THEN
    RAISE EXCEPTION 'invalid_days';
  END IF;
  SELECT early_reminder_days, renewal_reminder_days INTO _old FROM public.billing_plans WHERE id = _plan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  UPDATE public.billing_plans
     SET early_reminder_days = _early_days, renewal_reminder_days = _final_days
   WHERE id = _plan_id;
  INSERT INTO public.admin_audit_log (admin_user_id, action, target_identifier, success, details)
  VALUES (auth.uid(), 'set_plan_reminders', _plan_id, true, jsonb_build_object(
    'old_early', _old.early_reminder_days, 'old_final', _old.renewal_reminder_days,
    'early', _early_days, 'final', _final_days));
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_plan_reminders(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_plan_reminders(text, integer, integer) TO authenticated;
