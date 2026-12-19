-- The public policy and registration both read get_role_age_limits().
UPDATE private.role_age_limits SET min_age = 14, max_age = 21 WHERE role = 'bee';
UPDATE private.role_age_limits SET min_age = 18, max_age = NULL WHERE role = 'tasker';

-- Recheck at submission. A role may predate a policy change or a birthday.
-- Do not interrupt an existing assignment or a payment already in progress.
CREATE FUNCTION private.check_submission_age()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'task_applications' THEN
    IF NOT private.role_age_allowed('bee', private.account_age(NEW.applicant_id)) THEN
      RAISE EXCEPTION 'role_age_restricted';
    END IF;
  ELSE
    IF NEW.publish_state = 'draft' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND (OLD.publish_state NOT IN ('draft','rejected')
      OR OLD.publish_state = NEW.publish_state) THEN RETURN NEW; END IF;
    IF NOT private.role_age_allowed('tasker', private.tasker_age(NEW.creator_id)) THEN
      RAISE EXCEPTION 'role_age_restricted';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.check_submission_age() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_age_application BEFORE INSERT ON public.task_applications
  FOR EACH ROW EXECUTE FUNCTION private.check_submission_age();
CREATE TRIGGER check_age_publication BEFORE INSERT OR UPDATE OF publish_state ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION private.check_submission_age();
