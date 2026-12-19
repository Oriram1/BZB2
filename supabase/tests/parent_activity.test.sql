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
  INSERT INTO public.task_applications(task_id,applicant_id,status) VALUES(task,sender,'accepted');
  PERFORM set_config('request.jwt.claims',json_build_object('sub',recipient,'role','authenticated')::text,true);
  PERFORM public.complete_task(task,73.5);
  IF (public.parent_activity(sender)->>'completed')::int<>1 OR (public.parent_activity(sender)->>'total_earned')::numeric<>73.5
    THEN RAISE EXCEPTION 'completion report'; END IF;
  UPDATE public.task_applications SET archived_at=now() WHERE task_id=task;
  IF public.parent_activity(sender)->'tasks' <> '[]'::jsonb THEN RAISE EXCEPTION 'withdrawn application exposed'; END IF;
  UPDATE public.task_applications SET archived_at=NULL WHERE task_id=task;
  PERFORM public.archive_task(task,recipient);
  UPDATE public.task_applications SET archived_at=NULL WHERE task_id=task;
  IF public.parent_activity(sender) <> '{"tasks":[],"completed":0,"total_tasks":0,"total_earned":73.5}'::jsonb
    OR public.parent_activity(sender,now()) <> public.parent_activity(sender)
    OR (public.parent_activity(sender,now()+interval '1 day')->>'total_earned')::numeric <> 0
    OR (public.parent_activity(recipient)->>'total_earned')::numeric <> 0
    OR has_function_privilege('authenticated','public.parent_activity(uuid,timestamptz)','EXECUTE')
    THEN RAISE EXCEPTION 'archive privacy'; END IF;
  UPDATE public.task_applications SET archived_at=now()-interval '8 years' WHERE task_id=task;
  PERFORM public.purge_expired_archives();
  IF (public.parent_activity(sender)->>'total_earned')::numeric <> 0 THEN RAISE EXCEPTION 'stale earnings'; END IF;
END $$;
ROLLBACK;
