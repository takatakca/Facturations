-- PROPOSED (not locked, not applied): receipts and expense drafts, issue #187.
-- Lives in db-proposed/ on purpose: db/ is covered by the migration integrity
-- lock, which requires continuous numbering, and 052 is reserved for the
-- incident register. Moving this file to db/ with a lock entry requires the
-- owner's numbering decision and an independent review.
-- Apply ONLY to the dedicated Facturations database. No network call, no
-- email, no payment, no ledger entry. Receipt bytes never live in PostgreSQL:
-- only an opaque key to private encrypted object storage.
BEGIN;

CREATE TABLE facturations_receipt_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 8 AND 15728640),
  object_key text NOT NULL CHECK (object_key ~ '^[a-f0-9]{64}$'),
  encryption_key_id text NOT NULL CHECK (encryption_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  received_by uuid NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, fingerprint)
);

CREATE TABLE facturations_expense_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  receipt_file_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  source text NOT NULL CHECK (source IN ('MANUAL_ENTRY','OCR_SUGGESTION')),
  vendor text NOT NULL CHECK (length(vendor) BETWEEN 1 AND 160),
  expense_date date NOT NULL,
  currency text NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents BETWEEN 0 AND 999999999999),
  tps_cents bigint NOT NULL DEFAULT 0 CHECK (tps_cents BETWEEN 0 AND 999999999999),
  tvq_cents bigint NOT NULL DEFAULT 0 CHECK (tvq_cents BETWEEN 0 AND 999999999999),
  total_cents bigint NOT NULL CHECK (total_cents BETWEEN 0 AND 999999999999),
  warnings text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(warnings) <= 20),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT facturations_expense_total_sum CHECK (subtotal_cents + tps_cents + tvq_cents = total_cents),
  UNIQUE (business_id, id),
  UNIQUE (business_id, receipt_file_id, revision),
  FOREIGN KEY (business_id, receipt_file_id)
    REFERENCES facturations_receipt_files(business_id, id)
);

CREATE TABLE facturations_expense_reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  expense_draft_id uuid NOT NULL,
  reviewed_by uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('APPROVED_FOR_ENTRY_REVIEW','REJECTED')),
  confirmed_fields text[] NOT NULL CHECK (cardinality(confirmed_fields) <= 12),
  acknowledged_warnings text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(acknowledged_warnings) <= 20),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, expense_draft_id),
  FOREIGN KEY (business_id, expense_draft_id)
    REFERENCES facturations_expense_drafts(business_id, id)
);

CREATE INDEX facturations_expense_drafts_vendor_date
  ON facturations_expense_drafts(business_id, lower(vendor), expense_date);

CREATE FUNCTION facturations_expense_history_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Receipt and expense history is immutable' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER facturations_receipt_files_immutable
  BEFORE UPDATE OR DELETE ON facturations_receipt_files
  FOR EACH ROW EXECUTE FUNCTION facturations_expense_history_immutable();
CREATE TRIGGER facturations_expense_drafts_immutable
  BEFORE UPDATE OR DELETE ON facturations_expense_drafts
  FOR EACH ROW EXECUTE FUNCTION facturations_expense_history_immutable();
CREATE TRIGGER facturations_expense_reviews_immutable
  BEFORE UPDATE OR DELETE ON facturations_expense_reviews
  FOR EACH ROW EXECUTE FUNCTION facturations_expense_history_immutable();

COMMIT;
