-- Apply ONLY to the dedicated Facturations database, after migrations 001-049.
-- Renames the stored first-party provider value 'NATIVE' to 'FACTURATIONS'
-- (owner decision 2026-12-06). Internal identifiers are unchanged: table
-- facturations_native_invoice_numbers, trigger function names, issueNative,
-- the ISSUE_NATIVE_INVOICE confirmation, the advisory-lock key and the
-- trigger error-message prose. This migration performs no network request,
-- sends no email and takes no payment.
BEGIN;

-- Drop the provider checks first, rename any existing rows (none expected:
-- no production database has applied 048 yet), then re-add the checks with
-- the renamed value. Updating before re-adding keeps the rename valid even
-- if rows already exist.
ALTER TABLE facturations_issuance_authorizations
  DROP CONSTRAINT facturations_issuance_authorizations_provider_check;
ALTER TABLE facturations_provider_issuance_attempts
  DROP CONSTRAINT facturations_provider_issuance_attempts_provider_check;
ALTER TABLE facturations_issued_invoices
  DROP CONSTRAINT facturations_issued_invoices_provider_check;

UPDATE facturations_issuance_authorizations
   SET provider='FACTURATIONS' WHERE provider='NATIVE';
UPDATE facturations_provider_issuance_attempts
   SET provider='FACTURATIONS' WHERE provider='NATIVE';
UPDATE facturations_issued_invoices
   SET provider='FACTURATIONS' WHERE provider='NATIVE';
UPDATE facturations_provider_issuance_attempts
   SET provider_invoice_id='facturations-' || substring(provider_invoice_id FROM 8)
 WHERE provider_invoice_id LIKE 'native-%';
UPDATE facturations_issued_invoices
   SET provider_invoice_id='facturations-' || substring(provider_invoice_id FROM 8)
 WHERE provider_invoice_id LIKE 'native-%';

ALTER TABLE facturations_issuance_authorizations
  ADD CONSTRAINT facturations_issuance_authorizations_provider_check
    CHECK (provider IN ('WAVE','FACTURATIONS'));
ALTER TABLE facturations_provider_issuance_attempts
  ADD CONSTRAINT facturations_provider_issuance_attempts_provider_check
    CHECK (provider IN ('WAVE','FACTURATIONS'));
ALTER TABLE facturations_issued_invoices
  ADD CONSTRAINT facturations_issued_invoices_provider_check
    CHECK (provider IN ('WAVE','FACTURATIONS'));

-- 048 trigger functions, provider comparisons only. The CREATE OR REPLACE
-- keeps the existing triggers attached; bodies are otherwise byte-identical
-- to db/048_native_issuance.sql.
CREATE OR REPLACE FUNCTION facturations_assign_native_invoice_number()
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
  IF NOT FOUND OR attempt_provider<>'FACTURATIONS' OR attempt_state<>'IN_PROGRESS' THEN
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

CREATE OR REPLACE FUNCTION facturations_validate_native_issued_invoice_number()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider<>'FACTURATIONS' THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM facturations_native_invoice_numbers
   WHERE business_id=NEW.business_id
     AND attempt_id=NEW.attempt_id
     AND invoice_number=NEW.official_invoice_number;
  IF NOT FOUND OR NEW.provider_invoice_id<>'facturations-' || NEW.attempt_id::text THEN
    RAISE EXCEPTION 'native issued invoice number mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
