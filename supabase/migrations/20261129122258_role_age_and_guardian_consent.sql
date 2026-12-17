CREATE TABLE private.role_age_limits (
  role public.app_role PRIMARY KEY CHECK (role IN ('bee', 'tasker')),
  min_age integer NOT NULL CHECK (min_age BETWEEN 13 AND 120),
  max_age integer CHECK (max_age BETWEEN min_age AND 120)
);
INSERT INTO private.role_age_limits VALUES ('bee', 14, 21), ('tasker', 14, NULL);

CREATE TABLE private.guardian_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  required_under integer NOT NULL CHECK (required_under BETWEEN 13 AND 121),
  terms text CHECK (length(trim(terms)) BETWEEN 20 AND 8000),
  version integer NOT NULL DEFAULT 1
);
INSERT INTO private.guardian_policy(required_under) VALUES (18);

CREATE TABLE private.role_policy_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  setting text NOT NULL,
  previous jsonb NOT NULL,
  current_value jsonb NOT NULL
);
CREATE TABLE private.guardian_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  guardian_email text NOT NULL,
  token_hash bytea UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  terms text NOT NULL,
  terms_version integer NOT NULL,
  status text NOT NULL DEFAULT 'awaiting_guardian'
    CHECK (status IN ('awaiting_guardian', 'awaiting_admin', 'approved', 'rejected')),
  guardian_name text,
  relationship text,
  submitted_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  rejection_reason text,
  recommendation jsonb
);
CREATE TABLE private.guardian_request_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES private.guardian_requests(id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event text NOT NULL,
  details jsonb NOT NULL
);
ALTER TABLE private.role_age_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.guardian_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.role_policy_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.guardian_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.guardian_request_history ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.role_age_allowed(target public.app_role, years integer)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM private.role_age_limits
    WHERE role = target AND years >= min_age AND years <= COALESCE(max_age, 120));
$$;

CREATE FUNCTION private.guardian_required(target public.app_role, years integer)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT target = 'tasker' AND years < required_under FROM private.guardian_policy;
$$;

CREATE FUNCTION private.account_age(account uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT extract(year FROM age((now() AT TIME ZONE 'Asia/Jerusalem')::date, birth_date))::integer
  FROM private.user_birth_dates WHERE user_id = account;
$$;

CREATE FUNCTION public.get_role_age_limits()
RETURNS SETOF private.role_age_limits LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT * FROM private.role_age_limits ORDER BY role;
$$;

CREATE FUNCTION private.require_guardian_admin()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT private.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin_required';
  END IF;
END;
$$;

CREATE FUNCTION public.save_role_age_limit(target public.app_role, minimum integer, maximum integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE previous_value jsonb;
new_value jsonb;
BEGIN
  PERFORM private.require_guardian_admin();
  SELECT to_jsonb(r) INTO STRICT previous_value FROM private.role_age_limits r WHERE role = target FOR UPDATE;
  UPDATE private.role_age_limits r SET min_age = minimum, max_age = maximum
  WHERE role = target RETURNING to_jsonb(r) INTO new_value;
  INSERT INTO private.role_policy_history(changed_by, setting, previous, current_value)
  VALUES (auth.uid(), target::text, previous_value, new_value);
END;
$$;

CREATE FUNCTION public.admin_guardian_policy()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.require_guardian_admin();
  RETURN (SELECT to_jsonb(p) FROM private.guardian_policy p);
END;
$$;

CREATE FUNCTION public.save_guardian_policy(threshold integer, consent_terms text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE previous_value jsonb;
new_value jsonb;
BEGIN
  PERFORM private.require_guardian_admin();
  SELECT to_jsonb(p) INTO previous_value FROM private.guardian_policy p WHERE p.singleton FOR UPDATE;
  UPDATE private.guardian_policy p SET required_under = threshold,
    version = version + (terms IS DISTINCT FROM nullif(trim(consent_terms), ''))::integer,
    terms = nullif(trim(consent_terms), '') WHERE p.singleton RETURNING to_jsonb(p) INTO new_value;
  INSERT INTO private.role_policy_history(changed_by, setting, previous, current_value)
  VALUES (auth.uid(), 'guardian', previous_value, new_value);
END;
$$;

CREATE FUNCTION public.my_guardian_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'has_birth_date', private.account_age(auth.uid()) IS NOT NULL,
    'eligible', private.role_age_allowed('tasker', private.account_age(auth.uid())),
    'required', coalesce(private.guardian_required('tasker', private.account_age(auth.uid())), false),
    'active', EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'tasker'),
    'status', r.status, 'reason', r.rejection_reason,
    'configured', p.terms IS NOT NULL, 'expires_at', r.expires_at)
  FROM private.guardian_policy p LEFT JOIN private.guardian_requests r ON r.user_id = auth.uid();
$$;

CREATE FUNCTION public.issue_guardian_request(account uuid, email text, token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE policy private.guardian_policy%ROWTYPE;
request_id uuid;
years integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(account::text, 8421));
  SELECT * INTO STRICT policy FROM private.guardian_policy;
  years := private.account_age(account);
  IF NOT private.role_age_allowed('tasker', years) OR NOT private.guardian_required('tasker', years)
     OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = account AND role IN ('tasker','parent')) THEN
    RAISE EXCEPTION 'guardian_request_not_applicable';
  END IF;
  IF policy.terms IS NULL THEN RAISE EXCEPTION 'guardian_terms_unavailable'; END IF;
  IF email IS NULL OR token IS NULL OR length(email) > 254 OR email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
     OR length(token) <> 64 OR token !~ '^[a-f0-9]+$'
     OR EXISTS (SELECT 1 FROM auth.users WHERE id = account AND lower(auth.users.email) = lower(issue_guardian_request.email)) THEN
    RAISE EXCEPTION 'invalid_guardian_contact';
  END IF;
  INSERT INTO private.guardian_requests AS r(user_id, guardian_email, token_hash, expires_at, terms, terms_version)
  VALUES (account, lower(email), extensions.digest(token, 'sha256'), now() + interval '48 hours', policy.terms, policy.version)
  ON CONFLICT (user_id) DO UPDATE SET guardian_email = EXCLUDED.guardian_email, token_hash = EXCLUDED.token_hash,
    issued_at = now(), expires_at = EXCLUDED.expires_at, terms = EXCLUDED.terms, terms_version = EXCLUDED.terms_version,
    status = 'awaiting_guardian', guardian_name = null, relationship = null, submitted_at = null,
    reviewed_by = null, reviewed_at = null, rejection_reason = null, recommendation = null
  WHERE r.status IN ('awaiting_guardian','rejected') AND r.issued_at <= now() - interval '2 minutes'
  RETURNING r.id INTO request_id;
  IF request_id IS NULL THEN RAISE EXCEPTION 'guardian_request_already_pending'; END IF;
  RETURN request_id;
