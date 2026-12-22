-- Run on a disposable local Supabase database. No persistent test data.
BEGIN;
DO $$
DECLARE u uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email,aud,role,raw_user_meta_data)
  VALUES (u, 'legacy-birth-date@testing.invalid', 'authenticated', 'authenticated',
    jsonb_build_object('birth_date', (current_date - interval '25 years')::date::text));
  INSERT INTO public.user_roles(user_id,role) VALUES (u, 'tasker');
  -- Model an account created before birth dates were mandatory.
  DELETE FROM private.user_birth_dates WHERE user_id = u;
  INSERT INTO private.adult_declarations(user_id) VALUES (u);
  INSERT INTO private.guardian_requests(user_id, guardian_email, expires_at, terms, terms_version, status)
  VALUES (u, 'guardian@testing.invalid', now() + interval '1 day', 'test', 1, 'approved');
  IF private.participation_allowed(u) THEN
    RAISE EXCEPTION 'approved_guardian_or_declaration_bypassed_birth_date';
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub',u,'role','authenticated')::text, true);
  BEGIN
    PERFORM public.switch_my_role('tasker');
    RAISE EXCEPTION 'existing_role_activated_without_birth_date';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'birth_date_required' THEN RAISE; END IF;
  END;
  PERFORM public.set_my_birth_date((current_date - interval '25 years')::date);
  PERFORM public.switch_my_role('tasker');
  IF NOT private.participation_allowed(u) THEN RAISE EXCEPTION 'adult_with_birth_date_blocked'; END IF;
END $$;
ROLLBACK;
