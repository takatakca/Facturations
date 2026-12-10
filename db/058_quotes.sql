-- Persist OWNER-created quotes (devis) as immutable snapshots with an append-only event history.
-- Draft-only foundation: no customer delivery, no acceptance, no conversion to an invoice, no email, no payment.
BEGIN;
CREATE TABLE facturations_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  customer_id uuid NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision = 1),
  expires_on date NOT NULL,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  snapshot_hash char(64) NOT NULL CHECK (snapshot_hash ~ '^[a-f0-9]{64}$'),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  FOREIGN KEY (business_id, customer_id) REFERENCES invoice_customers (business_id, id)
);
CREATE TABLE facturations_quote_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL,
  quote_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('DRAFT','INTERNALLY_APPROVED','ISSUED_AS_QUOTE','ACCEPTED','REFUSED','EXPIRED','CONVERTED')),
  actor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, quote_id, state),
  FOREIGN KEY (business_id, quote_id) REFERENCES facturations_quotes (business_id, id)
);
CREATE FUNCTION facturations_reject_quote_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Quote history is immutable' USING ERRCODE = '55000'; END; $$;
CREATE TRIGGER facturations_quotes_immutable BEFORE UPDATE OR DELETE ON facturations_quotes
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_quote_mutation();
CREATE TRIGGER facturations_quote_events_immutable BEFORE UPDATE OR DELETE ON facturations_quote_events
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_quote_mutation();
CREATE INDEX facturations_quote_events_latest ON facturations_quote_events (business_id, quote_id, created_at DESC, id DESC);
COMMIT;
