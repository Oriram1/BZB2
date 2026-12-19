BEGIN;
DO $$
DECLARE u uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); r jsonb; i int;
BEGIN
  INSERT INTO auth.users(id,email,aud,role) SELECT x,x::text||'@cancel.invalid','authenticated','authenticated' FROM unnest(ARRAY[u,staff]) x;
  INSERT INTO public.user_roles(user_id,role) VALUES(staff,'admin');
  IF has_function_privilege('anon','public.submit_cancellation_notice(uuid,text,text,text,text,text,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.submit_cancellation_notice(uuid,text,text,text,text,text,text)','EXECUTE')
    THEN RAISE EXCEPTION 'browser can submit directly'; END IF;
  ASSERT NOT has_function_privilege('authenticated','public.submit_cancellation_notice(uuid,text,text,text,text,text,text,boolean)','EXECUTE');
  ASSERT NOT has_function_privilege('anon','public.submit_cancellation_notice(uuid,text,text,text,text,text,text,boolean)','EXECUTE');
  PERFORM public.submit_cancellation_notice(NULL,'שם','000000018','extended@cancel.invalid',NULL,NULL,'ext',true);
  r:=public.submit_cancellation_notice(NULL,'ישראל ישראלי','000000018','a@cancel.invalid',NULL,NULL,'h1');
  IF r->>'reference' !~ '^C-[0-9A-F]{8}$' THEN RAISE EXCEPTION 'reference'; END IF;
  PERFORM public.submit_cancellation_notice(u,'ישראל ישראלי','000000018','b@cancel.invalid','0501234567','x','h2');
  -- Throttle: five per hour per requester or email.
  FOR i IN 1..4 LOOP PERFORM public.submit_cancellation_notice(NULL,'שם','000000018','c@cancel.invalid',NULL,NULL,'h3'); END LOOP;
  BEGIN
    PERFORM public.submit_cancellation_notice(NULL,'שם','000000018','C@cancel.invalid',NULL,NULL,'h4');
    PERFORM public.submit_cancellation_notice(NULL,'שם','000000018','C@cancel.invalid',NULL,NULL,'h4');
    RAISE EXCEPTION 'no throttle';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'too_many_notices' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.submit_cancellation_notice(NULL,'שם','12345','d@cancel.invalid',NULL,NULL,'h5');
    RAISE EXCEPTION 'bad id accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;

  PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.admin_cancellation_notices();
    RAISE EXCEPTION 'staff only';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'not_authorized' THEN RAISE; END IF; END;
  BEGIN
    PERFORM 1 FROM private.cancellation_notices;
    RAISE EXCEPTION 'table readable';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims',json_build_object('sub',staff,'role','authenticated')::text,true);
  ASSERT EXISTS(SELECT FROM public.admin_cancellation_notices() WHERE email='extended@cancel.invalid' AND extended_review);
  ASSERT EXISTS(SELECT FROM public.admin_cancellation_notices() WHERE reference=r->>'reference' AND NOT extended_review);
  IF (SELECT id_number_tail FROM public.admin_cancellation_notices() WHERE reference=r->>'reference') <> '018'
    THEN RAISE EXCEPTION 'masking'; END IF;
  IF NOT EXISTS(SELECT FROM public.admin_cancellation_notices() WHERE user_id=u) THEN RAISE EXCEPTION 'linked user missing'; END IF;
  PERFORM public.admin_close_cancellation_notice((r->>'id')::uuid,'בוטל והוחזר');
  IF EXISTS(SELECT FROM public.admin_cancellation_notices() WHERE reference=r->>'reference') THEN RAISE EXCEPTION 'still open'; END IF;
  IF NOT EXISTS(SELECT FROM public.admin_cancellation_notices(true) WHERE reference=r->>'reference' AND handled_at IS NOT NULL)
    THEN RAISE EXCEPTION 'history'; END IF;
  BEGIN
    PERFORM public.admin_close_cancellation_notice((r->>'id')::uuid,'שוב');
    RAISE EXCEPTION 'closed twice';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'not_found' THEN RAISE; END IF; END;
END $$;
ROLLBACK;
