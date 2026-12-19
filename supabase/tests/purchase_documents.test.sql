BEGIN;
DO $$
DECLARE u uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); doc jsonb; job jsonb; n int;
BEGIN
 ASSERT NOT has_function_privilege('anon','public.my_purchase_documents()','execute');
 ASSERT NOT has_function_privilege('authenticated','public.claim_purchase_mail()','execute');
 ASSERT NOT has_function_privilege('authenticated','public.finish_purchase_mail(uuid,text,text)','execute');
 ASSERT NOT has_table_privilege('authenticated','private.purchase_documents','SELECT');
 ASSERT NOT (public.purchase_terms() ?| ARRAY['owner_id','recipient','message','ref']);
 INSERT INTO auth.users(id,email,aud,role) VALUES(u,'test-purchase@local.invalid','authenticated','authenticated');
 PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 INSERT INTO public.billing_charges(user_id,purpose,amount,status) VALUES(u,'card_setup',0,'paid');
 ASSERT NOT EXISTS(SELECT FROM public.my_purchase_documents());
 UPDATE private.merchant SET legal_name='עסק לדוגמה',registration='123',address='דוגמה',phone='123';
 INSERT INTO public.payment_orders(id,user_id,kind,amount,plan_id) VALUES(o,u,'initial',30,'quarterly');
 ASSERT NOT EXISTS(SELECT FROM public.my_purchase_documents());
 UPDATE private.merchant SET legal_name='שם חדש';
 UPDATE public.payment_orders SET status='paid',paid_at=now(),deal_number=9911155 WHERE id=o;
 UPDATE public.payment_orders SET status='paid' WHERE id=o;
 SELECT x INTO STRICT doc FROM public.my_purchase_documents() x;
 ASSERT doc->'lines'->>0 LIKE 'עסק לדוגמה%';
 UPDATE private.purchase_documents SET next_attempt=NULL WHERE owner_id<>u;
 SELECT x INTO STRICT job FROM public.claim_purchase_mail() x;
 ASSERT NOT EXISTS(SELECT FROM public.claim_purchase_mail());
 PERFORM public.finish_purchase_mail((job->>'lease')::uuid,'demo','sent');
 UPDATE private.purchase_documents SET next_attempt=now() WHERE owner_id=u;
 SELECT x INTO STRICT job FROM public.claim_purchase_mail() x;
 ASSERT job->>'message'='demo';
 PERFORM public.finish_purchase_mail((job->>'lease')::uuid,NULL,'delivered');
 ASSERT NOT EXISTS(SELECT FROM private.order_disclosure_receipts WHERE order_id=o);
 PERFORM set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
 ASSERT NOT EXISTS(SELECT FROM public.my_purchase_documents());
 BEGIN
  PERFORM public.confirm_purchase_document((doc->>'id')::uuid);
  RAISE EXCEPTION 'foreign receipt';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'document_unavailable' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
 PERFORM public.confirm_purchase_document((doc->>'id')::uuid);
 PERFORM public.confirm_purchase_document((doc->>'id')::uuid);
 ASSERT EXISTS(SELECT FROM private.order_disclosure_receipts WHERE order_id=o);
 INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end,is_trial)
 VALUES(u,'quarterly','active',now(),now()+interval '1 month',true);
 INSERT INTO public.billing_charges(user_id,purpose,amount,status,paid_at,deal_number)
 VALUES(u,'task',3,'paid',now(),9911156);
 SELECT count(*) INTO n FROM public.my_purchase_documents();
 ASSERT n=3;
 UPDATE private.merchant SET registration=NULL;
 INSERT INTO public.payment_orders(user_id,kind,amount,plan_id,status,paid_at,deal_number)
 VALUES(u,'renewal',30,'quarterly','paid',now(),9911157);
 SELECT x INTO STRICT doc FROM public.my_purchase_documents() x WHERE x->>'complete'='false';
 BEGIN
  PERFORM public.confirm_purchase_document((doc->>'id')::uuid);
  RAISE EXCEPTION 'incomplete disclosure';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'document_unavailable' THEN RAISE; END IF; END;
 FOR job IN SELECT x FROM public.claim_purchase_mail() x LOOP
   PERFORM public.finish_purchase_mail((job->>'lease')::uuid,NULL,'bounced');
 END LOOP;
 ASSERT EXISTS(SELECT FROM public.my_purchase_documents() x WHERE x->>'failed'='true');
 ASSERT NOT EXISTS(SELECT FROM public.claim_purchase_mail());
END $$;
ROLLBACK;
