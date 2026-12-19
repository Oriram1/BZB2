-- No marketing to minors.
--
-- A person under 18 never holds marketing consent, whatever the client sends:
-- the database clears it on every write, when a birth date shows the person
-- is a minor, and for a worker whose age is unknown. A guardian's approval to
-- take part in tasks is not consent to marketing. Existing consent of minors
-- is cleared now. marketing_allowed is what any sender of marketing must ask.

-- Whether this account may hold marketing consent: 18 or older by birth date,
-- or no birth date on record and not a worker (workers may be 14-21).
CREATE OR REPLACE FUNCTION private.marketing_age_ok(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN private.account_age(_user) IS NOT NULL THEN private.account_age(_user) >= 18
    ELSE NOT EXISTS (SELECT FROM public.user_roles r WHERE r.user_id = _user AND r.role = 'bee')
  END;
$$;

-- For senders of marketing: consent given, and old enough.
CREATE OR REPLACE FUNCTION public.marketing_allowed(_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce((SELECT p.marketing_consent FROM public.profiles p WHERE p.user_id = _user), false)
     AND private.marketing_age_ok(_user);
$$;
REVOKE ALL ON FUNCTION public.marketing_allowed(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_allowed(uuid) TO service_role;

-- For the settings screen: may this person turn marketing on at all.
CREATE OR REPLACE FUNCTION public.my_marketing_eligible()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND private.marketing_age_ok(auth.uid());
$$;
REVOKE ALL ON FUNCTION public.my_marketing_eligible() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_marketing_eligible() TO authenticated;

CREATE OR REPLACE FUNCTION private.profiles_clear_minor_marketing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.marketing_consent AND NOT private.marketing_age_ok(NEW.user_id) THEN
    NEW.marketing_consent := false;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS profiles_clear_minor_marketing ON public.profiles;
CREATE TRIGGER profiles_clear_minor_marketing
  BEFORE INSERT OR UPDATE OF marketing_consent ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.profiles_clear_minor_marketing();

-- A birth date or a worker role may arrive after the profile row.
CREATE OR REPLACE FUNCTION private.clear_minor_marketing_after()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.marketing_age_ok(NEW.user_id) THEN
    UPDATE public.profiles SET marketing_consent = false
     WHERE user_id = NEW.user_id AND marketing_consent;
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS birth_date_clears_minor_marketing ON private.user_birth_dates;
CREATE TRIGGER birth_date_clears_minor_marketing
  AFTER INSERT OR UPDATE OF birth_date ON private.user_birth_dates
  FOR EACH ROW EXECUTE FUNCTION private.clear_minor_marketing_after();
DROP TRIGGER IF EXISTS worker_role_clears_minor_marketing ON public.user_roles;
CREATE TRIGGER worker_role_clears_minor_marketing
  AFTER INSERT ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION private.clear_minor_marketing_after();

UPDATE public.profiles SET marketing_consent = false
 WHERE marketing_consent AND NOT private.marketing_age_ok(user_id);
