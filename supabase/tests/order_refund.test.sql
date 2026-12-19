BEGIN;
DO $$
DECLARE u uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); o uuid:=gen_random_uuid();
  t timestamptz:=now()-interval '24 days'; r jsonb; claim uuid;
BEGIN
  INSERT INTO auth.users(id,email,aud,role) SELECT i,i::text||'@refund.invalid','authenticated','authenticated' FROM unnest(ARRAY[u,staff]) i;
  INSERT INTO private.user_birth_dates(user_id,birth_date) VALUES(u,'1995-01-01'),(staff,'1990-01-01');
  INSERT INTO public.user_roles(user_id,role) VALUES(staff,'admin'),(u,'tasker');
  INSERT INTO public.billing_user_state(user_id,refund_14d_used_at) VALUES(u,t-interval '1 year')
    ON CONFLICT(user_id) DO UPDATE SET refund_14d_used_at=excluded.refund_14d_used_at;
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(u,'quarterly','active',t,now()+interval '2 months');
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,applied_at,created_at,deal_number)
    VALUES(o,u,'quarterly','initial',30,'paid',t,t,t,99001123);
  IF public.cancel_refund_eligibility(u)->>'reason' IS DISTINCT FROM 'refund_requires_review' THEN RAISE EXCEPTION 'no evidence'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',staff,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.request_refund_review(o);
    RAISE EXCEPTION 'foreign order';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'not_found' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  r:=public.request_refund_review(o);
  IF public.request_refund_review(o) <> r THEN RAISE EXCEPTION 'duplicate review'; END IF;
  BEGIN
    PERFORM public.admin_refund_reviews();
    RAISE EXCEPTION 'staff only';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'not_authorized' THEN RAISE; END IF; END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',staff,'role','authenticated')::text,true);
  IF NOT EXISTS(SELECT FROM public.admin_refund_reviews() WHERE order_id=o) THEN RAISE EXCEPTION 'missing review'; END IF;
  PERFORM public.admin_close_refund_review((r->>'id')::uuid,'fixture');
  IF EXISTS(SELECT FROM public.admin_refund_reviews() WHERE order_id=o) THEN RAISE EXCEPTION 'review not closed'; END IF;
  INSERT INTO private.order_disclosure_receipts VALUES(o,now()-interval '14 days','v1','fixture');
  IF public.cancel_refund_eligibility(u)->>'order_id' IS DISTINCT FROM o::text THEN RAISE EXCEPTION 'prior refund or late disclosure'; END IF;
  UPDATE private.order_disclosure_receipts SET received_at=now()-interval '15 days' WHERE order_id=o;
  IF public.cancel_refund_eligibility(u)->>'reason' IS DISTINCT FROM 'refund_requires_review' THEN RAISE EXCEPTION 'late'; END IF;
  UPDATE private.order_disclosure_receipts SET received_at=now() WHERE order_id=o;
  UPDATE public.payment_orders SET kind='renewal' WHERE id=o;
  IF (public.cancel_refund_eligibility(u)->>'eligible')::boolean THEN RAISE EXCEPTION 'renewal'; END IF;
  UPDATE public.payment_orders SET kind='initial' WHERE id=o;
  IF has_function_privilege('authenticated','public.claim_order_refund(uuid,uuid,numeric,boolean)','EXECUTE')
    THEN RAISE EXCEPTION 'browser claim'; END IF;
  claim:=public.claim_order_refund(o,u,30,false);
  IF claim IS NULL OR public.claim_order_refund(o,u,30,true) IS NOT NULL OR public.claim_order_refund(o,u,30,false) IS NOT NULL
    THEN RAISE EXCEPTION 'double refund'; END IF;
  UPDATE public.payment_orders SET status='refunded' WHERE id=o;
  PERFORM public.apply_refund_cancellation(u,'{}',o);
  IF EXISTS(SELECT FROM public.subscriptions WHERE user_id=u AND status='active') THEN RAISE EXCEPTION 'still active'; END IF;
END $$;
ROLLBACK;
