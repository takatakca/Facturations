-- Persist imported bank statement batches, normalized transactions and explicit OWNER reconciliations.
-- This is separate from receipt/expense migration 053; no receipt tables are changed.
BEGIN;

CREATE TABLE facturations_bank_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  file_fingerprint text NOT NULL CHECK (file_fingerprint ~ '^[a-f0-9]{64}$'),
  source_format text NOT NULL CHECK (source_format = 'CSV'),
  currency text NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  accepted_count integer NOT NULL CHECK (accepted_count BETWEEN 0 AND 5000),
  rejected_count integer NOT NULL CHECK (rejected_count BETWEEN 0 AND 5000),
  imported_by uuid NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, file_fingerprint)
);

CREATE TABLE facturations_bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  bank_import_id uuid NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  transaction_date date NOT NULL,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN -999999999999 AND 999999999999 AND amount_cents <> 0),
  currency text NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, fingerprint),
  FOREIGN KEY (business_id, bank_import_id)
    REFERENCES facturations_bank_imports(business_id, id)
);

CREATE TABLE facturations_bank_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  bank_transaction_id uuid NOT NULL,
  expense_draft_id uuid NOT NULL,
  matched_amount_cents bigint NOT NULL CHECK (matched_amount_cents BETWEEN 1 AND 999999999999),
  reconciled_by uuid NOT NULL,
  reconciled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, bank_transaction_id),
  UNIQUE (business_id, expense_draft_id),
  FOREIGN KEY (business_id, bank_transaction_id)
    REFERENCES facturations_bank_transactions(business_id, id),
  FOREIGN KEY (business_id, expense_draft_id)
    REFERENCES facturations_expense_drafts(business_id, id)
);

CREATE INDEX facturations_bank_transactions_date
  ON facturations_bank_transactions(business_id, transaction_date DESC);

CREATE FUNCTION facturations_bank_history_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Bank import and reconciliation history is immutable' USING ERRCODE='55000';
END;
$$;

CREATE TRIGGER facturations_bank_imports_immutable
  BEFORE UPDATE OR DELETE ON facturations_bank_imports
  FOR EACH ROW EXECUTE FUNCTION facturations_bank_history_immutable();
CREATE TRIGGER facturations_bank_transactions_immutable
  BEFORE UPDATE OR DELETE ON facturations_bank_transactions
  FOR EACH ROW EXECUTE FUNCTION facturations_bank_history_immutable();
CREATE TRIGGER facturations_bank_reconciliations_immutable
  BEFORE UPDATE OR DELETE ON facturations_bank_reconciliations
  FOR EACH ROW EXECUTE FUNCTION facturations_bank_history_immutable();

COMMIT;
