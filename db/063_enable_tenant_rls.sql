-- Explicit tenant-RLS activation. Locked, but deferred by the migrator unless separately authorized.
-- Initial rollout intentionally uses ENABLE only, never FORCE.
BEGIN;
DO $facturations$
DECLARE
  expected text[] := ARRAY[
    'facturations_bank_imports',
    'facturations_bank_reconciliations',
    'facturations_bank_transactions',
    'facturations_journal_entries',
    'facturations_journal_lines',
    'facturations_journal_postings',
    'facturations_ledger_accounts',
    'facturations_catalog_product_events',
    'facturations_catalog_products',
    'facturations_client_access_links',
    'facturations_client_portal_publication_revocations',
    'facturations_client_portal_publications',
    'facturations_client_portal_users',
    'facturations_client_sessions',
    'facturations_customer_contact_events',
    'facturations_delivery_attempts',
    'facturations_delivery_authorizations',
    'facturations_delivery_events',
    'facturations_delivery_receipts',
    'facturations_draft_approvals',
    'facturations_draft_workspace_revisions',
    'facturations_incident_events',
    'facturations_incidents',
    'facturations_integration_token_uses',
    'facturations_draft_workspaces',
    'facturations_email_provider_evidence',
    'facturations_expense_drafts',
    'facturations_expense_reviews',
    'facturations_invoice_issuer_bindings',
    'facturations_issuance_authorizations',
    'facturations_issued_invoice_documents',
    'facturations_issued_invoices',
    'facturations_native_invoice_numbers',
    'facturations_issuer_profiles',
    'facturations_login_attempt_limits',
    'facturations_mfa_recovery_authorizations',
    'facturations_mfa_recovery_events',
    'facturations_payment_evidence',
    'facturations_provider_issuance_attempts',
    'facturations_provider_issuance_events',
    'facturations_quote_conversions',
    'facturations_quote_delivery_drafts',
    'facturations_quote_events',
    'facturations_quotes',
    'facturations_recurring_draft_jobs',
    'facturations_recurring_template_events',
    'facturations_recurring_templates',
    'facturations_receipt_files',
    'facturations_qualified_invoice_documents',
    'facturations_staff_invitations',
    'facturations_staff_sessions',
    'facturations_staff_totp',
    'facturations_staff_users',
    'facturations_stripe_pending_reversals',
    'facturations_workspace_submissions',
    'invoice_audit_events',
    'invoice_customers',
    'invoice_drafts'
  ];
  runtime_name text := NULLIF(current_setting('app.facturations_runtime_role', true), '');
  bad integer;
BEGIN
  IF current_setting('app.facturations_rls_rollout_authorized', true) IS DISTINCT FROM 'ENABLE_FACTURATIONS_TENANT_RLS' THEN
    RAISE EXCEPTION 'tenant RLS rollout authorization required' USING ERRCODE='55000';
  END IF;
  IF current_setting('server_version_num')::integer < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15 or newer required' USING ERRCODE='0A000';
  END IF;
  IF runtime_name IS NULL THEN
    RAISE EXCEPTION 'runtime role context required' USING ERRCODE='55000';
  END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_roles r
   WHERE r.rolname=runtime_name AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole
     AND NOT r.rolreplication AND NOT r.rolbypassrls;
  IF bad<>1 THEN RAISE EXCEPTION 'runtime role is not RLS-safe' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.member WHERE r.rolname=runtime_name;
  IF bad<>0 THEN RAISE EXCEPTION 'runtime role membership is not RLS-safe' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attname='business_id' AND a.attnum>0 AND NOT a.attisdropped
   WHERE n.nspname='public' AND c.relname=ANY(expected) AND c.relkind='r' AND a.attname IS NOT NULL
     AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity;
  IF bad<>cardinality(expected) THEN RAISE EXCEPTION 'tenant table inventory or pre-RLS flags mismatch' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=ANY(expected) AND pg_catalog.pg_get_userbyid(c.relowner)=runtime_name;
  IF bad<>0 THEN RAISE EXCEPTION 'runtime role must not own tenant tables' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=ANY(expected)
     AND p.polname='facturations_tenant_business_isolation' AND p.polcmd='*' AND p.polpermissive AND p.polroles=ARRAY[0]::oid[]
     AND pg_catalog.pg_get_expr(p.polqual,p.polrelid)=pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid)
     AND regexp_replace(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'[[:space:]]+|::text','','g')
       IN ('(business_id=current_setting(''app.business_id'',true))',
           'business_id=current_setting(''app.business_id'',true)');
  IF bad<>cardinality(expected) THEN RAISE EXCEPTION 'tenant policy catalogue mismatch' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=ANY(expected);
  IF bad<>cardinality(expected) THEN RAISE EXCEPTION 'unexpected tenant policy count' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname IN ('facturations_email_provider_evidence_summary','facturations_payment_evidence_summary')
     AND c.relkind='v' AND c.reloptions @> ARRAY['security_invoker=true'];
  IF bad<>2 THEN RAISE EXCEPTION 'runtime summary views are not invoker-safe' USING ERRCODE='55000'; END IF;
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public'
     AND p.proname IN ('facturations_validate_issued_invoice_provenance','facturations_validate_issued_invoice_document_integrity','facturations_validate_qualified_document_integrity')
     AND p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog, public'] AND pg_catalog.pg_get_userbyid(p.proowner)<>runtime_name
     AND position('IF NULLIF(current_setting(''app.business_id'', true), '''') IS DISTINCT FROM NEW.business_id THEN' in p.prosrc)>0
     AND position('SELECT' in p.prosrc)>position('IF NULLIF(current_setting(''app.business_id'', true), '''') IS DISTINCT FROM NEW.business_id THEN' in p.prosrc)
     AND position('tenant context required' in p.prosrc)>0 AND position('42501' in p.prosrc)>0
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
                      WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE');
  IF bad<>3 THEN RAISE EXCEPTION 'SECURITY DEFINER guard catalogue mismatch' USING ERRCODE='55000'; END IF;
