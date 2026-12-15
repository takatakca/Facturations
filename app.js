'use strict';

const { smtpSettings, createSmtpTransport, createSmtpDelivery } = require('./src/smtp-delivery');
const { loadConfig, loadConfigWithDiagnosis } = require('./src/config');
const { createServer } = require('./src/server');
const { attachReadOnlyDashboardCookie } = require('./src/browser-dashboard-session');
const { attachBrowserStaffLogin } = require('./src/browser-staff-login');
const { attachBrowserWorkspaceRoutes } = require('./src/browser-workspace-routes');
const { attachBrowserWorkspaceEditor } = require('./src/browser-workspace-editor');
const { attachBrowserRecentWorkspaces } = require('./src/browser-recent-workspaces');
const { attachBrowserWorkspacePreview } = require('./src/browser-workspace-preview');
const { attachBrowserOwnerReview } = require('./src/browser-owner-review');
const { attachBrowserOwnerPrint } = require('./src/browser-owner-print');
const { attachBrowserIssuanceAuthorization } = require('./src/browser-owner-issuance-authorization');
const { attachBrowserCustomerDirectory } = require('./src/browser-customer-directory');
const { attachBrowserCustomerContact } = require('./src/browser-customer-contact');
const { attachBrowserWorkspaceSubmission } = require('./src/browser-workspace-submission');
const { attachBrowserSubmittedWorkspaceGuard } = require('./src/browser-submitted-workspace-guard');
const { createRecentWorkspaceStore } = require('./src/recent-workspace-store');
const { createDraftStore } = require('./src/draft-store');
const { createDraftApprovalStore } = require('./src/draft-approval-store');
const { createIssuanceAuthorizationStore } = require('./src/issuance-authorization-store');
const { createWorkspaceSubmissionStore } = require('./src/workspace-submission-store');
const { createDraftWorkspaceStore } = require('./src/draft-workspace-store');
const { createDashboardStore } = require('./src/dashboard-store');
const { createStaffAuthStore } = require('./src/staff-auth-store');
const { createStaffTotpStore } = require('./src/staff-totp-store');
const { createIntegrationIssuanceReadStore } = require('./src/integration-issuance-read-store');
const { createLoginAttemptLimit } = require('./src/login-attempt-limit');
const { createCustomerDirectory } = require('./src/customer-directory');
const { createCatalogStore } = require('./src/product-catalog-store');
const { attachBrowserProductCatalog } = require('./src/browser-product-catalog');
const { createIncidentStore } = require('./src/incident-register-store');
const { attachBrowserIncidentRegister } = require('./src/browser-incident-register');
const { createRecurringInvoiceStore } = require('./src/recurring-invoice-store');
const { createRecurringScheduler } = require('./src/recurring-scheduler');
const { attachBrowserRecurringInvoices } = require('./src/browser-recurring-invoices');
const { attachBrowserPayLink } = require('./src/browser-pay-link');
const { createStripeCheckout } = require('./src/stripe-checkout');
const { createIssuedInvoiceRegistry } = require('./src/issued-invoice-registry');
const { createPaymentSummaryStore } = require('./src/payment-summary-store');
const { createQuoteStore } = require('./src/quote-store');
const { createReportsStore } = require('./src/reports-store');
const { attachBrowserReports } = require('./src/browser-reports');
const { attachBrowserOverview } = require('./src/browser-overview');
const { attachBrowserQuotes } = require('./src/browser-quotes');
const { createCustomerContactStore } = require('./src/customer-contact-store');
const { createApprovalLedger } = require('./src/approval-ledger');
const { createClientPortalAuthStore } = require('./src/client-portal-auth-store');
const { createClientPortalReadStore } = require('./src/client-portal-read-store');
const { resolveLanguage } = require('./src/browser-language');
const { attachBrowserClientPortal } = require('./src/browser-client-portal');
const { createReadinessProbe } = require('./src/readiness-probe');
const { installGracefulShutdown } = require('./src/graceful-shutdown');
const { attachOperationalTelemetry } = require('./src/operational-telemetry');
const { attachProductionEdgeGuard } = require('./src/production-edge-guard');
const { attachStripePaymentWebhook } = require('./src/stripe-payment-webhook-route');
const { createPaymentEvidenceStore } = require('./src/payment-evidence-store');
const { createIntegrationReplayGuard } = require('./src/integration-replay-guard');
const { createReceiptVault } = require('./src/receipt-vault');
const { createReceiptFileStore } = require('./src/receipt-file-store');
const { attachBrowserReceiptIntake } = require('./src/browser-receipt-intake');
const { createExpenseReviewStore } = require('./src/expense-review-store');
const { attachBrowserExpenseReview } = require('./src/browser-expense-review');
const { createBankImportStore } = require('./src/bank-import-store');
const { attachBrowserBankImport } = require('./src/browser-bank-import');
const { createGeneralLedgerStore } = require('./src/general-ledger-store');
const { attachBrowserLedger } = require('./src/browser-ledger');

