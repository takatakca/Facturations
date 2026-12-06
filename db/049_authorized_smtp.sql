-- Keep historical simulated authorizations distinct from an explicit SMTP send.
BEGIN;
ALTER TABLE facturations_delivery_authorizations
  DROP CONSTRAINT facturations_delivery_authorizations_confirmation_check,
  ADD CHECK (confirmation IN ('AUTHORIZE_QUALIFIED_PDF_DELIVERY','SEND_ARCHIVED_PDF_SMTP')),
  ADD COLUMN provider text GENERATED ALWAYS AS
    (CASE confirmation WHEN 'SEND_ARCHIVED_PDF_SMTP' THEN 'SMTP' ELSE 'SIMULATED_EMAIL' END) STORED,
  ADD UNIQUE (business_id,id,provider);

-- PostgreSQL generated the original names; locate each by its exact column list.
DO $$
DECLARE key_name text;
BEGIN
  FOR key_name IN SELECT conname FROM pg_constraint
    WHERE conrelid='facturations_delivery_authorizations'::regclass AND contype='u'
      AND pg_get_constraintdef(oid) IN ('UNIQUE (business_id, issued_invoice_id)',
                                         'UNIQUE (business_id, qualified_document_id)')
  LOOP
    EXECUTE format('ALTER TABLE facturations_delivery_authorizations DROP CONSTRAINT %I',key_name);
  END LOOP;
END;
$$;
ALTER TABLE facturations_delivery_authorizations
  ADD UNIQUE (business_id,issued_invoice_id,provider),
  ADD UNIQUE (business_id,qualified_document_id,provider);

ALTER TABLE facturations_delivery_attempts
  DROP CONSTRAINT facturations_delivery_attempts_provider_check,
  ADD CHECK (provider IN ('SIMULATED_EMAIL','SMTP')),
  ADD FOREIGN KEY (business_id,authorization_id,provider)
    REFERENCES facturations_delivery_authorizations(business_id,id,provider);
COMMIT;
