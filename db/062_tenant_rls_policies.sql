-- Exact tenant policies only. RLS remains OFF until separately authorized 063.
BEGIN;
CREATE POLICY facturations_tenant_business_isolation ON public.facturations_bank_imports
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_bank_reconciliations
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_bank_transactions
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_journal_entries
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_journal_lines
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_journal_postings
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_ledger_accounts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_catalog_product_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_catalog_products
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_client_access_links
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_client_portal_publication_revocations
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_client_portal_publications
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_client_portal_users
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_client_sessions
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_customer_contact_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_delivery_attempts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_delivery_authorizations
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_delivery_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_delivery_receipts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_draft_approvals
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_draft_workspace_revisions
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_incident_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_incidents
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_integration_token_uses
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_draft_workspaces
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_email_provider_evidence
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_expense_drafts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_expense_reviews
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_invoice_issuer_bindings
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_issuance_authorizations
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_issued_invoice_documents
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_issued_invoices
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_native_invoice_numbers
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_issuer_profiles
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_login_attempt_limits
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_mfa_recovery_authorizations
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_mfa_recovery_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_payment_evidence
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_provider_issuance_attempts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_provider_issuance_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_quote_conversions
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_quote_delivery_drafts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_quote_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_quotes
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_recurring_draft_jobs
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_recurring_template_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_recurring_templates
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_receipt_files
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_qualified_invoice_documents
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_staff_invitations
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_staff_sessions
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_staff_totp
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_staff_users
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_stripe_pending_reversals
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.facturations_workspace_submissions
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.invoice_audit_events
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.invoice_customers
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));

CREATE POLICY facturations_tenant_business_isolation ON public.invoice_drafts
  FOR ALL TO PUBLIC
  USING (business_id = current_setting('app.business_id', true))
  WITH CHECK (business_id = current_setting('app.business_id', true));
COMMIT;
