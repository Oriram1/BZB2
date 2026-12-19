-- A request for review only. Do not collect a category or decide eligibility here.
ALTER TABLE private.cancellation_notices ADD COLUMN extended_review boolean NOT NULL DEFAULT false;

-- Keep the seven-argument call for older clients and reuse its validation and throttling.
CREATE FUNCTION public.submit_cancellation_notice(
  _user_id uuid, _full_name text, _id_number text, _email text, _phone text,
  _details text, _requester_hash text, _extended_review boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE notice jsonb;
BEGIN
  notice := public.submit_cancellation_notice(_user_id,_full_name,_id_number,_email,_phone,_details,_requester_hash);
  IF _extended_review THEN
    UPDATE private.cancellation_notices SET extended_review=true WHERE id=(notice->>'id')::uuid;
  END IF;
  RETURN notice;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_cancellation_notice(uuid,text,text,text,text,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_cancellation_notice(uuid,text,text,text,text,text,text,boolean) TO service_role;

DROP FUNCTION public.admin_cancellation_notices(boolean);
CREATE FUNCTION public.admin_cancellation_notices(_include_handled boolean DEFAULT false) RETURNS TABLE(
  id uuid, reference text, created_at timestamptz, user_id uuid, full_name text,
  id_number_tail text, email text, phone text, details text, confirmation_sent_at timestamptz,
  subscription_status text, plan_id text, handled_at timestamptz, resolution text, extended_review boolean
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY SELECT n.id, n.reference, n.created_at, n.user_id, n.full_name,
      right(n.id_number, 3), n.email, n.phone, n.details, n.confirmation_sent_at,
      s.status::text, s.plan_id::text, n.handled_at, n.resolution, n.extended_review
    FROM private.cancellation_notices n
    LEFT JOIN public.subscriptions s ON s.user_id = n.user_id
    WHERE _include_handled OR n.handled_at IS NULL
    ORDER BY n.handled_at IS NOT NULL, n.created_at
    LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_cancellation_notices(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancellation_notices(boolean) TO authenticated;
