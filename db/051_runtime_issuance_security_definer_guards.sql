-- Apply ONLY to the dedicated Facturations database, after migrations 001-050.
-- Owner decision 2026-12-06, option C
-- (docs/RUNTIME_ISSUANCE_PRIVILEGE_DECISION_2026-12-06.md): the locking guard
-- functions on the native-issuance path run SECURITY DEFINER so issuance
-- under the least-privilege runtime role no longer fails with 42501 on
-- SELECT ... FOR KEY SHARE. Only the three guards that fire during
-- native-invoice issuance are replaced, 041 first:
--   041 facturations_validate_issued_invoice_provenance
--       (locks attempts, authorizations, invoice_drafts on INSERT into
--       facturations_issued_invoices)
--   042 facturations_validate_issued_invoice_document_integrity
--       (locks facturations_issued_invoices on INSERT into
--       facturations_issued_invoice_documents)
--   043 facturations_validate_qualified_document_integrity
--       (locks bindings, issued documents, issuer profiles and issued
--       invoices on INSERT into facturations_qualified_invoice_documents)
-- Function bodies are unchanged apart from the security context and
-- schema-qualified table names; the existing triggers stay attached.
-- Each function is owned by the role applying this migration (the migrator
-- role, non-superuser in production via ops:prepare-db) and executes with
-- the owner's privileges. The runtime role gains no direct privilege:
-- EXECUTE is revoked from PUBLIC and trigger invocation needs none.
-- This migration performs no network request, sends no email and takes no
-- payment.
BEGIN;

CREATE OR REPLACE FUNCTION public.facturations_validate_issued_invoice_provenance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  source_authorization_id uuid;
  source_draft_id uuid;
  source_provider text;
  source_state text;
  source_provider_invoice_id text;
  source_provider_invoice_number text;
  source_finished_at timestamptz;
  authorization_request_hash text;
  authorization_expected_total bigint;
  authorization_expected_email text;
  authorization_provider text;
  authorization_state text;
  draft_request_hash text;
  draft_snapshot jsonb;
  draft_status text;
  latest_event_to_state text;
  latest_event_reason text;
