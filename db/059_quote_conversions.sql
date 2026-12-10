-- Record OWNER conversions of an internally approved quote into a DRAFT invoice (invoice_drafts).
-- Additive and append-only: no quote state is changed, nothing is delivered to a customer, issued, emailed or charged.
BEGIN;
CREATE TABLE facturations_quote_conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  quote_id uuid NOT NULL,
  invoice_draft_id uuid NOT NULL,
  idempotency_key char(64) NOT NULL CHECK (idempotency_key ~ '^[a-f0-9]{64}$'),
  converted_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, quote_id),
  UNIQUE (business_id, idempotency_key),
  FOREIGN KEY (business_id, quote_id) REFERENCES facturations_quotes (business_id, id),
  FOREIGN KEY (business_id, invoice_draft_id) REFERENCES invoice_drafts (business_id, id)
);
CREATE TRIGGER facturations_quote_conversions_immutable BEFORE UPDATE OR DELETE ON facturations_quote_conversions
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_quote_mutation();
COMMIT;
