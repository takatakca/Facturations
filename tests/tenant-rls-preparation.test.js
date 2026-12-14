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

test('061 makes both runtime views invoker-safe and puts the generic GUC guard before every SECURITY DEFINER source read', () => {
  const sql=fs.readFileSync(path.join(ROOT,'db','061_rls_prerequisites.sql'),'utf8');
  for(const view of ['facturations_email_provider_evidence_summary','facturations_payment_evidence_summary']) assert.match(sql,new RegExp('ALTER VIEW public\\.'+view+'[\\s\\S]*security_invoker = true'));
  const names=['facturations_validate_issued_invoice_provenance','facturations_validate_issued_invoice_document_integrity','facturations_validate_qualified_document_integrity'];
  const marker="IF NULLIF(current_setting('app.business_id', true), '') IS DISTINCT FROM NEW.business_id THEN";
  names.forEach((name,i)=>{const s=sql.indexOf('CREATE OR REPLACE FUNCTION public.'+name+'()'),e=i+1<names.length?sql.indexOf('CREATE OR REPLACE FUNCTION public.'+names[i+1]+'()'):sql.lastIndexOf('COMMIT;'),b=sql.slice(s,e);
    assert.ok(s>=0&&b.indexOf(marker)>=0&&b.indexOf('SELECT')>b.indexOf(marker));assert.match(b,/RAISE EXCEPTION 'tenant context required'[\s\S]*ERRCODE='42501'/);assert.match(b,/SECURITY DEFINER SET search_path = pg_catalog, public/);});
});
test('062 defines exactly 58 tenant policies and does not enable RLS', () => {
 const sql=fs.readFileSync(path.join(ROOT,'db','062_tenant_rls_policies.sql'),'utf8');
 const got=[...sql.matchAll(/CREATE POLICY facturations_tenant_business_isolation ON public\.([a-z0-9_]+)/g)].map(x=>x[1]).sort();assert.deepEqual(got,[...EXPECTED_TENANT_TABLES].sort());assert.doesNotMatch(sql,/ENABLE ROW LEVEL SECURITY|FORCE ROW LEVEL SECURITY/i);
});
test('063 is the sole activation migration, explicitly latched, catalogue-gated and never FORCEs RLS', () => {
 const activation=migrationFiles().filter(f=>/ENABLE ROW LEVEL SECURITY/i.test(fs.readFileSync(path.join(ROOT,'db',f),'utf8')));assert.deepEqual(activation,['063_enable_tenant_rls.sql']);
 const sql=fs.readFileSync(path.join(ROOT,'db',activation[0]),'utf8');for(const s of ['ENABLE_FACTURATIONS_TENANT_RLS','tenant policy catalogue mismatch','runtime role is not RLS-safe','runtime summary views are not invoker-safe','SECURITY DEFINER guard catalogue mismatch'])assert.match(sql,new RegExp(s));
 assert.doesNotMatch(sql,/FORCE ROW LEVEL SECURITY/i);assert.equal((sql.match(/ALTER TABLE public\.[a-z0-9_]+ ENABLE ROW LEVEL SECURITY;/g)||[]).length,58);
});
test('rollback is forward-only inert template with its own latch',()=>{const sql=fs.readFileSync(path.join(ROOT,'ops','rls-forward-rollback-064-template.sql'),'utf8');assert.match(sql,/DISABLE_FACTURATIONS_TENANT_RLS_FORWARD_ONLY/);assert.equal((sql.match(/ALTER TABLE public\.[a-z0-9_]+ DISABLE ROW LEVEL SECURITY;/g)||[]).length,58);assert.doesNotMatch(sql,/DROP POLICY|DROP VIEW|DROP FUNCTION/i);});


test('tenant runtime SQL paths cannot bypass withTenantTransaction except reviewed global probes', () => {
  const srcDir = path.join(ROOT, 'src');
  const allowed = new Map([
    ['readiness-probe.js', { query: 2, connect: 0 }],
    ['postgres-runtime-security.js', { query: 1, connect: 0 }],
    ['tenant-transaction.js', { query: 0, connect: 1 }],
  ]);
  const violations = [];
  for (const file of fs.readdirSync(srcDir).filter(name => name.endsWith('.js')).sort()) {
    const source = fs.readFileSync(path.join(srcDir, file), 'utf8');
    const directQuery = (source.match(/\bpool\.query\s*\(/g) || []).length;
    const directConnect = (source.match(/\bpool\.connect\s*\(/g) || []).length;
    const expected = allowed.get(file) || { query: 0, connect: 0 };
    if (directQuery !== expected.query || directConnect !== expected.connect) {
      violations.push({ file, directQuery, directConnect, expected });
    }
  }
  assert.deepEqual(violations, [],
    'all tenant SQL must flow through withTenantTransaction; only reviewed global probes may query the pool directly');
});
