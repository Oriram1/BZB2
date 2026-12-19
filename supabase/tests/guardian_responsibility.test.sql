BEGIN;
DO $$
DECLARE
  worker uuid:=gen_random_uuid();
  invitation uuid;
  saved text;
  v integer;
BEGIN
  SELECT terms,version INTO STRICT saved,v FROM private.guardian_policy;
  ASSERT saved LIKE '%להשגיח עליו באופן סביר%';
  ASSERT saved LIKE '%להדריך את הקטין%';
  ASSERT saved LIKE '%מאחריות החברה, מציע המטלה או כל גורם אחר לפי דין%';
  ASSERT saved NOT LIKE '%מלאה ובלעדית%';
  ASSERT NOT has_table_privilege('authenticated','private.guardian_template_before_20261219','SELECT');
  INSERT INTO auth.users(id,email,aud,role,raw_user_meta_data) VALUES
    (worker,'minor@terms.invalid','authenticated','authenticated',jsonb_build_object(
     'birth_date',(current_date-interval '16 years')::date,'app_role','bee',
     'signup_details',jsonb_build_object('gender','unspecified')));
  invitation:=public.issue_guardian_request(worker,'parent@terms.invalid',repeat('e',64),false);
  ASSERT strpos(public.read_guardian_invitation(repeat('e',64))->>'terms',saved)>0;
  UPDATE private.guardian_policy SET terms='Different wording for a future request',version=version+1;
  PERFORM public.submit_guardian_invitation(repeat('e',64),'Test Guardian','parent',true);
  ASSERT EXISTS(SELECT FROM private.guardian_requests WHERE id=invitation AND terms_version=v
    AND strpos(terms,saved)>0 AND status='awaiting_admin');
  ASSERT NOT private.participation_allowed(worker);
END $$;
ROLLBACK;
