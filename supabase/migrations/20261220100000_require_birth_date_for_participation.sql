-- A historical adult declaration is retained for audit, but no longer substitutes
-- for a birth date when signing up, activating a role, or participating.
CREATE OR REPLACE FUNCTION private.tasker_age(account uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT private.account_age(account);
$$;

-- Approved guardian consent must not bypass the birth-date requirement.
-- This predicate is also used by the existing chat access policies.
CREATE OR REPLACE FUNCTION private.participation_allowed(account uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.account_age(account) IS NOT NULL AND (
    private.account_age(account) >= 18
    OR EXISTS (SELECT 1 FROM private.guardian_requests WHERE user_id = account AND status = 'approved')
  );
$$;

CREATE OR REPLACE FUNCTION public.switch_my_role(target_role public.app_role)
RETURNS public.app_role LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR target_role NOT IN ('tasker'::public.app_role, 'bee'::public.app_role) THEN
    RAISE EXCEPTION 'role_switch_not_allowed';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 8421));
  IF private.account_age(auth.uid()) IS NULL THEN RAISE EXCEPTION 'birth_date_required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = target_role) THEN
    INSERT INTO public.user_roles(user_id, role) VALUES (auth.uid(), target_role);
  END IF;
  INSERT INTO private.user_active_roles(user_id, active_role) VALUES(auth.uid(), target_role)
  ON CONFLICT (user_id) DO UPDATE SET active_role = EXCLUDED.active_role;
  RETURN target_role;
END;
$$;
