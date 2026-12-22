-- Local only. The worker can browse before either approval.
BEGIN;
UPDATE public.billing_settings SET value = 'off' WHERE key = 'task_billing';
UPDATE private.guardian_policy SET terms='Local test consent for participation only';
DO $$
DECLARE
  worker uuid := gen_random_uuid();
  owner_id uuid := gen_random_uuid();
  task uuid := gen_random_uuid();
  conversation uuid := gen_random_uuid();
  request uuid;
BEGIN
  INSERT INTO auth.users(id,email,aud,role,raw_user_meta_data) VALUES
    (owner_id,'adult@participation.invalid','authenticated','authenticated','{}'),
    (worker,'worker@participation.invalid','authenticated','authenticated',jsonb_build_object(
      'birth_date',(CURRENT_DATE - interval '16 years')::date,'app_role','bee',
      'signup_details',jsonb_build_object('gender','unspecified')));
  INSERT INTO private.user_birth_dates VALUES (owner_id,(CURRENT_DATE - interval '18 years')::date);
  INSERT INTO public.user_roles(user_id,role) VALUES (owner_id,'tasker'),(owner_id,'admin');
  IF NOT private.participation_allowed(owner_id) OR NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id=worker AND role='bee'
  ) THEN RAISE EXCEPTION 'registration or adult boundary failed'; END IF;
  INSERT INTO public.tasks(id,creator_id,category,name,short_desc,payment)
    VALUES(task,owner_id,'housework','test','test',10);
  UPDATE public.tasks SET screening='clean' WHERE id=task;
  INSERT INTO public.conversations(id,participant_1,participant_2,task_id) VALUES(conversation,owner_id,worker,task);
  PERFORM set_config('request.jwt.claims',json_build_object('sub',worker,'role','authenticated')::text,true);
  IF (public.my_guardian_status()->>'can_participate')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'worker not gated';
  END IF;
  BEGIN
    INSERT INTO public.task_applications(task_id,applicant_id) VALUES(task,worker);
    RAISE EXCEPTION 'application allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'guardian_consent_required' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.messages(conversation_id,sender_id,content) VALUES(conversation,worker,'test');
    RAISE EXCEPTION 'chat allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'guardian_consent_required' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.messages(conversation_id,sender_id,content) VALUES(conversation,owner_id,'test');
    RAISE EXCEPTION 'incoming chat allowed';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'recipient_consent_required' THEN RAISE; END IF; END;
  SET LOCAL ROLE authenticated;
  IF NOT EXISTS (SELECT 1 FROM public.tasks WHERE id=task) THEN RAISE EXCEPTION 'browsing blocked'; END IF;
  IF EXISTS (SELECT 1 FROM public.conversations WHERE id=conversation) THEN RAISE EXCEPTION 'unapproved chat visible'; END IF;
  RESET ROLE;
  request := public.issue_guardian_request(worker,'parent@participation.invalid',repeat('b',64),false);
  PERFORM public.submit_guardian_invitation(repeat('b',64),'Test Guardian','parent',true);
  IF private.participation_allowed(worker) THEN RAISE EXCEPTION 'missing admin decision'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',owner_id,'role','authenticated')::text,true);
  PERFORM public.admin_decide_guardian_request(request,true,'');
  IF NOT private.participation_allowed(worker) OR EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id=worker AND role='tasker'
  ) THEN RAISE EXCEPTION 'wrong permissions after approval'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',worker,'role','authenticated')::text,true);
  UPDATE private.user_birth_dates SET birth_date=(CURRENT_DATE - interval '13 years')::date WHERE user_id=worker;
  BEGIN
    INSERT INTO public.tasks(creator_id,category,name,short_desc,payment)
      VALUES(worker,'housework','test','test',10);
    RAISE EXCEPTION 'parent consent bypassed publisher age';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'role_age_restricted' THEN RAISE; END IF; END;
  -- Simulate a birthday after the bee role was granted.
  UPDATE private.user_birth_dates SET birth_date=(CURRENT_DATE - interval '22 years')::date WHERE user_id=worker;
  BEGIN
    INSERT INTO public.task_applications(task_id,applicant_id) VALUES(task,worker);
    RAISE EXCEPTION 'overage worker applied';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'role_age_restricted' THEN RAISE; END IF; END;
  UPDATE private.user_birth_dates SET birth_date=(CURRENT_DATE - interval '16 years')::date WHERE user_id=worker;
  INSERT INTO public.task_applications(task_id,applicant_id) VALUES(task,worker);
  INSERT INTO public.messages(conversation_id,sender_id,content) VALUES(conversation,worker,'test');
  SET LOCAL ROLE authenticated;
  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id=conversation)
     OR NOT EXISTS (SELECT 1 FROM public.messages WHERE conversation_id=conversation)
     THEN RAISE EXCEPTION 'approved chat unavailable'; END IF;
  RESET ROLE;
END $$;
ROLLBACK;
