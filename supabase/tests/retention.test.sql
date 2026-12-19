-- Use only with a local stack. HTTP work queued by triggers rolls back too.
BEGIN;
UPDATE public.billing_settings SET value = 'off' WHERE key = 'task_billing';
DO $$
DECLARE
  sender uuid := gen_random_uuid();
  recipient uuid := gen_random_uuid();
  reviewer uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  chat uuid := gen_random_uuid();
  automatic uuid := gen_random_uuid();
  manual uuid := gen_random_uuid();
  denied uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email,aud,role)
    SELECT u,u::text || '@chat.invalid','authenticated','authenticated'
      FROM unnest(ARRAY[sender,recipient,reviewer]) u;
  INSERT INTO private.user_birth_dates(user_id,birth_date)
    SELECT u,(CURRENT_DATE - interval '20 years')::date FROM unnest(ARRAY[sender,recipient,reviewer]) u;
  INSERT INTO public.user_roles(user_id,role) VALUES(sender,'bee'),(recipient,'tasker'),(reviewer,'admin');
  INSERT INTO public.tasks(id,creator_id,category,name,short_desc,payment)
    VALUES(task,recipient,'housework','chat fixture','test',10);
  UPDATE public.tasks SET screening='clean' WHERE id=task;
  INSERT INTO public.conversations(id,participant_1,participant_2,task_id) VALUES(chat,sender,recipient,task);
  INSERT INTO public.task_applications(task_id,applicant_id) VALUES(task,sender);
  INSERT INTO storage.objects(bucket_id,name,owner) VALUES
    ('chat-media',chat::text||'/1.jpg',sender),('task-images',recipient::text||'/1.jpg',recipient);
  UPDATE public.tasks SET image_url='https://example.invalid/storage/v1/object/sign/task-images/'||recipient||'/1.jpg?token=dummy' WHERE id=task;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',recipient,'role','authenticated')::text,true);
  PERFORM public.archive_task(task,recipient);
  PERFORM set_config('request.jwt.claims','{}',true);
  UPDATE public.tasks SET archived_at=now()-interval '7 years'+interval '1 second' WHERE id=task;
  UPDATE public.task_applications SET archived_at=now()-interval '7 years' WHERE task_id=task;
  UPDATE public.task_applications SET archived_at=now() WHERE task_id=task;
  IF EXISTS(SELECT FROM public.task_applications WHERE task_id=task AND archived_at > now()-interval '7 years')
    THEN RAISE EXCEPTION 'withdrawal clock restarted'; END IF;
  IF has_function_privilege('authenticated','public.retention_batch()','EXECUTE')
    OR has_function_privilege('anon','public.retention_result(uuid[],boolean)','EXECUTE')
    THEN RAISE EXCEPTION 'public cleanup access'; END IF;
  UPDATE public.archived_records SET archived_at=now()-interval '7 years' WHERE record_id=task::text OR record_data->>'task_id'=task::text;
  INSERT INTO private.retention_holds VALUES(task,'fixture',now()+interval '1 day');
  IF public.purge_expired_archives() <> 0 OR NOT EXISTS(SELECT FROM public.task_applications WHERE task_id=task)
    THEN RAISE EXCEPTION 'hold'; END IF;
  DELETE FROM private.retention_holds WHERE task_id=task;
  IF public.purge_expired_archives() <> 1 OR NOT EXISTS(SELECT FROM public.tasks WHERE id=task)
    THEN RAISE EXCEPTION 'before cutoff'; END IF;
  UPDATE public.tasks SET archived_at=now()-interval '7 years' WHERE id=task;
  IF public.purge_expired_archives() <> 1 THEN RAISE EXCEPTION 'archive count'; END IF;
  IF EXISTS(SELECT FROM public.tasks WHERE id=task) OR EXISTS(SELECT FROM public.conversations WHERE id=chat)
    OR EXISTS(SELECT FROM public.task_applications WHERE task_id=task)
    OR EXISTS(SELECT FROM public.archived_records WHERE record_id=task::text OR record_data->>'task_id'=task::text)
    THEN RAISE EXCEPTION 'data left'; END IF;
  IF jsonb_array_length(public.retention_batch()->'files') <> 2 THEN RAISE EXCEPTION 'missing files'; END IF;
  INSERT INTO public.tasks(creator_id,category,name,short_desc,payment,image_url)
    VALUES(recipient,'housework','shared','test',10,'https://example.invalid/task-images/'||recipient||'/1.jpg?new');
  IF jsonb_array_length(public.retention_batch()->'files') <> 1 THEN RAISE EXCEPTION 'shared file'; END IF;
  PERFORM public.retention_result('{}',true);
  IF NOT (public.retention_batch()->>'failed')::boolean THEN RAISE EXCEPTION 'failure log'; END IF;
  PERFORM public.retention_result(ARRAY(SELECT object_id FROM private.retention_files),false);
  IF public.purge_expired_archives() <> 0 OR EXISTS(SELECT FROM private.retention_files)
    THEN RAISE EXCEPTION 'retry'; END IF;
END $$;
ROLLBACK;
