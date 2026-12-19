-- No approval record is created here. A future reviewed rollout must supply
-- the actual terms and customer-facing documents before enabling sales.
CREATE TABLE private.insurance_clearance (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  insurer text NOT NULL CHECK (btrim(insurer)<>''),
  policy_reference text NOT NULL CHECK (btrim(policy_reference)<>''),
  coverage text NOT NULL CHECK (btrim(coverage)<>''),
  exclusions text NOT NULL CHECK (btrim(exclusions)<>''),
  document_url text NOT NULL CHECK (document_url ~ '^https://[^[:space:]]+$'),
  claim_instructions text NOT NULL CHECK (btrim(claim_instructions)<>''),
  approved_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at>approved_at)
);
ALTER TABLE private.insurance_clearance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.insurance_clearance FROM PUBLIC,anon,authenticated,service_role;

UPDATE public.billing_settings SET value='off',updated_at=now()
 WHERE key='insurance_enabled' AND value IS DISTINCT FROM 'off';

CREATE OR REPLACE FUNCTION public.task_insurance_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT FROM public.billing_settings WHERE key='insurance_enabled' AND value='on')
    AND EXISTS(SELECT FROM private.insurance_clearance WHERE approved_at<=now() AND expires_at>now());
$$;

-- Protect older admin clients as well as direct configuration writes.
CREATE FUNCTION private.guard_insurance_activation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.key='insurance_enabled' AND NEW.value='on'
    AND NOT EXISTS(SELECT FROM private.insurance_clearance WHERE approved_at<=now() AND expires_at>now())
    THEN RAISE EXCEPTION 'insurance_documents_required';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_insurance_activation() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER insurance_documents_required BEFORE INSERT OR UPDATE ON public.billing_settings
 FOR EACH ROW EXECUTE FUNCTION private.guard_insurance_activation();
