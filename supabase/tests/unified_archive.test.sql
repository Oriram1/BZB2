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
  order_key uuid := gen_random_uuid();
  shared uuid := gen_random_uuid();
  taken uuid := gen_random_uuid();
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
  INSERT INTO public.tasks(id,creator_id,category,name,short_desc,payment)
    SELECT x,recipient,'housework','shared picture','fixture',10 FROM unnest(ARRAY[shared,taken]) x;
  UPDATE public.tasks SET screening='clean',image_url='/task-images/'||recipient||'/a.jpg' WHERE id IN (task,shared,taken);
  INSERT INTO public.task_applications(task_id,applicant_id,status) VALUES(task,sender,'pending'),(taken,sender,'accepted');
  INSERT INTO storage.objects(bucket_id,name,owner) VALUES
    ('task-images',recipient||'/a.jpg',recipient),('chat-media',chat||'/img.jpg',sender);
  INSERT INTO public.messages(conversation_id,sender_id,content,attachment_path,attachment_type)
    VALUES(chat,sender,'',chat||'/img.jpg','image');
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(recipient,'quarterly','active',now(),now()+interval '3 months');
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,applied_at,deal_number)
    VALUES(order_key,recipient,'quarterly','initial',30,'refunded',now(),now(),890901);
  INSERT INTO public.billing_charges(user_id,purpose,task_id,amount,status,paid_at,deal_number)
    VALUES(recipient,'task',task,3,'paid',now(),890902);
  IF (public.apply_refund_cancellation(recipient,ARRAY[task,task,taken],order_key)->>'removed')::int<>1
    THEN RAISE EXCEPTION 'incorrect archive count'; END IF;
  IF (SELECT count(*) FROM public.archived_records WHERE archive_reason='refund' AND
    (record_id=task::text OR record_data->>'task_id'=task::text))<>2
    OR EXISTS(SELECT FROM public.task_refunds WHERE task_id=task)
    OR NOT EXISTS(SELECT FROM public.tasks WHERE id=taken AND archived_at IS NULL)
    OR NOT EXISTS(SELECT FROM public.conversations WHERE id=chat AND task_id=task)
    OR NOT EXISTS(SELECT FROM public.messages WHERE conversation_id=chat)
    OR NOT EXISTS(SELECT FROM public.billing_charges WHERE task_id=task AND status='paid')
    THEN RAISE EXCEPTION 'archive snapshot or related records'; END IF;
  IF private.archive_task_once(task,recipient,NULL,'hidden_expired') THEN RAISE EXCEPTION 'archived twice'; END IF;
  IF has_table_privilege('authenticated','public.tasks','DELETE')
    OR has_function_privilege('authenticated','private.archive_task_once(uuid,uuid,uuid,text)','EXECUTE')
    OR EXISTS(SELECT FROM storage.buckets WHERE id='task-images' AND public)
    THEN RAISE EXCEPTION 'archive bypass'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',sender,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  IF EXISTS(SELECT FROM public.tasks WHERE id=task)
    OR EXISTS(SELECT FROM public.task_applications WHERE task_id=task)
    OR EXISTS(SELECT FROM public.conversations WHERE id=chat)
    OR EXISTS(SELECT FROM public.messages WHERE conversation_id=chat)
    OR EXISTS(SELECT FROM storage.objects WHERE name=chat||'/img.jpg')
    THEN RAISE EXCEPTION 'archived data visible'; END IF;
  IF NOT EXISTS(SELECT FROM storage.objects WHERE name=recipient||'/a.jpg') THEN RAISE EXCEPTION 'shared image missing'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',reviewer,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  PERFORM public.admin_archive_task(shared);
  RESET ROLE;
  IF NOT EXISTS(SELECT FROM public.archived_records WHERE record_id=shared::text AND archive_reason='admin' AND archived_by=reviewer)
    THEN RAISE EXCEPTION 'admin archive'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',recipient,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  PERFORM public.archive_task(taken,recipient);
  IF EXISTS(SELECT FROM storage.objects WHERE name=recipient||'/a.jpg') THEN RAISE EXCEPTION 'archived image still visible'; END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT FROM public.archived_records WHERE record_id=taken::text AND archive_reason='owner')
    THEN RAISE EXCEPTION 'owner archive'; END IF;
END $$;
ROLLBACK;
