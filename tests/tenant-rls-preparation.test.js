'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const EXPECTED_TENANT_TABLES = [
  'invoice_customers',
  'invoice_drafts',
  'invoice_audit_events',
  'facturations_staff_users',
  'facturations_staff_sessions',
  'facturations_staff_invitations',
  'facturations_draft_approvals',
  'facturations_login_attempt_limits',
  'facturations_staff_totp',
  'facturations_draft_workspaces',
  'facturations_draft_workspace_revisions',
  'facturations_workspace_submissions',
  'facturations_customer_contact_events',
  'facturations_issuance_authorizations',
  'facturations_provider_issuance_attempts',
  'facturations_provider_issuance_events',
  'facturations_issued_invoices',
  'facturations_issued_invoice_documents',
  'facturations_issuer_profiles',
  'facturations_invoice_issuer_bindings',
  'facturations_qualified_invoice_documents',
  'facturations_delivery_authorizations',
  'facturations_delivery_attempts',
  'facturations_delivery_events',
  'facturations_delivery_receipts',
  'facturations_email_provider_evidence',
  'facturations_payment_evidence',
  'facturations_client_portal_users',
  'facturations_client_access_links',
  'facturations_client_sessions',
  'facturations_client_portal_publications',
  'facturations_client_portal_publication_revocations',
  'facturations_mfa_recovery_authorizations',
  'facturations_mfa_recovery_events',
  'facturations_integration_token_uses',
  'facturations_stripe_pending_reversals',
  'facturations_catalog_products',
  'facturations_catalog_product_events',
  'facturations_native_invoice_numbers',
  'facturations_incidents',
  'facturations_incident_events',
  'facturations_receipt_files',
  'facturations_expense_drafts',
  'facturations_expense_reviews',
  'facturations_bank_imports',
  'facturations_bank_transactions',
  'facturations_bank_reconciliations',
  'facturations_ledger_accounts',
  'facturations_journal_entries',
  'facturations_journal_lines',
  'facturations_journal_postings',
  'facturations_recurring_templates',
  'facturations_recurring_template_events',
  'facturations_recurring_draft_jobs',
  'facturations_quotes',
  'facturations_quote_events',
  'facturations_quote_conversions',
  'facturations_quote_delivery_drafts',
];

function migrationFiles() {
  return fs.readdirSync(path.join(ROOT, 'db')).filter(file => /^\d{3}_.+\.sql$/.test(file)).sort();
}

function tenantTables() {
  const tables = new Set();
  for (const file of migrationFiles()) {
    const sql = fs.readFileSync(path.join(ROOT, 'db', file), 'utf8');
    const re = /CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_0-9]+)\s*\(([\s\S]*?)\n?\);/gi;
    let match;
    while ((match = re.exec(sql))) {
      if (/\bbusiness_id\b/.test(match[2])) tables.add(match[1]);
    }
  }
  return [...tables].sort();
}

function allMigrationSql() {
  return migrationFiles().map(file => fs.readFileSync(path.join(ROOT, 'db', file), 'utf8')).join('\n');
}

test('reviewed tenant-table inventory matches all 58 business_id table definitions', () => {
  assert.deepEqual(tenantTables(), [...EXPECTED_TENANT_TABLES].sort());
});

test('runtime SELECT grants are 56 tenant tables plus the two reviewed summary views', () => {
  const grants = fs.readFileSync(path.join(ROOT, 'ops', 'runtime-db-grants.sql'), 'utf8');
  const selectGrant = grants.match(/GRANT SELECT ON([\s\S]*?)TO :"runtime_role";/i);
  assert.ok(selectGrant, 'runtime SELECT grant block must exist');
  const relations = selectGrant[1].split(',').map(value => value.trim()).filter(Boolean);
  const views = [
    'facturations_email_provider_evidence_summary',
    'facturations_payment_evidence_summary',
  ];
  assert.equal(relations.length, 58);
  assert.equal(relations.filter(name => !views.includes(name)).length, 56);
  for (const view of views) assert.ok(relations.includes(view), view);
  assert.ok(!relations.includes('facturations_mfa_recovery_authorizations'));
  assert.ok(!relations.includes('facturations_mfa_recovery_events'));
});

