-- The ID is a separate field from the enduring transaction record. No API
-- role can read the key or retrieve a decrypted identity through these RPCs.
DO $$
BEGIN
  IF has_table_privilege('anon','vault.decrypted_secrets','SELECT')
    OR has_table_privilege('authenticated','vault.decrypted_secrets','SELECT') THEN
    RAISE EXCEPTION 'vault_permissions';
  END IF;
  IF NOT EXISTS(SELECT FROM vault.secrets WHERE name='cancellation_identity_v1') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'cancellation_identity_v1');
  END IF;
END $$;

CREATE FUNCTION private.seal_notice_id(_number text) RETURNS bytea
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE secret text;
BEGIN
  IF _number IS NULL OR _number !~ '^[0-9]{9}$' THEN
    RAISE EXCEPTION 'invalid_id_number' USING ERRCODE='23514';
  END IF;
  SELECT decrypted_secret INTO STRICT secret FROM vault.decrypted_secrets WHERE name='cancellation_identity_v1';
  IF secret IS NULL OR length(secret)<32 THEN RAISE EXCEPTION 'missing_identity_key'; END IF;
  RETURN extensions.pgp_sym_encrypt(_number,secret,'cipher-algo=aes256,compress-algo=0');
END $$;
REVOKE ALL ON FUNCTION private.seal_notice_id(text) FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE private.cancellation_notices
  ADD COLUMN id_cipher bytea,
  ADD COLUMN id_tail text CHECK (id_tail ~ '^[0-9]{3}$'),
  ADD COLUMN id_removed_at timestamptz,
  ADD COLUMN id_delete_after date,
  ADD COLUMN id_legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN id_reviewed_at timestamptz;

-- Historical closures predate the retention decision. Encrypt them, but
-- never infer that a particular record is cleared for destruction.
UPDATE private.cancellation_notices SET id_cipher=private.seal_notice_id(id_number), id_tail=right(id_number,3),
  details=replace(details,id_number,'[מספר זהות הוסר]'),
  resolution=replace(resolution,id_number,'[מספר זהות הוסר]');
ALTER TABLE private.cancellation_notices ALTER COLUMN id_tail SET NOT NULL,
  ADD CONSTRAINT notice_identity_state CHECK (
    (id_cipher IS NULL)=(id_removed_at IS NOT NULL) AND
    (id_delete_after IS NULL OR (handled_at IS NOT NULL AND NOT id_legal_hold AND id_removed_at IS NULL))
  );
CREATE INDEX notice_id_due ON private.cancellation_notices(id_delete_after) WHERE id_delete_after IS NOT NULL;

