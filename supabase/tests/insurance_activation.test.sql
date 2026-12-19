BEGIN;
DO $$
DECLARE staff uuid:=gen_random_uuid();
BEGIN
 ASSERT NOT public.task_insurance_enabled();
 ASSERT NOT has_table_privilege('authenticated','private.insurance_clearance','INSERT');
 INSERT INTO auth.users(id,email,aud,role) VALUES(staff,'policy@fixture.invalid','authenticated','authenticated');
 INSERT INTO public.user_roles(user_id,role) VALUES(staff,'admin');
 PERFORM set_config('request.jwt.claims',json_build_object('sub',staff,'role','authenticated')::text,true);
 BEGIN
   PERFORM public.admin_set_insurance_enabled(true);
   RAISE EXCEPTION 'activation allowed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'insurance_documents_required' THEN RAISE; END IF; END;
 ASSERT NOT (public.get_task_fees()->>'insurance_enabled')::boolean;
 ASSERT coalesce((public.my_publish_quote(true)->>'insurance_fee')::numeric,0)=0;
 INSERT INTO private.insurance_clearance VALUES(true,'fixture','test','test','test','https://example.invalid/policy','test',now(),now()+interval '1 day');
 ASSERT NOT public.task_insurance_enabled();
 PERFORM public.admin_set_insurance_enabled(true);
 ASSERT public.task_insurance_enabled();
 UPDATE private.insurance_clearance SET approved_at=now()-interval '2 days', expires_at=now()-interval '1 day';
 ASSERT NOT public.task_insurance_enabled();
END $$;
ROLLBACK;
