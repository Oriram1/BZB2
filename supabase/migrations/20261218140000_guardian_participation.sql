-- Keep browsing open. Consent gates participation, not the bee role.
ALTER TABLE private.guardian_requests ADD COLUMN add_publisher boolean NOT NULL DEFAULT true;

-- Publishing can have a stricter threshold, never a lower one than 18.
CREATE OR REPLACE FUNCTION private.guardian_required(target public.app_role, years integer)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT target = 'tasker' AND years < greatest(18, required_under) FROM private.guardian_policy;
$$;

CREATE FUNCTION private.participation_allowed(account uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(private.tasker_age(account) >= 18, false)
    OR EXISTS (SELECT 1 FROM private.guardian_requests WHERE user_id = account AND status = 'approved');
$$;
REVOKE ALL ON FUNCTION private.participation_allowed(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.may_use_chat()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.participation_allowed(auth.uid());
$$;
REVOKE ALL ON FUNCTION private.may_use_chat() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.may_use_chat() TO authenticated;

CREATE POLICY guardian_chat_access ON public.messages AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT private.may_use_chat()) OR private.has_role((SELECT auth.uid()), 'admin'));
CREATE POLICY guardian_conversation_access ON public.conversations AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.may_use_chat())) WITH CHECK ((SELECT private.may_use_chat()));
CREATE POLICY guardian_chat_media ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id <> 'chat-media' OR (SELECT private.may_use_chat()))
  WITH CHECK (bucket_id <> 'chat-media' OR (SELECT private.may_use_chat()));

CREATE FUNCTION private.check_participation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid;
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    actor := NEW.sender_id;
    IF EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = NEW.conversation_id
      AND NOT private.participation_allowed(CASE WHEN c.participant_1 = actor THEN c.participant_2 ELSE c.participant_1 END))
    THEN RAISE EXCEPTION 'recipient_consent_required'; END IF;
  ELSIF TG_TABLE_NAME = 'task_applications' THEN
    actor := NEW.applicant_id;
  ELSE
    actor := NEW.creator_id;
    IF NEW.publish_state = 'draft' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND (NEW.publish_state = OLD.publish_state OR NEW.publish_state NOT IN ('pending_review','live')) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NOT private.participation_allowed(actor) THEN RAISE EXCEPTION 'guardian_consent_required'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.check_participation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_guardian_application BEFORE INSERT ON public.task_applications
  FOR EACH ROW EXECUTE FUNCTION private.check_participation();
CREATE TRIGGER check_guardian_message BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION private.check_participation();
CREATE TRIGGER check_guardian_publication BEFORE INSERT OR UPDATE OF publish_state ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION private.check_participation();

CREATE OR REPLACE FUNCTION public.my_guardian_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'can_participate', private.participation_allowed(auth.uid()),
    'bee_eligible', private.role_age_allowed('bee', private.account_age(auth.uid())),
    'has_birth_date', private.account_age(auth.uid()) IS NOT NULL,
    'tasker_age_known', private.tasker_age(auth.uid()) IS NOT NULL,
    'eligible', private.role_age_allowed('tasker', private.tasker_age(auth.uid())),
    'required', coalesce(private.guardian_required('tasker', private.tasker_age(auth.uid())), false),
    'active', EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'tasker'),
    'status', r.status, 'reason', r.rejection_reason,
    'configured', p.terms IS NOT NULL, 'expires_at', r.expires_at)
  FROM private.guardian_policy p LEFT JOIN private.guardian_requests r ON r.user_id = auth.uid();
$$;

DROP FUNCTION public.issue_guardian_request(uuid, text, text);
CREATE OR REPLACE FUNCTION public.issue_guardian_request(account uuid, email text, token text, publish boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE policy private.guardian_policy%ROWTYPE;
request_id uuid;
years integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(account::text, 8421));
  SELECT * INTO STRICT policy FROM private.guardian_policy;
  years := private.account_age(account);
  IF years IS NULL OR publish IS NULL
     OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = account AND role = 'parent')
     OR (publish AND (NOT private.role_age_allowed('tasker', years) OR NOT private.guardian_required('tasker', years)))
     OR (NOT publish AND (years >= 18 OR NOT EXISTS (
       SELECT 1 FROM public.user_roles WHERE user_id = account AND role IN ('bee','tasker')
     ))) THEN
    RAISE EXCEPTION 'guardian_request_not_applicable';
  END IF;
  IF policy.terms IS NULL THEN RAISE EXCEPTION 'guardian_terms_unavailable'; END IF;
  IF email IS NULL OR token IS NULL OR length(email) > 254 OR email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
     OR length(token) <> 64 OR token !~ '^[a-f0-9]+$'
     OR EXISTS (SELECT 1 FROM auth.users WHERE id = account AND lower(auth.users.email) = lower(issue_guardian_request.email)) THEN
    RAISE EXCEPTION 'invalid_guardian_contact';
  END IF;
  INSERT INTO private.guardian_requests AS r(user_id, guardian_email, token_hash, expires_at, terms, terms_version, add_publisher)
  VALUES (account, lower(email), extensions.digest(token, 'sha256'), now() + interval '48 hours', 'אני מאשר/ת הגשת מועמדות, התכתבות ופרסום מטלות בהתאם לתפקידים המותרים בחשבון.' || E'\n' || policy.terms,
    policy.version, publish)
  ON CONFLICT (user_id) DO UPDATE SET add_publisher = EXCLUDED.add_publisher, guardian_email = EXCLUDED.guardian_email, token_hash = EXCLUDED.token_hash,
    issued_at = now(), expires_at = EXCLUDED.expires_at, terms = EXCLUDED.terms, terms_version = EXCLUDED.terms_version,
    status = 'awaiting_guardian', guardian_name = null, relationship = null, submitted_at = null,
    reviewed_by = null, reviewed_at = null, rejection_reason = null, recommendation = null
  WHERE r.status IN ('awaiting_guardian','rejected') AND r.issued_at <= now() - interval '2 minutes'
  RETURNING r.id INTO request_id;
  IF request_id IS NULL THEN RAISE EXCEPTION 'guardian_request_already_pending'; END IF;
  RETURN request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_guardian_request(uuid,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_guardian_request(uuid,text,text,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_decide_guardian_request(request_id uuid, approve boolean, reason text)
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
  IF approve AND request.add_publisher THEN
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
  IF approve AND request.add_publisher THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (request.user_id, 'tasker') ON CONFLICT DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guardian_review_signals(request_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('submitted_at', r.submitted_at, 'signals', jsonb_build_object(
    'declaration_complete', r.guardian_name IS NOT NULL AND r.relationship IN ('parent', 'legal_guardian'),
    'terms_current', r.terms_version = p.version,
    'mailbox_link_used', r.submitted_at IS NOT NULL AND r.token_hash IS NULL,
    'eligible_age', CASE WHEN r.add_publisher THEN private.role_age_allowed('tasker', private.account_age(r.user_id)) ELSE private.account_age(r.user_id) < 18 END,
    'consent_required', CASE WHEN r.add_publisher THEN private.guardian_required('tasker', private.account_age(r.user_id)) ELSE private.account_age(r.user_id) < 18 END,
    'guardian_name_matches_applicant', lower(r.guardian_name) = lower(trim(concat_ws(' ', u.first_name, u.last_name)))
  )) FROM private.guardian_requests r
  CROSS JOIN private.guardian_policy p JOIN public.profiles u ON u.user_id = r.user_id
  WHERE r.id = request_id AND r.status = 'awaiting_admin';
$$;