test('summary views preserve business_id in their grouping and join keys', () => {
  const emailView = fs.readFileSync(path.join(ROOT, 'db', '021_email_evidence_summary_view.sql'), 'utf8');
  const paymentView = fs.readFileSync(path.join(ROOT, 'db', '024_payment_evidence_summary.sql'), 'utf8');
  assert.match(emailView, /GROUP BY business_id,\s*qualified_document_id,\s*provider_key,\s*provider_message_id/i);
  assert.match(paymentView, /ON e\.business_id=i\.business_id AND e\.issued_invoice_id=i\.id/i);
  assert.match(paymentView, /GROUP BY i\.business_id,i\.id,i\.issued_snapshot/i);
});

test('both summary stores establish transaction-local context on the query client', () => {
  const helper = fs.readFileSync(path.join(ROOT, 'src', 'tenant-transaction.js'), 'utf8');
  const paymentStore = fs.readFileSync(path.join(ROOT, 'src', 'payment-summary-store.js'), 'utf8');
  const emailStore = fs.readFileSync(path.join(ROOT, 'src', 'email-evidence-summary-store.js'), 'utf8');
  assert.match(helper, /set_config\('app\.business_id', \$1, true\)/);
  assert.match(paymentStore, /withTenantTransaction\(pool,tenant,client=>client\.query\(/);
  assert.match(emailStore, /withTenantTransaction\(pool,tenant,client=>client\.query\(/);
});

const TRANSACTION_CONTEXT_STORE_FILES = [
  'src/bank-import-store.js',
  'src/client-portal-auth-store.js',
  'src/client-portal-publication-store.js',
  'src/client-portal-read-store.js',
  'src/customer-contact-store.js',
  'src/dashboard-store.js',
  'src/delivery-attempt-store.js',
  'src/delivery-authorization-store.js',
  'src/delivery-receipt-store.js',
  'src/draft-approval-store.js',
  'src/draft-store.js',
  'src/draft-workspace-store.js',
  'src/email-provider-evidence-store.js',
  'src/email-evidence-summary-store.js',
  'src/expense-review-store.js',
  'src/general-ledger-store.js',
  'src/integration-issuance-read-store.js',
  'src/issuance-authorization-store.js',
  'src/incident-register-store.js',
  'src/invoice-issuer-binding-store.js',
  'src/issued-invoice-document-store.js',
  'src/issuer-profile-store.js',
  'src/mfa-recovery-store.js',
  'src/payment-evidence-store.js',
  'src/payment-summary-store.js',
  'src/product-catalog-store.js',
  'src/provider-issuance-attempt-store.js',
  'src/quote-store.js',
  'src/qualified-invoice-document-store.js',
  'src/receipt-file-store.js',
  'src/recent-workspace-store.js',
  'src/reports-store.js',
  'src/recurring-invoice-store.js',
  'src/staff-auth-store.js',
  'src/staff-invitation-store.js',
  'src/staff-totp-store.js',
  'src/workspace-submission-store.js',
];

test('transaction helper inventory covers every src store file', () => {
  const actual = fs.readdirSync(path.join(ROOT, 'src'))
    .filter(file => /-store\.js$/.test(file))
    .map(file => `src/${file}`)
    .sort();
  assert.equal(actual.length, 37);
  assert.deepEqual([...TRANSACTION_CONTEXT_STORE_FILES].sort(), actual);
});

const TRANSACTION_CONTEXT_NON_STORE_FILES = [
  'src/approval-ledger.js',
  'src/browser-submitted-workspace-guard.js',
  'src/customer-directory.js',
  'src/first-owner-bootstrap.js',
  'src/integration-replay-guard.js',
  'src/issued-invoice-registry.js',
  'src/login-attempt-limit.js',
  'src/native-invoice-issuance.js',
  'src/smtp-delivery.js',
];

test('src database access cannot bypass the tenant helper except documented global probes', () => {
  const allowed = new Set([
    'src/postgres-runtime-security.js',
    'src/readiness-probe.js',
    'src/tenant-transaction.js',
  ]);
  const offenders = fs.readdirSync(path.join(ROOT, 'src'))
    .filter(file => file.endsWith('.js'))
    .map(file => `src/${file}`)
    .filter(file => !allowed.has(file))
    .filter(file => {
      const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
      return /\bpool\s*\.\s*(?:query|connect)\s*\(/u.test(source);
    })
    .sort();
  assert.deepEqual(offenders, []);
});

test('all currently RLS-prepared tenant paths use the transaction helper instead of pool.query', () => {
  const helper = fs.readFileSync(path.join(ROOT, 'src', 'tenant-transaction.js'), 'utf8');
  assert.match(helper, /set_config\('app\.business_id', \$1, true\)/);
  for (const relativePath of [...TRANSACTION_CONTEXT_STORE_FILES, ...TRANSACTION_CONTEXT_NON_STORE_FILES]) {
    const source = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
    assert.match(source, /withTenantTransaction/, `${relativePath} must establish transaction-local tenant context`);
    assert.doesNotMatch(source, /pool\s*\.\s*query\s*\(/, `${relativePath} must not bypass the tenant transaction helper`);
  }
});

test('RLS remains disabled in migrations 001–060 pending complete policy and view review', () => {
  const migrations = allMigrationSql();
  assert.equal(
    /ENABLE ROW LEVEL SECURITY|FORCE ROW LEVEL SECURITY|CREATE POLICY/i.test(migrations),
    false,
    'do not enable RLS until the complete tenant policy and view plan is reviewed'
  );
});

test('future RLS activation is blocked until both runtime summary views are invoker-safe', () => {
  const migrations = allMigrationSql();
  const rlsEnabled = /ENABLE ROW LEVEL SECURITY|FORCE ROW LEVEL SECURITY|CREATE POLICY/i.test(migrations);
  const viewFiles = [
    '021_email_evidence_summary_view.sql',
    '024_payment_evidence_summary.sql',
  ];
  const allViewsInvokerSafe = viewFiles.every(file => {
    const sql = fs.readFileSync(path.join(ROOT, 'db', file), 'utf8');
    return /\bsecurity_invoker\s*=\s*true\b/i.test(sql);
  });

  assert.equal(
    rlsEnabled && !allViewsInvokerSafe,
    false,
    'do not enable RLS while a runtime summary view can execute with owner privileges'
  );
});

test('migration 051 SECURITY DEFINER guards keep fixed search_path and PUBLIC execute revoked', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'db', '051_runtime_issuance_security_definer_guards.sql'),
    'utf8'
  );
  const functions = [
    'facturations_validate_issued_invoice_provenance',
    'facturations_validate_issued_invoice_document_integrity',
    'facturations_validate_qualified_document_integrity',
  ];

  const securityDefinerFunctions = [...sql.matchAll(
    /CREATE OR REPLACE FUNCTION\s+public\.([a-z0-9_]+)\(\)\s+RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER/gi
  )].map(match => match[1]).sort();
  assert.deepEqual(
    securityDefinerFunctions,
    [...functions].sort(),
    'only the three reviewed issuance guard declarations should be SECURITY DEFINER in migration 051'
  );

  for (const name of functions) {
    assert.match(
      sql,
      new RegExp(
        'CREATE OR REPLACE FUNCTION\\s+public\\.' + name + '\\(\\)[\\s\\S]*?SECURITY DEFINER\\s+SET search_path\\s*=\\s*pg_catalog,\\s*public',
        'i'
      ),
      name + ' must keep its fixed pg_catalog, public search_path'
    );
    assert.match(
      sql,
      new RegExp(
        'REVOKE ALL ON FUNCTION\\s+public\\.' + name + '\\(\\)\\s+FROM PUBLIC\\s*;',
        'i'
      ),
      name + ' must remain non-executable by PUBLIC'
    );
  }
});
