BEGIN;
DO $$
DECLARE u uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); o2 uuid:=gen_random_uuid();
  first_task uuid:=gen_random_uuid(); kept uuid:=gen_random_uuid(); taken uuid:=gen_random_uuid(); n int;
BEGIN
  INSERT INTO auth.users(id,email,aud,role) VALUES(u,u::text||'@sep.invalid','authenticated','authenticated');
  INSERT INTO private.user_birth_dates(user_id,birth_date) VALUES(u,'1990-01-01');
  INSERT INTO public.user_roles(user_id,role) VALUES(u,'tasker');
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,applied_at,deal_number)
    VALUES(o,u,'quarterly','initial',30,'refunded',now(),now(),88001),(o2,u,'quarterly','initial',30,'refunded',now(),now(),88002);
  PERFORM set_config('app.task_billing_write','1',true);
  UPDATE public.billing_settings SET value='off' WHERE key='task_billing';
  INSERT INTO public.tasks(id,creator_id,category,name,short_desc,payment)
    SELECT x, u, 'housework', 'מטלה', 'fixture', 10 FROM unnest(ARRAY[first_task,kept,taken]) x;
  UPDATE public.billing_settings SET value='on' WHERE key='task_billing';
  PERFORM set_config('app.sync_accepted_count','on',true);
  UPDATE public.tasks SET accepted_count=1 WHERE id=taken;
  PERFORM set_config('app.sync_accepted_count','off',true);
  IF NOT EXISTS(SELECT FROM public.tasks WHERE id=taken AND accepted_count=1 AND status='open') THEN RAISE EXCEPTION 'fixture'; END IF;
  INSERT INTO public.billing_user_state(user_id,first_task_id) VALUES(u,first_task)
    ON CONFLICT(user_id) DO UPDATE SET first_task_id=excluded.first_task_id;

  IF has_function_privilege('authenticated','public.finish_keep_tasks_charge(uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.record_refund_cancellation(uuid,uuid,text,text,boolean,uuid[],numeric)','EXECUTE')
    THEN RAISE EXCEPTION 'browser access'; END IF;
  BEGIN
    PERFORM public.record_refund_cancellation(o,u,'whatever',NULL,false,'{}',0);
    RAISE EXCEPTION 'bad reason';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- Failed keep charge: the refund stands, only the untaken non-first kept task goes.
  PERFORM public.record_refund_cancellation(o,u,'service_problem','לא עבד',true,ARRAY[kept,taken,first_task],3);
  n:=public.finish_keep_tasks_charge(o,'failed');
  IF n <> 1 OR NOT EXISTS(SELECT FROM public.tasks WHERE id=kept AND archived_at IS NOT NULL)
    OR NOT EXISTS(SELECT FROM public.archived_records WHERE record_id=kept::text AND archive_reason='keep_charge_failed')
    OR NOT EXISTS(SELECT FROM public.tasks WHERE id=taken AND archived_at IS NULL)
    OR NOT EXISTS(SELECT FROM public.tasks WHERE id=first_task AND archived_at IS NULL) THEN RAISE EXCEPTION 'removal %', n; END IF;
  BEGIN
    PERFORM public.finish_keep_tasks_charge(o,'paid');
    RAISE EXCEPTION 'finished twice';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'not_found' THEN RAISE; END IF; END;

  -- Unknown outcome keeps tasks and goes to staff review.
  PERFORM public.record_refund_cancellation(o2,u,NULL,NULL,true,ARRAY[taken],3);
  IF public.finish_keep_tasks_charge(o2,'unknown') <> 0 THEN RAISE EXCEPTION 'unknown removed'; END IF;
  IF NOT EXISTS(SELECT FROM private.refund_reviews WHERE order_id=o2 AND resolved_at IS NULL) THEN RAISE EXCEPTION 'no review'; END IF;
  IF (SELECT charge_status FROM private.refund_cancellations WHERE order_id=o) <> 'failed' THEN RAISE EXCEPTION 'status'; END IF;
END $$;
ROLLBACK;
