-- OWNER-prepared customer delivery of an internally approved quote, kept as a DRAFT only.
-- Additive and append-only. Nothing is sent: there is deliberately no "sent" column, no
-- e-mail, no portal exposure, no quote state change and no acceptance. A real send needs a
-- separate, explicitly approved feature and the OWNER's "oui" for that exact item.
BEGIN;
CREATE TABLE facturations_quote_delivery_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  quote_id uuid NOT NULL,
  recipient_email_normalized text NOT NULL CHECK (length(recipient_email_normalized) BETWEEN 3 AND 320 AND recipient_email_normalized = lower(recipient_email_normalized)),
  snapshot_hash char(64) NOT NULL CHECK (snapshot_hash ~ '^[a-f0-9]{64}$'),
  prepared_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id),
  UNIQUE (business_id, quote_id),
  FOREIGN KEY (business_id, quote_id) REFERENCES facturations_quotes (business_id, id)
);
CREATE TRIGGER facturations_quote_delivery_drafts_immutable BEFORE UPDATE OR DELETE ON facturations_quote_delivery_drafts
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_quote_mutation();
COMMIT;
