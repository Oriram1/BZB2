BEGIN;
DELETE FROM private.ai_daily_usage;
DO $$
BEGIN
  ASSERT NOT has_function_privilege('authenticated','public.reserve_ai_call(bigint,bigint,bigint)','execute');
  ASSERT NOT public.reserve_ai_call(2,10,11);
  ASSERT public.reserve_ai_call(2,10,6);
  ASSERT NOT public.reserve_ai_call(2,10,5);
  ASSERT public.reserve_ai_call(2,10,4);
  ASSERT NOT public.reserve_ai_call(2,20,1);
END $$;
ROLLBACK;
