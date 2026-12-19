BEGIN;
DO $$
DECLARE u uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); start timestamptz:=now()-interval '30 days 1 hour';
  q jsonb; c jsonb; n int;
BEGIN
  INSERT INTO auth.users(id,email,aud,role) VALUES(u,u::text||'@prorata.invalid','authenticated','authenticated');
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(u,'quarterly','active',start,start+interval '90 days');
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,applied_at,created_at,deal_number)
    VALUES(o,u,'quarterly','initial',90,'paid',start,start,start,77001);

  q:=public.prorata_quote(u);
  -- 90-day period, 30 days and an hour used: 59 whole days unused.
  IF (q->>'period_days')::int <> 90 OR (q->>'unused_days')::int <> 59 OR (q->>'refund_amount')::numeric <> 59.00
    THEN RAISE EXCEPTION 'quote %', q; END IF;
  IF has_function_privilege('authenticated','public.claim_prorata_cancellation(uuid,numeric)','EXECUTE')
    THEN RAISE EXCEPTION 'browser claim'; END IF;
  BEGIN
    PERFORM public.claim_prorata_cancellation(u, 60);
    RAISE EXCEPTION 'stale quote accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'quote_changed' THEN RAISE; END IF; END;

  c:=public.claim_prorata_cancellation(u, 59);
  IF EXISTS(SELECT FROM public.subscriptions WHERE user_id=u AND status<>'canceled') THEN RAISE EXCEPTION 'not ended'; END IF;
  IF NOT EXISTS(SELECT FROM public.billing_refund_attempts WHERE id=(c->>'attempt_id')::uuid AND target_kind='prorata' AND amount=59)
    THEN RAISE EXCEPTION 'no claim'; END IF;
  -- Second click, staff full refund: both refused.
  BEGIN
    PERFORM public.claim_prorata_cancellation(u, 59);
    RAISE EXCEPTION 'double prorata';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'no_active_subscription' THEN RAISE; END IF; END;
  IF public.claim_order_refund(o,u,90,true) IS NOT NULL THEN RAISE EXCEPTION 'full after prorata'; END IF;

  PERFORM public.finish_prorata_refund((c->>'choice_id')::uuid,(c->>'attempt_id')::uuid,true,0);
  IF NOT EXISTS(SELECT FROM public.payment_orders WHERE id=o AND refunded_amount=59 AND status='paid') THEN RAISE EXCEPTION 'order'; END IF;
  IF NOT EXISTS(SELECT FROM private.subscription_end_choices WHERE id=(c->>'choice_id')::uuid AND refund_status='succeeded')
    THEN RAISE EXCEPTION 'choice'; END IF;

  -- Failure path goes to staff review.
  UPDATE public.subscriptions SET status='active', current_period_start=start, current_period_end=start+interval '90 days' WHERE user_id=u;
  DELETE FROM public.billing_refund_attempts WHERE target_id=o;
  UPDATE public.payment_orders SET refunded_amount=NULL WHERE id=o;
  c:=public.claim_prorata_cancellation(u, 59);
  PERFORM public.finish_prorata_refund((c->>'choice_id')::uuid,(c->>'attempt_id')::uuid,false,500);
  IF NOT EXISTS(SELECT FROM private.refund_reviews WHERE order_id=o AND resolved_at IS NULL) THEN RAISE EXCEPTION 'no review'; END IF;
  IF EXISTS(SELECT FROM public.payment_orders WHERE id=o AND refunded_amount IS NOT NULL) THEN RAISE EXCEPTION 'marked refunded'; END IF;

  -- Trial: ends with nothing to refund. Period-end choice is recorded.
  UPDATE public.subscriptions SET status='active', is_trial=true, current_period_end=now()+interval '10 days' WHERE user_id=u;
  q:=public.prorata_quote(u);
  IF (q->>'refund_amount')::numeric <> 0 OR NOT (q->>'trial')::boolean THEN RAISE EXCEPTION 'trial'; END IF;
  c:=public.claim_prorata_cancellation(u, 0);
  IF c->>'attempt_id' IS NOT NULL THEN RAISE EXCEPTION 'trial claim'; END IF;
  PERFORM public.record_period_end_choice(u);
  SELECT count(*) INTO n FROM private.subscription_end_choices WHERE user_id=u;
  IF n <> 4 THEN RAISE EXCEPTION 'choices %', n; END IF;
END $$;
ROLLBACK;
