-- No content or signed URLs in the operational log. Only privileged operators
-- can place an entire task (including its applications and chat) on hold.
CREATE TABLE private.retention_holds (
  task_id uuid PRIMARY KEY, reason_code text NOT NULL, review_until timestamptz NOT NULL
);
CREATE TABLE private.retention_files (
  object_id uuid PRIMARY KEY, bucket text NOT NULL CHECK (bucket IN ('task-images','chat-media')),
  path text NOT NULL, version text, queued_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE private.retention_runs (
  ran_at timestamptz DEFAULT clock_timestamp(), tasks int, applications int,
  archives int, files int, failure text
);
ALTER TABLE private.retention_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.retention_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.retention_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.retention_holds, private.retention_files, private.retention_runs FROM PUBLIC, anon, authenticated;

-- Archiving the parent must not restart a withdrawn application's clock.
CREATE FUNCTION private.keep_withdrawal_date() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.archived_at := OLD.archived_at;
  RETURN NEW;
END;
$$;
CREATE TRIGGER preserve_withdrawal_date BEFORE UPDATE OF archived_at ON public.task_applications
  FOR EACH ROW WHEN (OLD.archived_at IS NOT NULL AND NEW.archived_at > OLD.archived_at)
  EXECUTE FUNCTION private.keep_withdrawal_date();

CREATE OR REPLACE FUNCTION public.purge_expired_archives() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  cutoff timestamptz := now() - interval '7 years';
  ids uuid[]; chats uuid[]; held uuid[];
  nt int; na int; nr int; nf int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('archive_retention'));
  SELECT ARRAY(SELECT task_id FROM private.retention_holds WHERE review_until > now()) INTO held;
  SELECT ARRAY(SELECT t.id FROM public.tasks t WHERE t.archived_at <= cutoff
    AND t.id <> ALL(held)
    AND NOT EXISTS (SELECT FROM public.task_applications a WHERE a.task_id=t.id
      AND (a.archived_at IS NULL OR a.archived_at > cutoff))
    AND NOT EXISTS (SELECT FROM public.archived_records r WHERE r.table_name='tasks'
      AND r.record_id=t.id::text AND r.archived_at > cutoff)
    FOR UPDATE) INTO ids;
  SELECT ARRAY(SELECT id FROM public.conversations WHERE task_id=ANY(ids) FOR UPDATE) INTO chats;

  -- Queue only existing objects tied to the creator or exact chat folder.
  INSERT INTO private.retention_files(object_id,bucket,path,version)
  SELECT o.id,o.bucket_id,o.name,o.version FROM storage.objects o JOIN public.tasks t
    ON o.bucket_id='task-images' AND coalesce(o.owner_id,o.owner::text)=t.creator_id::text
    AND split_part(o.name,'/',1)=t.creator_id::text
    AND right(split_part(t.image_url,'?',1),length(o.name)+13)='/task-images/'||o.name
    WHERE t.id=ANY(ids)
  UNION
  SELECT o.id,o.bucket_id,o.name,o.version FROM storage.objects o
    WHERE o.bucket_id='chat-media' AND split_part(o.name,'/',1)=ANY(chats::text[])
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS nf=ROW_COUNT;

  DELETE FROM public.notifications WHERE data->>'task_id'=ANY(ids::text[])
    OR data->>'conversation_id'=ANY(chats::text[]);
  DELETE FROM public.conversations WHERE id=ANY(chats);
  DELETE FROM public.task_applications a WHERE a.archived_at <= cutoff AND a.task_id <> ALL(held);
  GET DIAGNOSTICS na=ROW_COUNT;
  DELETE FROM public.tasks WHERE id=ANY(ids);
  GET DIAGNOSTICS nt=ROW_COUNT;
  DELETE FROM public.archived_records r WHERE r.archived_at <= cutoff
    AND CASE r.table_name
      WHEN 'tasks' THEN r.record_id <> ALL(held::text[])
        AND NOT EXISTS (SELECT FROM public.tasks t WHERE t.id::text=r.record_id)
      WHEN 'task_applications' THEN coalesce(r.record_data->>'task_id','') <> ALL(held::text[])
        AND NOT EXISTS (SELECT FROM public.task_applications a WHERE a.id::text=r.record_id)
      ELSE true END;
  GET DIAGNOSTICS nr=ROW_COUNT;
  INSERT INTO private.retention_runs(tasks,applications,archives,files) VALUES(nt,na,nr,nf);
  RETURN nr;
EXCEPTION WHEN OTHERS THEN
  INSERT INTO private.retention_runs(failure) VALUES(SQLSTATE);
  RAISE WARNING 'archive retention failed (%)', SQLSTATE;
  RETURN -1;
END;
$$;

-- Storage API deletes the blob. Never delete storage.objects directly.
CREATE FUNCTION public.retention_batch() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM private.retention_files f WHERE NOT EXISTS (
    SELECT FROM storage.objects o WHERE o.id=f.object_id AND o.bucket_id=f.bucket
      AND o.name=f.path AND o.version IS NOT DISTINCT FROM f.version)
    OR (f.bucket='task-images' AND EXISTS (SELECT FROM public.tasks t
      WHERE right(split_part(t.image_url,'?',1),length(f.path)+13)='/task-images/'||f.path))
    OR (f.bucket='chat-media' AND EXISTS (SELECT FROM public.messages m WHERE m.attachment_path=f.path));
  RETURN jsonb_build_object('failed', (SELECT failure IS NOT NULL FROM private.retention_runs ORDER BY ran_at DESC LIMIT 1),
    'files',ARRAY(SELECT jsonb_build_object('id',object_id,'bucket',bucket,'path',path)
      FROM private.retention_files ORDER BY queued_at,object_id LIMIT 100));
END;
$$;
CREATE FUNCTION public.retention_result(_deleted uuid[], _failed boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n int;
BEGIN
  DELETE FROM private.retention_files WHERE object_id=ANY(_deleted);
  GET DIAGNOSTICS n=ROW_COUNT;
  INSERT INTO private.retention_runs(files,failure) VALUES(n,CASE WHEN _failed THEN 'storage' END);
END;
$$;
REVOKE ALL ON FUNCTION public.retention_batch(), public.retention_result(uuid[],boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.retention_batch(), public.retention_result(uuid[],boolean) TO service_role;

CREATE FUNCTION private.run_archive_retention() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE target text; secret text; count_removed int;
BEGIN
  count_removed := public.purge_expired_archives();
  IF count_removed >= 0 AND NOT EXISTS (SELECT FROM private.retention_files) THEN RETURN; END IF;
  BEGIN
    SELECT regexp_replace(decrypted_secret,'/task-screen/?$','/archive-cleanup') INTO target
      FROM vault.decrypted_secrets WHERE name='task_screen_url';
    SELECT decrypted_secret INTO secret FROM vault.decrypted_secrets WHERE name='notify_dispatch_secret';
    IF target IS NULL OR target !~ '/archive-cleanup$' OR secret IS NULL THEN RAISE EXCEPTION 'missing_config'; END IF;
    PERFORM net.http_post(url:=target,body:='{}'::jsonb,
      headers:=jsonb_build_object('Content-Type','application/json','x-notify-secret',secret),timeout_milliseconds:=60000);
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO private.retention_runs(failure) VALUES('dispatch');
    RAISE WARNING 'archive cleanup dispatch failed';
  END;
END;
$$;
REVOKE ALL ON FUNCTION private.run_archive_retention() FROM PUBLIC, anon, authenticated;
SELECT cron.schedule('purge-expired-archives','0 3 * * *','SELECT private.run_archive_retention()');