BEGIN
  SELECT
      t.authorization_id,
      t.draft_id,
      t.provider,
      t.state,
      t.provider_invoice_id,
      t.provider_invoice_number,
      t.finished_at,
      a.request_hash,
      a.expected_total_cents,
      a.expected_customer_email,
      a.provider,
      a.state,
      d.request_hash,
      d.snapshot,
      d.status
    INTO
      source_authorization_id,
      source_draft_id,
      source_provider,
      source_state,
      source_provider_invoice_id,
      source_provider_invoice_number,
      source_finished_at,
      authorization_request_hash,
      authorization_expected_total,
      authorization_expected_email,
      authorization_provider,
      authorization_state,
      draft_request_hash,
      draft_snapshot,
      draft_status
    FROM public.facturations_provider_issuance_attempts t
    JOIN public.facturations_issuance_authorizations a
      ON a.business_id=t.business_id
     AND a.id=t.authorization_id
     AND a.draft_id=t.draft_id
     AND a.provider=t.provider
    JOIN public.invoice_drafts d
      ON d.business_id=t.business_id
     AND d.id=t.draft_id
   WHERE t.business_id=NEW.business_id
     AND t.id=NEW.attempt_id
   FOR KEY SHARE OF t,a,d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'issued invoice provenance source not found'
      USING ERRCODE='23514';
  END IF;

  IF source_state<>'CONFIRMED' OR
     source_finished_at IS NULL OR
     source_provider_invoice_id IS NULL OR
     source_provider_invoice_number IS NULL THEN
    RAISE EXCEPTION 'confirmed provider attempt required for issued invoice'
      USING ERRCODE='23514';
  END IF;

  IF authorization_state<>'AUTHORIZED_PENDING_PROVIDER' OR
     draft_status<>'DRAFT' OR
     source_provider<>authorization_provider OR
     authorization_request_hash<>draft_request_hash THEN
    RAISE EXCEPTION 'issued invoice authorization or draft provenance mismatch'
      USING ERRCODE='23514';
  END IF;

  IF jsonb_typeof(draft_snapshot->'totalCents')<>'number' OR
     jsonb_typeof(draft_snapshot->'customer')<>'object' OR
     jsonb_typeof(draft_snapshot#>'{customer,email}')<>'string' THEN
    RAISE EXCEPTION 'issued invoice draft snapshot shape mismatch'
      USING ERRCODE='23514';
  END IF;

  IF authorization_expected_total<>(draft_snapshot->>'totalCents')::bigint OR
     authorization_expected_email<>lower(draft_snapshot#>>'{customer,email}') THEN
    RAISE EXCEPTION 'issued invoice authorization details mismatch'
      USING ERRCODE='23514';
  END IF;

  SELECT to_state,reason_code
    INTO latest_event_to_state,latest_event_reason
    FROM public.facturations_provider_issuance_events
   WHERE business_id=NEW.business_id
     AND attempt_id=NEW.attempt_id
   ORDER BY id DESC
   LIMIT 1;

  IF NOT FOUND OR
     latest_event_to_state<>'CONFIRMED' OR
     latest_event_reason<>'PROVIDER_CONFIRMED' THEN
    RAISE EXCEPTION 'issued invoice confirmed provider ledger required'
      USING ERRCODE='23514';
  END IF;

  IF NEW.authorization_id<>source_authorization_id OR
     NEW.draft_id<>source_draft_id OR
     NEW.provider<>source_provider OR
     NEW.provider_invoice_id<>source_provider_invoice_id OR
     NEW.official_invoice_number<>source_provider_invoice_number OR
     NEW.request_hash<>draft_request_hash OR
     NEW.issued_snapshot IS DISTINCT FROM draft_snapshot THEN
    RAISE EXCEPTION 'issued invoice materialized fields mismatch'
      USING ERRCODE='23514';
  END IF;

  IF date_trunc('milliseconds',NEW.provider_confirmed_at) <>
       date_trunc('milliseconds',source_finished_at) OR
     NEW.materialized_at<source_finished_at THEN
    RAISE EXCEPTION 'issued invoice confirmation timestamp mismatch'
      USING ERRCODE='23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.facturations_validate_issued_invoice_provenance() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.facturations_validate_issued_invoice_document_integrity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  source_status text;
  source_delivery_state text;
  source_materialized_at timestamptz;
  actual_sha256 text;
  pdf_tail bytea;
BEGIN
  SELECT status,delivery_state,materialized_at
    INTO source_status,source_delivery_state,source_materialized_at
    FROM public.facturations_issued_invoices
   WHERE business_id=NEW.business_id
     AND id=NEW.issued_invoice_id
   FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'issued invoice document source not found'
      USING ERRCODE='23514';
  END IF;

  actual_sha256 := encode(sha256(NEW.pdf_bytes),'hex');
  pdf_tail := substring(
    NEW.pdf_bytes
    FROM greatest(1,octet_length(NEW.pdf_bytes)-31)
  );

  IF source_status<>'ISSUED_CONFIRMED' OR
     source_delivery_state<>'NOT_AUTHORIZED' OR
     NEW.document_kind<>'INVOICE_PDF' OR
     NEW.render_version<>'invoice-pdf-v1-winansi' OR
     NEW.content_type<>'application/pdf' OR
     NEW.byte_length<>octet_length(NEW.pdf_bytes) OR
     NEW.content_sha256<>actual_sha256 OR
     substring(NEW.pdf_bytes FROM 1 FOR 5)<>decode('255044462d','hex') OR
     position(decode('2525454f46','hex') IN pdf_tail)=0 OR
     NEW.delivery_state<>'NOT_AUTHORIZED' OR
     NEW.created_at<source_materialized_at THEN
    RAISE EXCEPTION 'issued invoice document integrity mismatch'
      USING ERRCODE='23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.facturations_validate_issued_invoice_document_integrity() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.facturations_validate_qualified_document_integrity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  binding_bound_at timestamptz;
  source_created_at timestamptz;
  profile_verified_at timestamptz;
  invoice_materialized_at timestamptz;
  profile_tax_registrations jsonb;
  invoice_tax_total bigint;
BEGIN
  SELECT
      b.bound_at,
      d.created_at,
      p.verified_at,
      i.materialized_at,
      p.tax_registrations,
      CASE
        WHEN jsonb_typeof(i.issued_snapshot->'taxTotalCents')='number'
          THEN (i.issued_snapshot->>'taxTotalCents')::bigint
        ELSE -1
      END
    INTO
      binding_bound_at,
      source_created_at,
      profile_verified_at,
      invoice_materialized_at,
      profile_tax_registrations,
      invoice_tax_total
    FROM public.facturations_invoice_issuer_bindings b
    JOIN public.facturations_issued_invoice_documents d
      ON d.business_id=b.business_id
     AND d.issued_invoice_id=b.issued_invoice_id
     AND d.id=NEW.source_document_id
     AND d.content_sha256=NEW.source_document_sha256
    JOIN public.facturations_issuer_profiles p
      ON p.business_id=b.business_id
     AND p.id=b.issuer_profile_id
     AND p.profile_hash=b.issuer_profile_hash
     AND p.profile_version=b.issuer_profile_version
    JOIN public.facturations_issued_invoices i
      ON i.business_id=b.business_id
     AND i.id=b.issued_invoice_id
     AND i.status='ISSUED_CONFIRMED'
     AND i.delivery_state='NOT_AUTHORIZED'
   WHERE b.business_id=NEW.business_id
     AND b.id=NEW.binding_id
     AND b.issued_invoice_id=NEW.issued_invoice_id
     AND b.issuer_profile_id=NEW.issuer_profile_id
     AND b.issuer_profile_hash=NEW.issuer_profile_hash
     AND b.issuer_profile_version=NEW.issuer_profile_version
     AND d.delivery_state='NOT_AUTHORIZED'
     AND p.state='VERIFIED'
   FOR KEY SHARE OF b,d,p,i;

  IF NOT FOUND
     OR NEW.created_at<binding_bound_at
     OR NEW.created_at<source_created_at
     OR NEW.created_at<profile_verified_at
     OR NEW.created_at<invoice_materialized_at
     OR invoice_tax_total<0
     OR (invoice_tax_total>0 AND jsonb_array_length(profile_tax_registrations)<1) THEN
    RAISE EXCEPTION 'qualified invoice document integrity mismatch'
      USING ERRCODE='23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.facturations_validate_qualified_document_integrity() FROM PUBLIC;

COMMIT;
