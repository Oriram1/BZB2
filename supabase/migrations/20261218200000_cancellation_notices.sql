-- A customer's notice that they cancel a transaction (consumer protection law,
-- section 14i). Receiving the notice is kept apart from deciding about money:
-- the notice is recorded first, with a reference and a timestamp, even when the
-- customer cannot sign in or the payment provider is down. Staff then handle it.
--
-- The ID number is asked for because the law conditions some channels on it.
-- It lives only here: never in a URL, a log line, an email or analytics.
CREATE TABLE private.cancellation_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 2 AND 100),
  id_number text NOT NULL CHECK (id_number ~ '^[0-9]{9}$'),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email LIKE '%_@_%'),
  phone text CHECK (phone IS NULL OR phone ~ '^\+?[0-9]{9,15}$'),
  details text CHECK (details IS NULL OR length(details) <= 1000),
  requester_hash text NOT NULL,
  confirmation_sent_at timestamptz,
  handled_at timestamptz,
  handled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolution text CHECK (resolution IS NULL OR length(btrim(resolution)) BETWEEN 3 AND 300)
);
CREATE INDEX cancellation_notices_open ON private.cancellation_notices(created_at) WHERE handled_at IS NULL;
CREATE INDEX cancellation_notices_requester ON private.cancellation_notices(requester_hash, created_at);
ALTER TABLE private.cancellation_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.cancellation_notices FROM PUBLIC, anon, authenticated;

-- Called by the public edge function only (service role). Throttles per
-- requester (hashed network address) and per email, then records the notice.
CREATE FUNCTION public.submit_cancellation_notice(
  _user_id uuid, _full_name text, _id_number text, _email text, _phone text,
  _details text, _requester_hash text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item private.cancellation_notices; ref text;
BEGIN
  IF (SELECT count(*) FROM private.cancellation_notices
       WHERE created_at > now() - interval '1 hour'
         AND (requester_hash = _requester_hash OR lower(email) = lower(btrim(_email)))) >= 5 THEN
    RAISE EXCEPTION 'too_many_notices';
  END IF;
  LOOP
    ref := 'C-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
    EXIT WHEN NOT EXISTS (SELECT FROM private.cancellation_notices WHERE reference = ref);
  END LOOP;
  INSERT INTO private.cancellation_notices(reference,user_id,full_name,id_number,email,phone,details,requester_hash)
    VALUES (ref, _user_id, btrim(_full_name), _id_number, lower(btrim(_email)),
            nullif(btrim(coalesce(_phone,'')),''), nullif(btrim(coalesce(_details,'')),''), _requester_hash)
    RETURNING * INTO item;
  RETURN jsonb_build_object('id', item.id, 'reference', item.reference, 'created_at', item.created_at);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_cancellation_notice(uuid,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_cancellation_notice(uuid,text,text,text,text,text,text) TO service_role;

CREATE FUNCTION public.mark_cancellation_confirmation_sent(_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE private.cancellation_notices SET confirmation_sent_at = now() WHERE id = _id;
$$;
REVOKE ALL ON FUNCTION public.mark_cancellation_confirmation_sent(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_cancellation_confirmation_sent(uuid) TO service_role;

-- Staff list. Shows the subscription state of a signed-in requester so staff
-- can find the transaction. The ID number is masked to its last three digits.
CREATE FUNCTION public.admin_cancellation_notices(_include_handled boolean DEFAULT false) RETURNS TABLE(
  id uuid, reference text, created_at timestamptz, user_id uuid, full_name text,
  id_number_tail text, email text, phone text, details text, confirmation_sent_at timestamptz,
  subscription_status text, plan_id text, handled_at timestamptz, resolution text
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY SELECT n.id, n.reference, n.created_at, n.user_id, n.full_name,
      right(n.id_number, 3), n.email, n.phone, n.details, n.confirmation_sent_at,
      s.status::text, s.plan_id::text, n.handled_at, n.resolution
    FROM private.cancellation_notices n
    LEFT JOIN public.subscriptions s ON s.user_id = n.user_id
    WHERE _include_handled OR n.handled_at IS NULL
    ORDER BY n.handled_at IS NOT NULL, n.created_at
    LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_cancellation_notices(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancellation_notices(boolean) TO authenticated;

-- Closing records what staff did. It never refunds or cancels by itself.
CREATE FUNCTION public.admin_close_cancellation_notice(_id uuid, _resolution text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  IF coalesce(length(btrim(_resolution)),0) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'invalid_resolution'; END IF;
  UPDATE private.cancellation_notices SET handled_at = now(), handled_by = auth.uid(), resolution = btrim(_resolution)
    WHERE id = _id AND handled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'not_found'; END IF;
  INSERT INTO public.admin_audit_log(admin_user_id,action,target_identifier,success)
    VALUES (auth.uid(),'cancellation_notice_closed',_id::text,true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_close_cancellation_notice(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_close_cancellation_notice(uuid,text) TO authenticated;