END;
$$;

CREATE FUNCTION public.read_guardian_invitation(token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('terms', r.terms, 'applicant', concat_ws(' ', p.first_name, p.last_name))
  FROM private.guardian_requests r JOIN public.profiles p ON p.user_id = r.user_id
  WHERE r.token_hash = extensions.digest(token, 'sha256') AND r.status = 'awaiting_guardian' AND r.expires_at > now();
$$;

CREATE FUNCTION public.submit_guardian_invitation(token text, guardian text, relation text, accepted boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE request_id uuid;
BEGIN
  IF accepted IS DISTINCT FROM true OR coalesce(length(trim(guardian)), 0) NOT BETWEEN 2 AND 120
     OR relation IS NULL OR relation NOT IN ('parent', 'legal_guardian') THEN
    RAISE EXCEPTION 'invalid_guardian_declaration';
  END IF;
  UPDATE private.guardian_requests SET status = 'awaiting_admin', token_hash = null,
    guardian_name = trim(guardian), relationship = relation, submitted_at = now()
  WHERE token_hash = extensions.digest(token, 'sha256') AND status = 'awaiting_guardian' AND expires_at > now()
  RETURNING id INTO request_id;
  IF request_id IS NULL THEN RAISE EXCEPTION 'guardian_invitation_invalid'; END IF;
  RETURN request_id;
END;
$$;

CREATE FUNCTION public.admin_guardian_requests()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.require_guardian_admin();
  RETURN coalesce((SELECT jsonb_agg((to_jsonb(r) - 'token_hash') ||
    jsonb_build_object('applicant', concat_ws(' ', p.first_name, p.last_name)) ORDER BY r.submitted_at)
    FROM private.guardian_requests r JOIN public.profiles p ON r.user_id = p.user_id
    WHERE r.status = 'awaiting_admin'), '[]'::jsonb);
END;
$$;

CREATE FUNCTION public.admin_decide_guardian_request(request_id uuid, approve boolean, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE request private.guardian_requests%ROWTYPE;
BEGIN
  PERFORM private.require_guardian_admin();
  SELECT * INTO STRICT request FROM private.guardian_requests WHERE id = request_id;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(request.user_id::text, 8421));
  SELECT * INTO STRICT request FROM private.guardian_requests WHERE id = request_id FOR UPDATE;
  IF request.status <> 'awaiting_admin' OR approve IS NULL THEN RAISE EXCEPTION 'guardian_request_not_pending'; END IF;
  IF NOT approve AND coalesce(length(trim(reason)), 0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'guardian_rejection_reason_required';
  END IF;
  IF approve THEN
    PERFORM 1 FROM private.role_age_limits WHERE role = 'tasker' FOR SHARE;
    IF NOT private.role_age_allowed('tasker', private.account_age(request.user_id)) THEN
      RAISE EXCEPTION 'role_age_restricted';
    END IF;
  END IF;
  UPDATE private.guardian_requests SET status = CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
    reviewed_at = now(), reviewed_by = auth.uid(), rejection_reason = CASE WHEN NOT approve THEN trim(reason) END
  WHERE id = request_id;
  INSERT INTO private.guardian_request_history(request_id, event, details)
  SELECT id, status, jsonb_build_object('by', reviewed_by, 'reason', rejection_reason,
    'terms_version', terms_version, 'submitted_at', submitted_at, 'recommendation', recommendation)
  FROM private.guardian_requests WHERE id = request_id;
  IF approve THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (request.user_id, 'tasker') ON CONFLICT DO NOTHING;
  END IF;
END;
$$;

CREATE FUNCTION public.record_guardian_recommendation(request_id uuid, reviewed_submission timestamptz, result jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE private.guardian_requests SET recommendation = result
  WHERE id = request_id AND status = 'awaiting_admin' AND submitted_at = reviewed_submission;
  IF NOT FOUND THEN RAISE EXCEPTION 'guardian_request_not_pending'; END IF;
  INSERT INTO private.guardian_request_history(request_id, event, details)
  VALUES (request_id, 'ai_recommendation', result);
END;
$$;

REVOKE ALL ON FUNCTION public.get_role_age_limits(), public.save_role_age_limit(public.app_role, integer, integer),
  public.admin_guardian_policy(), public.save_guardian_policy(integer, text), public.my_guardian_status(),
  public.issue_guardian_request(uuid, text, text), public.read_guardian_invitation(text),
  public.submit_guardian_invitation(text, text, text, boolean), public.admin_guardian_requests(),
  public.admin_decide_guardian_request(uuid, boolean, text),
  public.record_guardian_recommendation(uuid, timestamptz, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_role_age_limits(), public.read_guardian_invitation(text),
  public.submit_guardian_invitation(text, text, text, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_role_age_limit(public.app_role, integer, integer),
  public.admin_guardian_policy(), public.save_guardian_policy(integer, text), public.my_guardian_status(),
  public.admin_guardian_requests(), public.admin_decide_guardian_request(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_guardian_request(uuid, text, text),
  public.record_guardian_recommendation(uuid, timestamptz, jsonb) TO service_role;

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
    years := private.account_age(NEW.user_id);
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

CREATE OR REPLACE FUNCTION private.complete_email_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  details jsonb := NEW.raw_user_meta_data->'signup_details';
  requested text := NEW.raw_user_meta_data->>'app_role';
  dob date;
  years integer;
  wants_publisher boolean;
BEGIN
  IF details IS NULL THEN RETURN NEW; END IF;
  IF jsonb_typeof(details) <> 'object' OR requested NOT IN ('bee', 'tasker') THEN
    RAISE EXCEPTION 'signup_details_invalid';
  END IF;
  SELECT birth_date INTO dob FROM private.user_birth_dates WHERE user_id = NEW.id;
  IF dob IS NULL THEN RAISE EXCEPTION 'birth_date_invalid'; END IF;
  years := date_part('year', age((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jerusalem')::date, dob))::integer;
  wants_publisher := COALESCE((details->>'also_publisher')::boolean, false);
  IF NOT private.role_age_allowed(requested::public.app_role, years) THEN
    RAISE EXCEPTION 'role_age_restricted';
  END IF;
  UPDATE public.profiles SET
    age = years,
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
  UPDATE auth.users SET raw_user_meta_data = (raw_user_meta_data - 'signup_details' - 'birth_date')
    || jsonb_build_object('requested_guardian_flow', (requested = 'tasker' OR wants_publisher)
      AND private.role_age_allowed('tasker', years) AND private.guardian_required('tasker', years))
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.complete_email_signup() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.guardian_review_signals(request_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('submitted_at', r.submitted_at, 'signals', jsonb_build_object(
    'declaration_complete', r.guardian_name IS NOT NULL AND r.relationship IN ('parent', 'legal_guardian'),
    'terms_current', r.terms_version = p.version,
    'mailbox_link_used', r.submitted_at IS NOT NULL AND r.token_hash IS NULL,
    'eligible_age', private.role_age_allowed('tasker', private.account_age(r.user_id)),
    'consent_required', private.guardian_required('tasker', private.account_age(r.user_id)),
    'guardian_name_matches_applicant', lower(r.guardian_name) = lower(trim(concat_ws(' ', u.first_name, u.last_name)))
  )) FROM private.guardian_requests r
  CROSS JOIN private.guardian_policy p JOIN public.profiles u ON u.user_id = r.user_id
  WHERE r.id = request_id AND r.status = 'awaiting_admin';
$$;
REVOKE ALL ON FUNCTION public.guardian_review_signals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guardian_review_signals(uuid) TO service_role;

CREATE FUNCTION public.fail_guardian_delivery(request_id uuid, token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE private.guardian_requests SET token_hash = NULL, expires_at = now()
  WHERE id = request_id AND status = 'awaiting_guardian' AND token_hash = extensions.digest(token, 'sha256');
$$;
REVOKE ALL ON FUNCTION public.fail_guardian_delivery(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_guardian_delivery(uuid, text) TO service_role;
