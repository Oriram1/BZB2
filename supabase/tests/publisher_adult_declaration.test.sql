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

-- 1. Email sign-up as publisher with the declaration and no birth date.
DO $$ DECLARE u UUID; BEGIN
  u := pg_temp.signup('adult-publisher@testing.invalid', jsonb_build_object(
    'first_name', 'א', 'last_name', 'ב', 'app_role', 'tasker', 'adult_declared', true, 'signup_details', pg_temp.details()));
  PERFORM pg_temp.expect('declared publisher gets the publisher role',
    EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = 'tasker'));
  PERFORM pg_temp.expect('no birth date is stored for a declared publisher',
    NOT EXISTS (SELECT 1 FROM private.user_birth_dates WHERE user_id = u));
  PERFORM pg_temp.expect('no parent flow for a declared adult',
    (SELECT raw_user_meta_data->>'requested_guardian_flow' FROM auth.users WHERE id = u) = 'false');
  PERFORM pg_temp.expect('the declaration flag is not left in the metadata',
    (SELECT raw_user_meta_data ? 'adult_declared' FROM auth.users WHERE id = u) = false);

  -- The declaration does not open the performer role (14-21 needs a real birth date).
  BEGIN
    INSERT INTO public.user_roles(user_id, role) VALUES (u, 'bee');
    RAISE EXCEPTION 'FAILED: declared adult became a performer without a birth date';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'role_age_restricted' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok: declaration does not open the performer role';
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

-- 6. An existing account without a birth date declares through the RPC.
DO $$ DECLARE u UUID; status JSONB; BEGIN
  u := pg_temp.signup('old-account@testing.invalid', '{}'::jsonb);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', u)::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect('age unknown before the declaration',
    NOT (public.my_guardian_status()->>'tasker_age_known')::boolean);
  PERFORM public.declare_adult();
  status := public.my_guardian_status();
  INSERT INTO public.user_roles(user_id, role) VALUES (u, 'tasker');
  RESET ROLE;
  PERFORM pg_temp.expect('declared account: publisher allowed without parent',
    (status->>'tasker_age_known')::boolean AND (status->>'eligible')::boolean AND NOT (status->>'required')::boolean
    AND NOT (status->>'has_birth_date')::boolean);
  PERFORM pg_temp.expect('declared account got the publisher role',
    EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = 'tasker'));
END $$;

-- 7. Nobody else can read or write declarations directly.
DO $$ BEGIN
  PERFORM pg_temp.expect('anon cannot call declare_adult',
    NOT has_function_privilege('anon', 'public.declare_adult()', 'EXECUTE'));
  PERFORM pg_temp.expect('authenticated cannot read the declarations table',
    NOT has_table_privilege('authenticated', 'private.adult_declarations', 'SELECT'));
END $$;

ROLLBACK;
