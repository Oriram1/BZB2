BEGIN;
DO $$
DECLARE u uuid := gen_random_uuid(); other uuid := gen_random_uuid(); adm uuid := gen_random_uuid();
  o uuid := gen_random_uuid(); r jsonb; did uuid;
BEGIN
  INSERT INTO auth.users(id,email,aud,role)
    SELECT x, x::text||'@dispute.invalid','authenticated','authenticated' FROM unnest(ARRAY[u,other,adm]) x;
  INSERT INTO public.user_roles(user_id, role) VALUES(adm,'admin');
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,deal_number)
    VALUES(o,u,'quarterly','renewal',30,'paid',now(),99001);

  IF has_function_privilege('authenticated','public.open_charge_dispute(uuid,text,uuid,text)','EXECUTE')
    OR has_function_privilege('authenticated','public.close_charge_dispute(uuid,uuid,text,numeric,text)','EXECUTE')
    THEN RAISE EXCEPTION 'browser access'; END IF;

  -- Business days skip Friday and Saturday: Thursday 1.1.2026 + 1 = Sunday 4.1.
  IF private.add_business_days('2026-01-01 10:00+02', 1) <> '2026-01-04' THEN RAISE EXCEPTION 'business days'; END IF;

  BEGIN
    PERFORM public.open_charge_dispute(other, 'order', o, 'לא שלי בכלל');
    RAISE EXCEPTION 'opened on someone else''s charge';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'not_found' THEN RAISE; END IF; END;

  r := public.open_charge_dispute(u, 'order', o, 'חויבתי פעמיים החודש');
  did := (r->>'id')::uuid;
  IF (r->>'answer_due')::date <= (r->>'inquiry_due')::date OR r->>'reference' NOT LIKE 'D-%' THEN RAISE EXCEPTION 'dates %', r; END IF;
  BEGIN
    PERFORM public.open_charge_dispute(u, 'order', o, 'שוב אותו חיוב');
    RAISE EXCEPTION 'two open';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'dispute_already_open' THEN RAISE; END IF; END;

  BEGIN
    PERFORM public.close_charge_dispute(did, u, 'no_overcharge', NULL, 'אין חיוב כפול אצלנו');
    RAISE EXCEPTION 'non-admin closed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.close_charge_dispute(did, adm, 'overcharge_refunded', 0, 'החזרנו את החיוב הכפול');
    RAISE EXCEPTION 'refund without amount';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'refund_required' THEN RAISE; END IF; END;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',adm,'role','authenticated')::text,true);
  PERFORM public.mark_dispute_overcharge(did);
  ASSERT EXISTS(SELECT FROM public.admin_charge_disputes() WHERE id=did AND refund_due=private.add_business_days(now(),4));
  UPDATE private.charge_disputes SET refund_due=current_date WHERE id=did;
  PERFORM public.mark_dispute_overcharge(did);
  ASSERT public.due_dispute_count()>0;
  BEGIN
    PERFORM public.close_charge_dispute(did,adm,'overcharge_refunded',30,'אין כאן אסמכתה');
    RAISE EXCEPTION 'missing proof accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'proof_required' THEN RAISE; END IF; END;
  PERFORM public.mark_dispute_overcharge(did,true);
  BEGIN
    PERFORM public.claim_order_refund(o,u,30,true);
    RAISE EXCEPTION 'second refund';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'refund_requires_review' THEN RAISE; END IF; END;
  r := public.close_charge_dispute(did, adm, 'overcharge_refunded', 30.5, 'החזרנו את החיוב הכפול כולל ריבית','MANUAL-123');
  IF (r->>'refund_amount')::numeric <> 30.5 THEN RAISE EXCEPTION 'close'; END IF;
  IF NOT EXISTS(SELECT FROM public.admin_audit_log WHERE action='charge_dispute_closed' AND target_identifier = r->>'reference') THEN RAISE EXCEPTION 'audit'; END IF;
  -- Closed, so a new dispute on the same charge may open.
  r:=public.open_charge_dispute(u, 'order', o, 'עוד שאלה על החיוב');
  BEGIN
    PERFORM public.mark_dispute_overcharge((r->>'id')::uuid);
    RAISE EXCEPTION 'reuse old credit';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'already_refunded' THEN RAISE; END IF; END;
  o:=gen_random_uuid();
  INSERT INTO public.payment_orders(id,user_id,plan_id,kind,amount,status,paid_at,deal_number)
    VALUES(o,u,'quarterly','renewal',30,'paid',now(),99002);
  did:=(public.open_charge_dispute(u,'order',o,'בדיקת זיכוי שבוצע')->>'id')::uuid;
  PERFORM public.mark_dispute_overcharge(did);
  PERFORM public.claim_order_refund(o,u,30,true);
  BEGIN
    PERFORM public.mark_dispute_overcharge(did,true);
    RAISE EXCEPTION 'parallel manual';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'manual_unavailable' THEN RAISE; END IF; END;
  UPDATE public.payment_orders SET status='refunded',refunded_at=now(),refunded_amount=30 WHERE id=o;
  UPDATE public.billing_refund_attempts SET status='succeeded',completed_at=now() WHERE target_id=o;
  ASSERT EXISTS(SELECT FROM public.admin_charge_disputes() WHERE id=did AND credit=30);
  BEGIN
    PERFORM public.close_charge_dispute(did,adm,'overcharge_refunded',32,'תוספת ללא אסמכתה');
    RAISE EXCEPTION 'unverified supplement';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'proof_required' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.close_charge_dispute(did,adm,'overcharge_refunded',32,'אסמכתה חוזרת לתוספת','manual-123');
    RAISE EXCEPTION 'duplicate proof';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'proof_used' THEN RAISE; END IF; END;
  PERFORM public.close_charge_dispute(did,adm,'overcharge_refunded',30,'החיוב הוחזר במלואו');
END $$;
ROLLBACK;
