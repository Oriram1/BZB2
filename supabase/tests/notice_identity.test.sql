BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); n uuid; d date:=(now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
 INSERT INTO auth.users(id,email,aud,role) VALUES(a,a::text||'@notice.invalid','authenticated','authenticated');
 INSERT INTO public.user_roles(user_id,role) VALUES(a,'admin');
 ASSERT NOT has_function_privilege('authenticated','private.seal_notice_id(text)','execute');
 ASSERT NOT has_function_privilege('anon','public.admin_notice_retention(uuid,text,date)','execute');
 ASSERT NOT has_function_privilege('authenticated','private.purge_notice_ids()','execute');
 n:=(public.submit_cancellation_notice(NULL,'בדיקה','000000018','identity@test.invalid',NULL,'זיהוי 000000018','identity',true)->>'id')::uuid;
 ASSERT EXISTS(SELECT FROM private.cancellation_notices WHERE id=n AND details NOT LIKE '%000000018%'
    AND id_tail='018' AND extensions.pgp_sym_decrypt(id_cipher,(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='cancellation_identity_v1'))='000000018');
 BEGIN
  PERFORM public.admin_notice_retention(n,'hold');
  RAISE EXCEPTION 'unprivileged';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'not_authorized' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',json_build_object('sub',a,'role','authenticated')::text,true);
 BEGIN
  PERFORM public.admin_notice_retention(n,'schedule',d);
  RAISE EXCEPTION 'open';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'invalid_retention' THEN RAISE; END IF; END;
 PERFORM public.admin_close_cancellation_notice(n,'הטיפול הסתיים');
 PERFORM public.admin_notice_retention(n,'schedule',d);
 PERFORM private.purge_notice_ids();
 ASSERT EXISTS(SELECT FROM private.cancellation_notices WHERE id=n AND id_cipher IS NOT NULL AND id_delete_after=d+1);
 PERFORM public.admin_notice_retention(n,'hold');
 PERFORM private.purge_notice_ids();
 ASSERT EXISTS(SELECT FROM private.cancellation_notices WHERE id=n AND id_legal_hold AND id_cipher IS NOT NULL AND id_delete_after IS NULL);
 PERFORM public.admin_notice_retention(n,'release');
 PERFORM public.admin_notice_retention(n,'schedule',d);
 UPDATE private.cancellation_notices SET id_delete_after=d WHERE id=n;
 PERFORM private.purge_notice_ids();
 ASSERT EXISTS(SELECT FROM private.cancellation_notices WHERE id=n AND id_cipher IS NULL AND id_removed_at IS NOT NULL);
 ASSERT EXISTS(SELECT FROM public.admin_cancellation_notices(true) WHERE id=n AND id_number_tail='018' AND resolution='הטיפול הסתיים' AND extended_review);
END $$;
ROLLBACK;
