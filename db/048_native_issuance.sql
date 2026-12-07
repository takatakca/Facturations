-- Apply ONLY to the dedicated Facturations database, after migrations 001-047.
-- Adds first-party (NATIVE) issuance: a gapless per-business invoice number ledger bound to
-- one issuance attempt. Reuses the existing authorization, attempt, registry and PDF chain.
-- This migration performs no network request, sends no email and takes no payment.
BEGIN;

ALTER TABLE facturations_issuance_authorizations
  DROP CONSTRAINT facturations_issuance_authorizations_provider_check,
  ADD CONSTRAINT facturations_issuance_authorizations_provider_check
    CHECK (provider IN ('WAVE','NATIVE'));
ALTER TABLE facturations_provider_issuance_attempts
  DROP CONSTRAINT facturations_provider_issuance_attempts_provider_check,
  ADD CONSTRAINT facturations_provider_issuance_attempts_provider_check
    CHECK (provider IN ('WAVE','NATIVE'));
ALTER TABLE facturations_issued_invoices
  DROP CONSTRAINT facturations_issued_invoices_provider_check,
  ADD CONSTRAINT facturations_issued_invoices_provider_check
    CHECK (provider IN ('WAVE','NATIVE'));

CREATE TABLE facturations_native_invoice_numbers (
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  sequence_number bigint NOT NULL CHECK (sequence_number BETWEEN 1 AND 999999999),
  invoice_number text NOT NULL CHECK (invoice_number = 'FAC-' || sequence_number::text),
  attempt_id uuid NOT NULL,
  allocated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, sequence_number),
  UNIQUE (business_id, invoice_number),
  UNIQUE (business_id, attempt_id),
  FOREIGN KEY (business_id, attempt_id)
    REFERENCES facturations_provider_issuance_attempts(business_id,id) ON DELETE RESTRICT
);

CREATE FUNCTION facturations_assign_native_invoice_number()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  last_number bigint;
  attempt_provider text;
  attempt_state text;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('facturations-native-invoice-number:' || NEW.business_id, 0));

  SELECT provider,state INTO attempt_provider,attempt_state
    FROM facturations_provider_issuance_attempts
   WHERE business_id=NEW.business_id AND id=NEW.attempt_id;
  IF NOT FOUND OR attempt_provider<>'NATIVE' OR attempt_state<>'IN_PROGRESS' THEN
    RAISE EXCEPTION 'native invoice number requires an in-progress native attempt'
      USING ERRCODE='23514';
  END IF;

  SELECT coalesce(max(sequence_number),0) INTO last_number
    FROM facturations_native_invoice_numbers
   WHERE business_id=NEW.business_id;
  NEW.sequence_number := last_number + 1;
  NEW.invoice_number := 'FAC-' || NEW.sequence_number::text;
  RETURN NEW;
END;
$$;

CREATE TRIGGER facturations_native_invoice_number_assign
  BEFORE INSERT ON facturations_native_invoice_numbers
  FOR EACH ROW EXECUTE FUNCTION facturations_assign_native_invoice_number();

CREATE FUNCTION facturations_reject_native_invoice_number_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'native invoice number ledger is immutable' USING ERRCODE='23514';
END;
$$;

CREATE TRIGGER facturations_native_invoice_numbers_append_only
  BEFORE UPDATE OR DELETE ON facturations_native_invoice_numbers
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_native_invoice_number_mutation();

-- A NATIVE issued invoice must carry exactly the number allocated to its own attempt.
CREATE FUNCTION facturations_validate_native_issued_invoice_number()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider<>'NATIVE' THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM facturations_native_invoice_numbers
   WHERE business_id=NEW.business_id
     AND attempt_id=NEW.attempt_id
     AND invoice_number=NEW.official_invoice_number;
  IF NOT FOUND OR NEW.provider_invoice_id<>'native-' || NEW.attempt_id::text THEN
    RAISE EXCEPTION 'native issued invoice number mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER facturations_native_issued_invoice_number_guard
  BEFORE INSERT ON facturations_issued_invoices
  FOR EACH ROW EXECUTE FUNCTION facturations_validate_native_issued_invoice_number();

COMMIT;
