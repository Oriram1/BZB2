BEGIN;
DO $$
DECLARE
  u uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); claim uuid;
BEGIN
  INSERT INTO auth.users(id,email,aud,role) VALUES(u,u::text||'@guard.invalid','authenticated','authenticated');
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(u,'quarterly','active',now(),now()+interval '90 days');
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,applied_at,created_at,deal_number)
    VALUES(o,u,'quarterly','initial',90,'paid',now(),now(),now(),900101);
  IF public.claim_order_refund(o,u,90.01,true) IS NOT NULL OR public.claim_order_refund(o,u,90.01,false) IS NOT NULL
    THEN RAISE EXCEPTION 'above paid amount'; END IF;
  BEGIN
    UPDATE public.payment_orders SET refunded_amount=90.01 WHERE id=o;
    RAISE EXCEPTION 'over-refund accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.billing_refund_attempts(user_id,target_kind,target_id,transaction_id,amount)
      VALUES(u,'prorata',o,900101,91);
    RAISE EXCEPTION 'oversized transfer';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'refund_requires_review' THEN RAISE; END IF; END;
  claim:=public.claim_order_refund(o,u,90,true);
  IF claim IS NULL THEN RAISE EXCEPTION 'missing staff claim'; END IF;
  IF has_function_privilege('authenticated','public.flag_refund_review(uuid)','EXECUTE')
    THEN RAISE EXCEPTION 'browser access'; END IF;
  UPDATE public.billing_refund_attempts SET created_at=now()-interval '11 minutes' WHERE id=claim;
  PERFORM private.alert_stalled_refunds();
  PERFORM private.alert_stalled_refunds();
  IF (SELECT count(*) FROM private.refund_reviews WHERE order_id=o)<>1
     OR public.claim_order_refund(o,u,90,false) IS NOT NULL
     OR public.claim_order_refund(o,u,90,true) IS NOT NULL
    THEN RAISE EXCEPTION 'stalled claim missing alert or retried'; END IF;
  UPDATE private.refund_reviews SET resolved_at=now() WHERE order_id=o;
  PERFORM private.alert_stalled_refunds();
  IF EXISTS(SELECT FROM private.refund_reviews WHERE order_id=o AND resolved_at IS NULL)
    OR public.claim_order_refund(o,u,90,true) IS NOT NULL THEN RAISE EXCEPTION 'closed review unlocked'; END IF;
END $$;
ROLLBACK;
