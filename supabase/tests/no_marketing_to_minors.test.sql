BEGIN;
DO $$
DECLARE kid uuid := gen_random_uuid(); adult uuid := gen_random_uuid(); parent uuid := gen_random_uuid(); late uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id,email,aud,role)
    SELECT x, x::text||'@mkt.invalid','authenticated','authenticated' FROM unnest(ARRAY[kid,adult,parent,late]) x;
  INSERT INTO private.user_birth_dates(user_id,birth_date) VALUES(kid, (now() - interval '15 years')::date), (adult, '1990-01-01');
  INSERT INTO public.user_roles(user_id, role) VALUES(kid,'bee'),(parent,'parent');
  INSERT INTO public.profiles(user_id, first_name, marketing_consent)
    VALUES(kid,'k',true),(adult,'a',true),(parent,'p',true),(late,'l',true)
    ON CONFLICT (user_id) DO UPDATE SET marketing_consent = true;

  IF (SELECT marketing_consent FROM public.profiles WHERE user_id = kid) THEN RAISE EXCEPTION 'minor kept consent on insert'; END IF;
  UPDATE public.profiles SET marketing_consent = true WHERE user_id = kid;
  IF (SELECT marketing_consent FROM public.profiles WHERE user_id = kid) THEN RAISE EXCEPTION 'minor turned consent on'; END IF;
  IF NOT public.marketing_allowed(adult) OR NOT public.marketing_allowed(parent) THEN RAISE EXCEPTION 'adult blocked'; END IF;
  IF public.marketing_allowed(kid) THEN RAISE EXCEPTION 'kid allowed'; END IF;

  -- A birth date added later clears it.
  INSERT INTO private.user_birth_dates(user_id,birth_date) VALUES(late, (now() - interval '16 years')::date);
  IF (SELECT marketing_consent FROM public.profiles WHERE user_id = late) THEN RAISE EXCEPTION 'late minor kept consent'; END IF;

  IF has_function_privilege('authenticated','public.marketing_allowed(uuid)','EXECUTE') THEN RAISE EXCEPTION 'browser access'; END IF;
END $$;
ROLLBACK;
