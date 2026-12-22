-- The "I am 18 or older" declaration for publishers. Run against a local stack:
--   psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/publisher_adult_declaration.test.sql
-- Everything runs in one transaction that is rolled back, so it leaves nothing.
BEGIN;

CREATE FUNCTION pg_temp.expect(_what TEXT, _ok BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(_ok, false) THEN RAISE EXCEPTION 'FAILED: %', _what; END IF;
  RAISE NOTICE 'ok: %', _what;
END $$;

CREATE FUNCTION pg_temp.signup(_email TEXT, _meta JSONB) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE u UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id, email, instance_id, aud, role, raw_user_meta_data)
  VALUES (u, _email, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', _meta);
  RETURN u;
END $$;

CREATE FUNCTION pg_temp.details() RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object('address', 'תל אביב', 'phone', '0500000000', 'gender', 'unspecified');
$$;

-- An adult declaration cannot replace a birth date at signup.
DO $$ BEGIN
  BEGIN
    PERFORM pg_temp.signup('adult-publisher@testing.invalid', jsonb_build_object(
      'app_role', 'tasker', 'adult_declared', true, 'signup_details', pg_temp.details()));
    RAISE EXCEPTION 'FAILED: declared publisher signed up without a birth date';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'birth_date_invalid' THEN RAISE; END IF;
  END;
END $$;

-- 2. The declaration is ignored for a performer sign-up: the birth date is still required.
DO $$ BEGIN
  BEGIN
    PERFORM pg_temp.signup('declared-bee@testing.invalid', jsonb_build_object(
      'app_role', 'bee', 'adult_declared', true, 'signup_details', pg_temp.details()));
    RAISE EXCEPTION 'FAILED: performer signed up without a birth date';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'birth_date_invalid' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok: performer sign-up still needs a birth date';
END $$;

-- 3. A publisher with neither birth date nor declaration is refused, as before.
DO $$ BEGIN
  BEGIN
    PERFORM pg_temp.signup('nothing@testing.invalid', jsonb_build_object(
      'app_role', 'tasker', 'signup_details', pg_temp.details()));
    RAISE EXCEPTION 'FAILED: publisher signed up with no age at all';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'birth_date_invalid' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok: publisher without birth date or declaration is refused';
END $$;

-- A recorded birth date outranks an adult declaration.
DO $$ BEGIN
  BEGIN
    PERFORM pg_temp.signup('minor-declared@testing.invalid', jsonb_build_object(
      'app_role','tasker','adult_declared',true,'birth_date',(CURRENT_DATE - interval '17 years')::date,
      'signup_details',pg_temp.details()));
    RAISE EXCEPTION 'minor bypassed publisher age limit';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'role_age_restricted' THEN RAISE; END IF;
  END;
END $$;

-- Also exercise the original guardian flow under a custom lower minimum.
UPDATE private.role_age_limits SET min_age=14 WHERE role='tasker';
DO $$ DECLARE u UUID; BEGIN
  u := pg_temp.signup('minor@testing.invalid', jsonb_build_object(
    'app_role', 'tasker', 'adult_declared', true,
    'birth_date', (CURRENT_DATE - interval '16 years')::date::text, 'signup_details', pg_temp.details()));
  PERFORM pg_temp.expect('a 16-year-old publisher still waits for a parent',
    NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = 'tasker')
    AND (SELECT raw_user_meta_data->>'requested_guardian_flow' FROM auth.users WHERE id = u) = 'true');
END $$;

UPDATE private.role_age_limits SET min_age=18 WHERE role='tasker';

-- 5. A performer with a birth date adds the publisher role without being asked again.
DO $$ DECLARE u UUID; status JSONB; BEGIN
  u := pg_temp.signup('bee-adds-publisher@testing.invalid', jsonb_build_object(
    'app_role', 'bee', 'birth_date', (CURRENT_DATE - interval '19 years')::date::text, 'signup_details', pg_temp.details()));
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', u)::text, true);
  SET LOCAL ROLE authenticated;
  status := public.my_guardian_status();
  RESET ROLE;
  PERFORM pg_temp.expect('performer with birth date: publisher age is known',
    (status->>'tasker_age_known')::boolean AND (status->>'has_birth_date')::boolean);
END $$;

-- A historical declaration neither grants participation nor replaces a birth date.
DO $$ DECLARE u UUID; status JSONB; BEGIN
  u := pg_temp.signup('old-account@testing.invalid', '{}'::jsonb);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', u)::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.declare_adult();
  status := public.my_guardian_status();
  PERFORM pg_temp.expect('declaration does not establish age or participation',
    NOT (status->>'tasker_age_known')::boolean AND NOT (status->>'can_participate')::boolean);
  BEGIN
    PERFORM public.switch_my_role('tasker');
    RAISE EXCEPTION 'FAILED: declaration enabled a role';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'birth_date_required' THEN RAISE; END IF;
  END;
  PERFORM public.set_my_birth_date((CURRENT_DATE - interval '25 years')::date);
  PERFORM public.switch_my_role('tasker');
  status := public.my_guardian_status();
  PERFORM pg_temp.expect('birth date enables eligible adult participation',
    (status->>'has_birth_date')::boolean AND (status->>'can_participate')::boolean);
  RESET ROLE;
END $$;

-- 7. Nobody else can read or write declarations directly.
DO $$ BEGIN
  PERFORM pg_temp.expect('anon cannot call declare_adult',
    NOT has_function_privilege('anon', 'public.declare_adult()', 'EXECUTE'));
  PERFORM pg_temp.expect('authenticated cannot read the declarations table',
    NOT has_table_privilege('authenticated', 'private.adult_declarations', 'SELECT'));
END $$;

ROLLBACK;
