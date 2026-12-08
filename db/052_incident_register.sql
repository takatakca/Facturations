-- Confidentiality incident register (Quebec Law 25, spec docs/DROITS_CONSENTEMENT_SPEC_ET_PUBLICATION_2026-12-07.md).
-- Apply ONLY through the locked dedicated Facturations migrator after 001-051.
-- Tenant-scoped, append-only, never deleted (the register must be kept).
-- It stores NO personal information about affected people: only categories of
-- information and counts. Access is OWNER-only in the application layer.
-- No network call, no email, no notice to any authority or person: recording
-- an incident never sends anything.
BEGIN;

CREATE TABLE facturations_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  circumstances text NOT NULL CHECK (length(circumstances) BETWEEN 1 AND 4000),
  information_categories text[] NOT NULL
    CHECK (cardinality(information_categories) BETWEEN 1 AND 12
      AND array_position(information_categories, NULL) IS NULL
      AND information_categories <@ ARRAY['IDENTITY','CONTACT','BILLING','PAYMENT_REFERENCE','CREDENTIALS','RECEIPTS','OTHER']::text[]),
  affected_count integer CHECK (affected_count IS NULL OR affected_count BETWEEN 0 AND 100000000),
  occurred_from timestamptz,
  occurred_to timestamptz,
  detected_at timestamptz NOT NULL,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT facturations_incident_period_order CHECK (
    occurred_from IS NULL OR occurred_to IS NULL OR occurred_from <= occurred_to),
  UNIQUE (business_id, id)
);
CREATE INDEX facturations_incidents_tenant_time
  ON facturations_incidents(business_id, detected_at DESC, id);

CREATE TABLE facturations_incident_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  incident_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN (
    'RISK_ASSESSED','AUTHORITY_NOTIFIED','INDIVIDUALS_NOTIFIED','MEASURE_TAKEN','CLOSED')),
  serious_injury_risk boolean,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  happened_at timestamptz NOT NULL,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT facturations_incident_risk_only_on_assessment CHECK (
    (kind = 'RISK_ASSESSED' AND serious_injury_risk IS NOT NULL)
    OR (kind <> 'RISK_ASSESSED' AND serious_injury_risk IS NULL)),
  FOREIGN KEY (business_id, incident_id) REFERENCES facturations_incidents(business_id, id)
);
CREATE INDEX facturations_incident_events_incident
  ON facturations_incident_events(business_id, incident_id, id);

CREATE FUNCTION facturations_incident_history_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Incident register is append-only' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER facturations_incidents_immutable
  BEFORE UPDATE OR DELETE ON facturations_incidents
  FOR EACH ROW EXECUTE FUNCTION facturations_incident_history_immutable();
CREATE TRIGGER facturations_incident_events_immutable
  BEFORE UPDATE OR DELETE ON facturations_incident_events
  FOR EACH ROW EXECUTE FUNCTION facturations_incident_history_immutable();

COMMIT;
