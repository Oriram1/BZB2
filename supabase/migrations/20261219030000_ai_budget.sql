-- Global UTC budget. No user IDs, prompts or attachments retained.
CREATE TABLE private.ai_daily_usage (
  day date PRIMARY KEY, calls bigint NOT NULL, reserved_micro_usd bigint NOT NULL
);
ALTER TABLE private.ai_daily_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ai_daily_usage FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.reserve_ai_call(_calls bigint, _budget bigint, _cost bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (_calls > 0 AND _cost > 0 AND _budget >= _cost) IS NOT TRUE THEN RETURN false; END IF;
  INSERT INTO private.ai_daily_usage AS u VALUES ((now() AT TIME ZONE 'UTC')::date, 1, _cost)
  ON CONFLICT (day) DO UPDATE SET calls=u.calls+1, reserved_micro_usd=u.reserved_micro_usd+_cost
  WHERE u.calls < _calls AND u.reserved_micro_usd <= _budget-_cost;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.reserve_ai_call(bigint,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_call(bigint,bigint,bigint) TO service_role;
