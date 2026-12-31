-- The "waiting for a parent" flag lived in raw_user_meta_data, which the signed-in
-- account can rewrite itself through auth.updateUser(). A minor could clear it and the
-- client then stopped routing the account to the guardian screen. The flag now lives in
-- raw_app_meta_data, which only the service role writes, and the clients read it from the
-- session's app_metadata instead of from the metadata the account controls.
--
-- Consent was never taken from this flag: private.guardian_required and
-- private.participation_allowed gate the publisher role, publication, applications and
-- chat inside the database. This migration moves the routing flag out of the account's
-- reach and leaves those rules as they are.

-- 1. Sign-up records the flag where the account cannot rewrite it.
CREATE OR REPLACE FUNCTION private.complete_email_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  details jsonb := NEW.raw_user_meta_data->'signup_details';
  requested text := NEW.raw_user_meta_data->>'app_role';
  years integer;
  wants_publisher boolean;
BEGIN
  IF details IS NULL THEN RETURN NEW; END IF;
  IF jsonb_typeof(details) <> 'object' OR requested NOT IN ('bee', 'tasker') THEN
    RAISE EXCEPTION 'signup_details_invalid';
  END IF;
  years := CASE WHEN requested = 'tasker' THEN private.tasker_age(NEW.id) ELSE private.account_age(NEW.id) END;
  IF years IS NULL THEN RAISE EXCEPTION 'birth_date_invalid'; END IF;
  wants_publisher := COALESCE((details->>'also_publisher')::boolean, false);
  IF NOT private.role_age_allowed(requested::public.app_role, years) THEN
    RAISE EXCEPTION 'role_age_restricted';
  END IF;
  UPDATE public.profiles SET
    age = private.account_age(NEW.id),
    address = NULLIF(details->>'address', ''),
    phone = NULLIF(details->>'phone', ''),
    latitude = NULLIF(details->>'latitude', '')::double precision,
    longitude = NULLIF(details->>'longitude', '')::double precision,
    gender = (details->>'gender')::public.gender,
    marketing_consent = COALESCE((details->>'marketing_consent')::boolean, false)
  WHERE user_id = NEW.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'signup_profile_missing'; END IF;
  IF NOT private.guardian_required(requested::public.app_role, years) THEN
    INSERT INTO public.user_roles(user_id, role) VALUES(NEW.id, requested::public.app_role);
    INSERT INTO private.user_active_roles(user_id, active_role) VALUES(NEW.id, requested::public.app_role);
  END IF;
  IF requested = 'bee' AND wants_publisher AND private.role_age_allowed('tasker', years)
     AND NOT private.guardian_required('tasker', years) THEN
    INSERT INTO public.user_roles(user_id, role) VALUES(NEW.id, 'tasker');
  END IF;
  UPDATE auth.users SET
    raw_user_meta_data = raw_user_meta_data - 'signup_details' - 'birth_date' - 'adult_declared'
      - 'requested_guardian_flow',
    raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
      'requested_guardian_flow', (requested = 'tasker' OR wants_publisher)
        AND private.role_age_allowed('tasker', years) AND private.guardian_required('tasker', years))
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.complete_email_signup() FROM PUBLIC, anon, authenticated;

-- 2. The account's own metadata never carries the flag again, whoever writes it there.
CREATE FUNCTION private.keep_guardian_flag_server_side()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.raw_user_meta_data ? 'requested_guardian_flow' THEN
    NEW.raw_user_meta_data := NEW.raw_user_meta_data - 'requested_guardian_flow';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.keep_guardian_flag_server_side() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER keep_guardian_flag_server_side BEFORE INSERT OR UPDATE ON auth.users
FOR EACH ROW EXECUTE FUNCTION private.keep_guardian_flag_server_side();

-- 3. Accounts that already carry the flag in user_metadata keep their intent, now in
--    app_metadata, and lose the writable copy in the same pass.
UPDATE auth.users SET
  raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('requested_guardian_flow', (raw_user_meta_data->>'requested_guardian_flow')::boolean),
  raw_user_meta_data = raw_user_meta_data - 'requested_guardian_flow'
WHERE jsonb_typeof(raw_user_meta_data->'requested_guardian_flow') = 'boolean';

-- 4. A sign-in with Google skips the email sign-up trigger, so the register screen
--    records the same intent through the server. The value is recomputed here from the
--    account's own age, approval and roles; the argument only says which role the person
--    asked for. Nothing about consent is decided by this call.
CREATE FUNCTION public.record_guardian_flow(wants_publisher boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pending boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF wants_publisher IS NULL THEN RAISE EXCEPTION 'guardian_flow_not_applicable'; END IF;
  pending := wants_publisher
    AND coalesce(private.guardian_required('tasker', private.tasker_age(auth.uid())), false)
    AND NOT EXISTS (SELECT 1 FROM private.guardian_requests WHERE user_id = auth.uid() AND status = 'approved')
    AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'tasker');
  UPDATE auth.users SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('requested_guardian_flow', pending)
  WHERE id = auth.uid();
  RETURN pending;
END;
$$;
REVOKE ALL ON FUNCTION public.record_guardian_flow(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_guardian_flow(boolean) TO authenticated;