END
$facturations$;
ALTER TABLE public.facturations_bank_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_journal_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_catalog_product_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_catalog_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_access_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_portal_publication_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_portal_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_portal_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_customer_contact_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_draft_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_draft_workspace_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_incident_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_integration_token_uses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_draft_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_email_provider_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_expense_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_expense_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_invoice_issuer_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issuance_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issued_invoice_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issued_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_native_invoice_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issuer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_login_attempt_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_mfa_recovery_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_mfa_recovery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_payment_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_provider_issuance_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_provider_issuance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quote_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quote_delivery_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quote_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_recurring_draft_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_recurring_template_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_recurring_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_receipt_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_qualified_invoice_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_totp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_stripe_pending_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_workspace_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_drafts ENABLE ROW LEVEL SECURITY;
DO $facturations$
DECLARE expected text[] := ARRAY[
    'facturations_bank_imports',
    'facturations_bank_reconciliations',
    'facturations_bank_transactions',
    'facturations_journal_entries',
    'facturations_journal_lines',
    'facturations_journal_postings',
    'facturations_ledger_accounts',
    'facturations_catalog_product_events',
    'facturations_catalog_products',
    'facturations_client_access_links',
    'facturations_client_portal_publication_revocations',
    'facturations_client_portal_publications',
    'facturations_client_portal_users',
    'facturations_client_sessions',
    'facturations_customer_contact_events',
    'facturations_delivery_attempts',
    'facturations_delivery_authorizations',
    'facturations_delivery_events',
    'facturations_delivery_receipts',
    'facturations_draft_approvals',
    'facturations_draft_workspace_revisions',
    'facturations_incident_events',
    'facturations_incidents',
    'facturations_integration_token_uses',
    'facturations_draft_workspaces',
    'facturations_email_provider_evidence',
    'facturations_expense_drafts',
    'facturations_expense_reviews',
    'facturations_invoice_issuer_bindings',
    'facturations_issuance_authorizations',
    'facturations_issued_invoice_documents',
    'facturations_issued_invoices',
    'facturations_native_invoice_numbers',
    'facturations_issuer_profiles',
    'facturations_login_attempt_limits',
    'facturations_mfa_recovery_authorizations',
    'facturations_mfa_recovery_events',
    'facturations_payment_evidence',
    'facturations_provider_issuance_attempts',
    'facturations_provider_issuance_events',
    'facturations_quote_conversions',
    'facturations_quote_delivery_drafts',
    'facturations_quote_events',
    'facturations_quotes',
    'facturations_recurring_draft_jobs',
    'facturations_recurring_template_events',
    'facturations_recurring_templates',
    'facturations_receipt_files',
    'facturations_qualified_invoice_documents',
    'facturations_staff_invitations',
    'facturations_staff_sessions',
    'facturations_staff_totp',
    'facturations_staff_users',
    'facturations_stripe_pending_reversals',
    'facturations_workspace_submissions',
    'invoice_audit_events',
    'invoice_customers',
    'invoice_drafts'
  ]; enabled integer;
BEGIN
  SELECT count(*) INTO enabled FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=ANY(expected) AND c.relkind='r' AND c.relrowsecurity AND NOT c.relforcerowsecurity;
  IF enabled<>cardinality(expected) THEN RAISE EXCEPTION 'tenant RLS activation incomplete' USING ERRCODE='55000'; END IF;
END
$facturations$;
COMMIT;