CREATE OR REPLACE FUNCTION public.submit_cancellation_notice(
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
  INSERT INTO private.cancellation_notices(reference,user_id,full_name,id_cipher,id_tail,email,phone,details,requester_hash)
    VALUES (ref, _user_id, btrim(_full_name), private.seal_notice_id(_id_number),right(_id_number,3), lower(btrim(_email)),
            nullif(btrim(coalesce(_phone,'')),''), nullif(btrim(replace(coalesce(_details,''),_id_number,'[מספר זהות הוסר]')),''), _requester_hash)
    RETURNING * INTO item;
  RETURN jsonb_build_object('id', item.id, 'reference', item.reference, 'created_at', item.created_at);
END;
$$;
DROP FUNCTION public.admin_cancellation_notices(boolean);
CREATE FUNCTION public.admin_cancellation_notices(_include_handled boolean DEFAULT false,_offset integer DEFAULT 0) RETURNS TABLE(
  id uuid, reference text, created_at timestamptz, user_id uuid, full_name text,
  id_number_tail text, email text, phone text, details text, confirmation_sent_at timestamptz,
  subscription_status text, plan_id text, handled_at timestamptz, resolution text, extended_review boolean,
  id_removed_at timestamptz, id_delete_after date, id_legal_hold boolean, review_due boolean
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  RETURN QUERY SELECT n.id, n.reference, n.created_at, n.user_id, n.full_name,
      n.id_tail, n.email, n.phone, n.details, n.confirmation_sent_at,
      s.status::text, s.plan_id::text, n.handled_at, n.resolution, n.extended_review,
      n.id_removed_at,n.id_delete_after,n.id_legal_hold,
      n.id_removed_at IS NULL AND ((n.handled_at IS NOT NULL AND n.id_reviewed_at IS NULL)
        OR coalesce(n.id_reviewed_at,n.created_at) <= now()-interval '1 year')
    FROM private.cancellation_notices n
    LEFT JOIN public.subscriptions s ON s.user_id = n.user_id
    WHERE _include_handled OR n.handled_at IS NULL
    ORDER BY n.handled_at IS NOT NULL, n.created_at,n.id
    LIMIT 200 OFFSET greatest(_offset,0);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_cancellation_notices(boolean,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancellation_notices(boolean,integer) TO authenticated;

ALTER TABLE private.cancellation_notices DROP COLUMN id_number;

-- No statutory blanket duration is assumed. Staff can approve disposal at
-- closure, set an inclusive keep-through date, or suspend it for a dispute.
CREATE FUNCTION public.admin_notice_retention(_id uuid,_action text,_keep_through date DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n private.cancellation_notices; today date:=(now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  IF NOT coalesce(private.has_role(auth.uid(),'admin'),false) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  SELECT * INTO n FROM private.cancellation_notices WHERE id=_id FOR UPDATE;
  IF NOT FOUND OR n.id_removed_at IS NOT NULL THEN RAISE EXCEPTION 'unavailable'; END IF;
  IF _action IS NULL OR _action NOT IN ('hold','schedule','release','review')
    OR (_action='schedule' AND (n.handled_at IS NULL OR n.id_legal_hold OR _keep_through IS NULL
      OR NOT isfinite(_keep_through) OR _keep_through<today))
    OR (_action='release' AND NOT n.id_legal_hold)
    OR (_action='review' AND NOT n.id_legal_hold AND n.handled_at IS NOT NULL AND n.id_delete_after IS NULL)
    THEN RAISE EXCEPTION 'invalid_retention'; END IF;
  UPDATE private.cancellation_notices SET
    id_legal_hold=CASE WHEN _action='review' THEN id_legal_hold ELSE _action='hold' END,
    id_delete_after=CASE WHEN _action='schedule' THEN _keep_through+1 WHEN _action='review' THEN id_delete_after END,
    id_reviewed_at=CASE WHEN _action='release' THEN NULL ELSE now() END
    WHERE id=_id;
  INSERT INTO public.admin_audit_log(admin_user_id,action,target_identifier,success,details)
  VALUES(auth.uid(),'notice_id_'||_action,_id::text,true,jsonb_build_object('keep_through',_keep_through));
END $$;
REVOKE ALL ON FUNCTION public.admin_notice_retention(uuid,text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_notice_retention(uuid,text,date) TO authenticated;

CREATE FUNCTION private.purge_notice_ids() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE removed integer;
BEGIN
  UPDATE private.cancellation_notices SET id_cipher=NULL,id_removed_at=now(),id_delete_after=NULL
    WHERE handled_at IS NOT NULL AND NOT id_legal_hold AND id_removed_at IS NULL
      AND id_delete_after <= (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  GET DIAGNOSTICS removed=ROW_COUNT;
  RETURN removed;
END $$;
REVOKE ALL ON FUNCTION private.purge_notice_ids() FROM PUBLIC,anon,authenticated,service_role;
SELECT cron.schedule('purge-cancellation-ids','20 2 * * *','SELECT private.purge_notice_ids()');

-- Commit closure and the retention decision together.
CREATE FUNCTION public.admin_finish_notice(_id uuid,_resolution text,_action text,_keep_through date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF _action NOT IN ('hold','schedule') THEN RAISE EXCEPTION 'invalid_retention'; END IF;
  PERFORM public.admin_close_cancellation_notice(_id,_resolution);
  PERFORM public.admin_notice_retention(_id,_action,_keep_through);
END $$;
REVOKE ALL ON FUNCTION public.admin_finish_notice(uuid,text,text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_finish_notice(uuid,text,text,date) TO authenticated;
