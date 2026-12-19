BEGIN;
DO $$
DECLARE
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid();
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; n int; k text;
BEGIN
  INSERT INTO auth.users(id,email,aud,role)
    SELECT x, x::text||'@notice.invalid','authenticated','authenticated' FROM unnest(ARRAY[u1,u2,u3,u4]) x;
  UPDATE public.billing_settings SET value = (now() - interval '2 years')::text WHERE key = 'renewal_notice_enforced_from';
  UPDATE public.billing_settings SET value = 'on' WHERE key = 'charges_enabled';

  IF has_function_privilege('authenticated','public.record_renewal_consent(uuid,text,text,text,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.billing_end_unnotified()','EXECUTE')
    THEN RAISE EXCEPTION 'browser access'; END IF;

  -- Annual, 40 days left: the early notice goes out, once.
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(u1,'annual','active',now()-interval '325 days',now()+interval '40 days') RETURNING id INTO s1;
  SELECT count(*), max(kind) INTO n, k FROM public.billing_claim_reminders() WHERE subscription_id = s1;
  IF n <> 1 OR k <> 'early' THEN RAISE EXCEPTION 'early % %', n, k; END IF;
  IF EXISTS(SELECT FROM public.billing_claim_reminders() WHERE subscription_id = s1) THEN RAISE EXCEPTION 'early twice'; END IF;

  -- Annual whose early window was missed: only the final notice goes out, and
  -- at the period end it ends without a charge.
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(u2,'annual','active',now()-interval '360 days',now()+interval '5 days') RETURNING id INTO s2;
  SELECT count(*), max(kind) INTO n, k FROM public.billing_claim_reminders() WHERE subscription_id = s2;
  IF n <> 1 OR k <> 'final' THEN RAISE EXCEPTION 'final % %', n, k; END IF;
  UPDATE public.subscriptions SET current_period_end = now() - interval '1 minute' WHERE id = s2;
  UPDATE private.renewal_notices SET period_end = now() - interval '1 minute', sent_at = now() - interval '5 days' WHERE subscription_id = s2;
  IF EXISTS(SELECT FROM public.billing_claim_due_renewals(500) WHERE id = s2) THEN RAISE EXCEPTION 'charged without early notice'; END IF;
  IF NOT EXISTS(SELECT FROM public.billing_end_unnotified() WHERE id = s2) THEN RAISE EXCEPTION 'not ended'; END IF;
  IF (SELECT status FROM public.subscriptions WHERE id = s2) <> 'expired' THEN RAISE EXCEPTION 'status'; END IF;

  -- Quarterly with a final notice sent in time renews.
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end)
    VALUES(u3,'quarterly','active',now()-interval '3 months',now()-interval '1 minute') RETURNING id INTO s3;
  INSERT INTO private.renewal_notices(subscription_id,period_end,kind,sent_at)
    SELECT s3, current_period_end, 'final', now()-interval '3 days' FROM public.subscriptions WHERE id = s3;
  IF NOT EXISTS(SELECT FROM public.billing_claim_due_renewals(500) WHERE id = s3) THEN RAISE EXCEPTION 'blocked in-time renewal'; END IF;

  -- A free month of the annual plan needs only the final notice.
  INSERT INTO public.subscriptions(user_id,plan_id,status,current_period_start,current_period_end,is_trial)
    VALUES(u4,'annual','active',now()-interval '1 month',now()+interval '6 days',true) RETURNING id INTO s4;
  IF NOT EXISTS(SELECT FROM public.billing_claim_reminders() WHERE subscription_id = s4 AND kind = 'final') THEN RAISE EXCEPTION 'trial final'; END IF;
  UPDATE private.renewal_notices SET sent_at = now() - interval '6 days' WHERE subscription_id = s4;
  UPDATE public.subscriptions SET current_period_end = now() - interval '1 minute' WHERE id = s4;
  UPDATE private.renewal_notices SET period_end = now() - interval '1 minute' WHERE subscription_id = s4;
  IF NOT private.renewal_notices_ok((SELECT s FROM public.subscriptions s WHERE id = s4)) THEN RAISE EXCEPTION 'trial blocked'; END IF;

  -- Staff settings.
  BEGIN
    PERFORM public.admin_set_plan_reminders('annual', 45, 7);
    RAISE EXCEPTION 'non-admin changed days';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO public.user_roles(user_id, role) VALUES(u1,'admin');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u1)::text, true);
  BEGIN
    PERFORM public.admin_set_plan_reminders('annual', 20, 7);
    RAISE EXCEPTION 'bad days accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'invalid_days' THEN RAISE; END IF; END;
  PERFORM public.admin_set_plan_reminders('annual', 50, 10);
  IF (SELECT early_reminder_days FROM public.billing_plans WHERE id='annual') <> 50 THEN RAISE EXCEPTION 'not saved'; END IF;
END $$;
ROLLBACK;
