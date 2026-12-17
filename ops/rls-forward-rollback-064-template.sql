-- FORWARD-ONLY ROLLBACK TEMPLATE — NOT in the migration lock and never auto-applied.
-- After separate rollback authorization, copy to the next migration number and lock/review it.
BEGIN;
DO $facturations$
BEGIN
  IF current_setting('app.facturations_rls_rollback_authorized', true) IS DISTINCT FROM 'DISABLE_FACTURATIONS_TENANT_RLS_FORWARD_ONLY' THEN
    RAISE EXCEPTION 'tenant RLS rollback authorization required' USING ERRCODE='55000';
  END IF;
END
$facturations$;
ALTER TABLE public.facturations_bank_imports DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_bank_reconciliations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_bank_transactions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_journal_entries DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_journal_lines DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_journal_postings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_ledger_accounts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_catalog_product_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_catalog_products DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_access_links DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_portal_publication_revocations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_portal_publications DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_portal_users DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_client_sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_customer_contact_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_attempts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_authorizations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_delivery_receipts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_draft_approvals DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_draft_workspace_revisions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_incident_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_incidents DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_integration_token_uses DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_draft_workspaces DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_email_provider_evidence DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_expense_drafts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_expense_reviews DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_invoice_issuer_bindings DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issuance_authorizations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issued_invoice_documents DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issued_invoices DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_native_invoice_numbers DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_issuer_profiles DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_login_attempt_limits DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_mfa_recovery_authorizations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_mfa_recovery_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_payment_evidence DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_provider_issuance_attempts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_provider_issuance_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quote_conversions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quote_delivery_drafts DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quote_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_quotes DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_recurring_draft_jobs DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_recurring_template_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_recurring_templates DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_receipt_files DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_qualified_invoice_documents DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_invitations DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_totp DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_staff_users DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_stripe_pending_reversals DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.facturations_workspace_submissions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_audit_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_customers DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_drafts DISABLE ROW LEVEL SECURITY;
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
  ]; disabled integer;
BEGIN
  SELECT count(*) INTO disabled FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname=ANY(expected) AND c.relkind='r' AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity;
  IF disabled<>cardinality(expected) THEN RAISE EXCEPTION 'tenant RLS rollback incomplete' USING ERRCODE='55000'; END IF;
END
$facturations$;
COMMIT;
