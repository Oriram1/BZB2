BEGIN;
DO $$
BEGIN
  IF NOT private.role_age_allowed('bee', 14) OR NOT private.role_age_allowed('bee', 21)
     OR private.role_age_allowed('bee', 13) OR private.role_age_allowed('bee', 22)
     OR private.role_age_allowed('tasker', 13) OR NOT private.role_age_allowed('tasker', 14)
     OR NOT private.role_age_allowed('tasker', 80) THEN
    RAISE EXCEPTION 'incorrect default age limits';
  END IF;
  IF NOT private.guardian_required('tasker', 17) OR private.guardian_required('tasker', 18)
     OR private.guardian_required('bee', 14) THEN
    RAISE EXCEPTION 'incorrect consent rule';
  END IF;
  UPDATE private.role_age_limits SET min_age = 16 WHERE role = 'tasker';
  IF private.role_age_allowed('tasker', 15) OR NOT private.guardian_required('tasker', 15) THEN
    RAISE EXCEPTION 'age limits changed the consent rule';
  END IF;
END;
$$;
-- Back to the default minimum: publishers from 14, with consent under 18.
UPDATE private.role_age_limits SET min_age = 14 WHERE role = 'tasker';

SELECT set_config('test.guardian_admin', gen_random_uuid()::text, true);
SELECT set_config('test.guardian_minor', gen_random_uuid()::text, true);
INSERT INTO auth.users(id, email, aud, role, raw_user_meta_data)
VALUES
  (current_setting('test.guardian_admin')::uuid, 'admin@guardian.invalid', 'authenticated', 'authenticated', '{}'),
  (current_setting('test.guardian_minor')::uuid, 'minor@guardian.invalid', 'authenticated', 'authenticated',
    jsonb_build_object('birth_date', ((now() AT TIME ZONE 'Asia/Jerusalem')::date - interval '16 years')::date,
    'app_role', 'tasker', 'signup_details', jsonb_build_object('gender','unspecified')));
INSERT INTO public.user_roles(user_id, role) VALUES (current_setting('test.guardian_admin')::uuid, 'admin');
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users WHERE id = current_setting('test.guardian_minor')::uuid
      AND raw_app_meta_data->>'requested_guardian_flow' = 'true'
      AND NOT raw_user_meta_data ? 'requested_guardian_flow'
  ) THEN RAISE EXCEPTION 'signup_did_not_preserve_pending_guardian_intent'; END IF;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.guardian_minor'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.switch_my_role('tasker');
    RAISE EXCEPTION 'minor_granted_role';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'guardian_consent_required' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.save_role_age_limit('tasker', 13, null);
    RAISE EXCEPTION 'non_admin_updated_policy';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'admin_required' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.guardian_admin'), 'role','authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT public.save_guardian_policy(18, 'Synthetic guardian agreement for local testing only.');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('test.guardian_request', public.issue_guardian_request(
  current_setting('test.guardian_minor')::uuid, 'guardian@guardian.invalid', repeat('a', 64))::text, true);
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.submit_guardian_invitation(repeat('a', 64), 'Fixture Guardian', 'parent', true);
DO $$ BEGIN
  IF public.read_guardian_invitation(repeat('a', 64)) IS NOT NULL THEN RAISE EXCEPTION 'link_reused'; END IF;
  IF has_function_privilege('anon', 'public.record_guardian_recommendation(uuid,timestamptz,jsonb)', 'execute') THEN
    RAISE EXCEPTION 'public_ai_write';
  END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.record_guardian_recommendation(current_setting('test.guardian_request')::uuid,
  (public.guardian_review_signals(current_setting('test.guardian_request')::uuid)->>'submitted_at')::timestamptz,
  '{"verdict":"complete","reason":"Fixture recommendation"}');
RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('test.guardian_minor')::uuid AND role = 'tasker')
  THEN RAISE EXCEPTION 'ai_granted_role'; END IF;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.guardian_minor'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM public.admin_decide_guardian_request(current_setting('test.guardian_request')::uuid, true, '');
    RAISE EXCEPTION 'non_admin_decided_request';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'admin_required' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims', json_build_object('sub', current_setting('test.guardian_admin'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT public.save_role_age_limit('tasker', 17, null);
DO $$ BEGIN
  BEGIN
    PERFORM public.admin_decide_guardian_request(current_setting('test.guardian_request')::uuid, true, '');
    RAISE EXCEPTION 'out_of_range_request_approved';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'role_age_restricted' THEN RAISE; END IF;
  END;
END $$;
SELECT public.save_role_age_limit('tasker', 14, null);
SELECT public.admin_decide_guardian_request(current_setting('test.guardian_request')::uuid, true, '');
DO $$ BEGIN
  BEGIN
    PERFORM public.admin_decide_guardian_request(current_setting('test.guardian_request')::uuid, false, 'Already decided');
    RAISE EXCEPTION 'request_decided_twice';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'guardian_request_not_pending' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = current_setting('test.guardian_minor')::uuid AND role = 'tasker')
  THEN RAISE EXCEPTION 'approved_role_missing'; END IF;
END $$;
ROLLBACK;
