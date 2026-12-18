-- An adult who wants to publish tasks declares "I am 18 or older" instead of
-- giving a birth date. The declaration counts as age 18 for the publisher
-- (tasker) role only. The performer (bee) role keeps its age range and still
-- needs a real birth date, so the declaration cannot open it. A birth date on
-- file always wins over the declaration. Under 18 there is no declaration:
-- the birth date and the parent's consent flow stay as they are.

CREATE TABLE private.adult_declarations (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  declared_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.adult_declarations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.adult_declarations FROM PUBLIC, anon, authenticated;

/** Age used for the publisher role: the birth date, else 18 when declared adult. */
CREATE FUNCTION private.tasker_age(account uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT COALESCE(private.account_age(account),
    CASE WHEN EXISTS (SELECT 1 FROM private.adult_declarations WHERE user_id = account) THEN 18 END);
$$;
REVOKE ALL ON FUNCTION private.tasker_age(uuid) FROM PUBLIC, anon, authenticated;

-- Email sign-up: a publisher who ticked "18+" sends adult_declared instead of
-- a birth date. Named to run before z_complete_email_signup.
CREATE FUNCTION private.capture_signup_adult_declaration()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.raw_user_meta_data->>'adult_declared' = 'true' AND NEW.raw_user_meta_data->>'app_role' = 'tasker' THEN
    INSERT INTO private.adult_declarations(user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.capture_signup_adult_declaration() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER capture_signup_adult_declaration AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION private.capture_signup_adult_declaration();

-- Google sign-up and an existing account adding the publisher role.
CREATE FUNCTION public.declare_adult()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  INSERT INTO private.adult_declarations(user_id) VALUES (auth.uid()) ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.declare_adult() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declare_adult() TO authenticated;

-- Same as before, except that the publisher role reads tasker_age.
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE years integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.user_id::text, 8421));
  IF NEW.role = 'admin' THEN
    IF auth.uid() IS NOT NULL AND NOT private.has_role(auth.uid(), 'admin') THEN
      RAISE EXCEPTION 'admin_role_not_self_assignable';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.role = 'parent' AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.user_id AND role <> 'admin')
     OR NEW.role <> 'parent' AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.user_id AND role = 'parent') THEN
    RAISE EXCEPTION 'one_role_per_user';
  END IF;
  IF NEW.role IN ('bee', 'tasker') AND NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = NEW.user_id AND role = NEW.role
  ) THEN
    PERFORM 1 FROM private.role_age_limits WHERE role = NEW.role FOR SHARE;
    IF NEW.role = 'tasker' THEN PERFORM 1 FROM private.guardian_policy WHERE singleton FOR SHARE; END IF;
    years := CASE WHEN NEW.role = 'tasker' THEN private.tasker_age(NEW.user_id) ELSE private.account_age(NEW.user_id) END;
    IF NOT private.role_age_allowed(NEW.role, years) THEN
      RAISE EXCEPTION 'role_age_restricted';
    END IF;
    IF private.guardian_required(NEW.role, years) AND NOT EXISTS (
      SELECT 1 FROM private.guardian_requests WHERE user_id = NEW.user_id AND status = 'approved'
    ) THEN
      RAISE EXCEPTION 'guardian_consent_required';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Same as before, except that a publisher sign-up may carry the declaration
-- instead of a birth date. A performer sign-up still needs the birth date.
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
  UPDATE auth.users SET raw_user_meta_data = (raw_user_meta_data - 'signup_details' - 'birth_date' - 'adult_declared')
    || jsonb_build_object('requested_guardian_flow', (requested = 'tasker' OR wants_publisher)
      AND private.role_age_allowed('tasker', years) AND private.guardian_required('tasker', years))
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.complete_email_signup() FROM PUBLIC, anon, authenticated;

-- Same keys as before plus tasker_age_known: whether the publisher role can be
-- decided without asking (birth date on file or the 18+ declaration).
CREATE OR REPLACE FUNCTION public.my_guardian_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'has_birth_date', private.account_age(auth.uid()) IS NOT NULL,
    'tasker_age_known', private.tasker_age(auth.uid()) IS NOT NULL,
    'eligible', private.role_age_allowed('tasker', private.tasker_age(auth.uid())),
    'required', coalesce(private.guardian_required('tasker', private.tasker_age(auth.uid())), false),
    'active', EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'tasker'),
    'status', r.status, 'reason', r.rejection_reason,
    'configured', p.terms IS NOT NULL, 'expires_at', r.expires_at)
  FROM private.guardian_policy p LEFT JOIN private.guardian_requests r ON r.user_id = auth.uid();
$$;