if (require.main === module) {
  const config = loadConfigWithDiagnosis();
  let draftStore = null;
  let dashboardStore = null;
  let staffAuthStore = null;
  let attemptLimit = null;
  let customerDirectory = null;
  let productCatalog = null;
  let incidentStore = null;
  let recurringStore = null;
  let quoteStore = null;
  let reportsStore = null;
  let customerContactStore = null;
  let approvalLedger = null;
  let clientPortalAuthStore = null;
  let clientPortalReadStore = null;
  let draftApprovalStore = null;
  let issuanceAuthorizationStore = null;
  let workspaceSubmissionStore = null;
  let workspaceStore = null;
  let recentStore = null;
  let integrationReplayGuard = null;
  let issuanceReadStore = null;
  let receiptStore = null;
  let receiptVault = null;
  let expenseReviewStore = null;
  let bankImportStore = null;
  let ledgerStore = null;
  let pool = null;
  let readinessProbe = null;
  if (config.databaseUrl && config.businessId) {
    // Database module is required only for the dedicated app; no existing TAKATAK DB is accessed.
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: config.databaseUrl, max: 5, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
    pool.on('error', () => { /* Do not log database connection strings, customer data or credentials. */ });
    readinessProbe = createReadinessProbe({ pool });
    draftStore = createDraftStore({ pool, businessId: config.businessId });
    dashboardStore = createDashboardStore({ pool, businessId: config.businessId });
    const totpStore = config.totpEncryptionKeyHex
      ? createStaffTotpStore({ pool, businessId: config.businessId,
        encryptionKeyHex: config.totpEncryptionKeyHex }) : null;
    staffAuthStore = createStaffAuthStore({ pool, businessId: config.businessId, totpStore });
    if (config.browserOrigin) {
      expenseReviewStore = createExpenseReviewStore({ pool, businessId: config.businessId });
      bankImportStore = createBankImportStore({ pool, businessId: config.businessId });
      ledgerStore = createGeneralLedgerStore({ pool, businessId: config.businessId });
      attemptLimit = createLoginAttemptLimit({ pool, businessId: config.businessId });
      workspaceStore = createDraftWorkspaceStore({ pool, businessId: config.businessId });
      recentStore = createRecentWorkspaceStore({ pool, businessId: config.businessId });
      draftApprovalStore = createDraftApprovalStore({ pool, businessId: config.businessId });
      issuanceAuthorizationStore = createIssuanceAuthorizationStore({ pool, businessId: config.businessId });
      workspaceSubmissionStore = createWorkspaceSubmissionStore({ pool, businessId: config.businessId });
      customerContactStore = createCustomerContactStore({ pool, businessId: config.businessId });
    }
    customerDirectory = createCustomerDirectory({ pool, businessId: config.businessId });
    if (config.browserOrigin) productCatalog = createCatalogStore({ pool, businessId: config.businessId });
    if (config.browserOrigin) incidentStore = createIncidentStore({ pool, businessId: config.businessId });
    if (config.browserOrigin) reportsStore = createReportsStore({ pool, businessId: config.businessId });
    if (config.browserOrigin) quoteStore = createQuoteStore({ pool, businessId: config.businessId, draftStore });
    if (config.browserOrigin) recurringStore = createRecurringInvoiceStore({ pool, businessId: config.businessId, draftStore });
    if (config.browserOrigin && config.receiptVault) {
      receiptStore = createReceiptFileStore({ pool, businessId: config.businessId });
      receiptVault = createReceiptVault(config.receiptVault);
    }
    approvalLedger = createApprovalLedger({ pool, businessId: config.businessId });
    if (config.integrationEnabled) {
      integrationReplayGuard = createIntegrationReplayGuard({ pool, businessId: config.businessId });
      issuanceReadStore = createIntegrationIssuanceReadStore({ pool, businessId: config.businessId });
    }
    clientPortalAuthStore = createClientPortalAuthStore({ pool, businessId: config.businessId });
    clientPortalReadStore = createClientPortalReadStore({ pool, businessId: config.businessId, authStore: clientPortalAuthStore });
  }
  const server = createServer({
    config, draftStore, dashboardStore, staffAuthStore, customerDirectory, approvalLedger,
    integrationReplayGuard,
    issuanceReadStore,
    readinessCheck: readinessProbe ? readinessProbe.check : null,
  });
  if (config.browserOrigin) {
    // Wrap once per service; never pass the shared administrative key to the browser.
    attachBrowserStaffLogin(server, { origin: config.browserOrigin, staffAuthStore, attemptLimit });
    attachBrowserWorkspaceRoutes(server, { origin: config.browserOrigin,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, workspaceStore });
    attachBrowserWorkspaceEditor(server, { origin: config.browserOrigin, staffAuthStore });
    attachBrowserRecentWorkspaces(server, { origin: config.browserOrigin, recentStore });
    attachBrowserWorkspacePreview(server, { origin: config.browserOrigin, workspaceStore, staffAuthStore });
    attachBrowserOwnerReview(server, { origin: config.browserOrigin,
      encryptionKeyHex: config.totpEncryptionKeyHex, businessId: config.businessId,
      staffAuthStore, dashboardStore, draftStore, approvalStore: draftApprovalStore });
    attachBrowserWorkspaceSubmission(server, { origin: config.browserOrigin,
      encryptionKeyHex: config.totpEncryptionKeyHex, businessId: config.businessId,
      staffAuthStore, workspaceStore, submissionStore: workspaceSubmissionStore });
    // Navigating back to a submitted workspace must open its immutable owner review,
    // never a misleading editable page. POST requests retain their original handlers.
    attachBrowserSubmittedWorkspaceGuard(server, { origin: config.browserOrigin,
      pool, businessId: config.businessId });
    attachBrowserOwnerPrint(server, { origin: config.browserOrigin, businessId: config.businessId,
      staffAuthStore, draftStore, approvalStore: draftApprovalStore });
    const smtp = smtpSettings(process.env);
    const smtpDelivery = smtp && createSmtpDelivery({ pool, businessId: config.businessId,
      from: smtp.from, transport: createSmtpTransport(smtp) });
    attachBrowserIssuanceAuthorization(server, { origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, draftStore,
      approvalStore: draftApprovalStore, authorizationStore: issuanceAuthorizationStore, smtpDelivery });
    attachBrowserCustomerDirectory(server, { origin: config.browserOrigin, businessId: config.businessId,
      staffAuthStore, customerDirectory });
    attachBrowserCustomerContact(server, { origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, contactStore: customerContactStore });
    attachBrowserProductCatalog(server, { origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, catalogStore: productCatalog });
    if (reportsStore) attachBrowserReports(server, {
      origin: config.browserOrigin, businessId: config.businessId, staffAuthStore, reportsStore,
    });
    if (reportsStore && recurringStore && dashboardStore) attachBrowserOverview(server, {
      origin: config.browserOrigin, businessId: config.businessId, staffAuthStore, reportsStore, recurringStore, dashboardStore,
    });
    if (quoteStore) attachBrowserQuotes(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, quoteStore, customerDirectory,
    });
    if (recurringStore) attachBrowserRecurringInvoices(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, recurringStore, customerDirectory,
    });
    if (config.stripeSecretKey && pool) {
      // Creating a Checkout link charges nothing; the OWNER copies it. Mocked in tests only.
      const summaryStore = createPaymentSummaryStore({ pool, businessId: config.businessId });
      attachBrowserPayLink(server, {
        origin: config.browserOrigin, businessId: config.businessId,
        encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore,
        registry: createIssuedInvoiceRegistry({ pool, businessId: config.businessId }), summaryStore,
        checkout: createStripeCheckout({ secretKey: config.stripeSecretKey, businessId: config.businessId,
          publicOrigin: config.browserOrigin, summaryStore, productionMode: config.productionMode }),
      });
    }
    if (incidentStore) attachBrowserIncidentRegister(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, incidentStore,
    });
    if (receiptStore && receiptVault) attachBrowserReceiptIntake(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, receiptStore, vault: receiptVault,
    });
    if (expenseReviewStore) attachBrowserExpenseReview(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, expenseReviewStore, uploadEnabled: Boolean(receiptVault),
    });
    if (bankImportStore) attachBrowserBankImport(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, bankImportStore,
    });
    if (ledgerStore) attachBrowserLedger(server, {
      origin: config.browserOrigin, businessId: config.businessId,
      encryptionKeyHex: config.totpEncryptionKeyHex, staffAuthStore, ledgerStore,
    });
    attachBrowserClientPortal(server, { origin: config.browserOrigin, resolveLanguage,
      authStore: clientPortalAuthStore, readStore: clientPortalReadStore });
  }
  if (config.stripeWebhookSecret && pool) {
    // Stripe-signed payment webhooks: Facturations verifies the signature itself.
    attachStripePaymentWebhook(server, {
      secret: config.stripeWebhookSecret,
      allowTestMode: config.stripeAllowTestMode,
      businessId: config.businessId,
      evidenceStore: createPaymentEvidenceStore({ pool, businessId: config.businessId, providerKey: 'STRIPE' }),
    });
  }
  attachReadOnlyDashboardCookie(server);
  attachOperationalTelemetry(server);
  if (config.browserOrigin) {
    attachProductionEdgeGuard(server, {
      origin: config.browserOrigin,
      enforceProxy: config.productionMode && config.trustProxy,
    });
  }
  // Opt-in, draft-only: FACTURATIONS_RECURRING_SCHEDULER=1 plans drafts from OWNER-approved templates.
  let recurringScheduler = null;
  if (recurringStore && process.env.FACTURATIONS_RECURRING_SCHEDULER === '1') {
    recurringScheduler = createRecurringScheduler({ store: recurringStore });
    recurringScheduler.start();
    server.once('close', () => recurringScheduler.stop());
  }
  installGracefulShutdown({ server, pool, readinessProbe });
  server.listen(config.port, () => {
    console.info(`GROUPE TAKATAK Facturations service listening on port ${server.address().port}`);
  });
}

module.exports = { createServer, loadConfig };
