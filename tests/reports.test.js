'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { attachBrowserReports, renderPage, money } = require('../src/browser-reports');
const { createReportsStore, ReportsStoreError } = require('../src/reports-store');

const BUSINESS = 'fictional-reports-business';
const ORIGIN = 'https://facturations.example.test';
const TOKEN = 'R'.repeat(43);
const OWNER = '11111111-1111-4111-8111-111111111111';
const cookie = { Cookie: `__Host-facturations-session=${TOKEN}` };

const sample = () => {
  const { taxReport, receivablesAging, cashFlow, salesByClient, salesByProduct, revenueEntryProposals, customerStatements } = require('../src/sales-reports');
  const invoices = [{ id: 'a', customerId: 'c1', customerName: 'Client <b>Alpha</b>', number: null, invoiceDate: '2026-11-01', dueDate: '2026-11-15', subtotalCents: 10000, taxableSubtotalCents: 10000, lines: [{ description: 'Design <i>web</i>', quantity: 1, taxable: true, lineTotalCents: 10000 }], taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 }];
  const evidence = [{ invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 5000, date: '2026-11-20', verified: true }, { invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 1, date: '2026-11-21', verified: false }];
  const args = { from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' };
  return { tax: taxReport({ invoices, ...args }), receivables: receivablesAging({ invoices, evidence, asOf: args.asOf }), cashFlow: cashFlow({ evidence, ...args }), salesByClient: salesByClient({ invoices, evidence, ...args }), salesByProduct: salesByProduct({ invoices, ...args }), revenueProposals: revenueEntryProposals({ invoices, ...args }), statements: customerStatements({ invoices, evidence, ...args }), readOnly: true };
};

test('money formats integer cents only', () => {
  assert.equal(money(11498), '114.98 $');
  assert.equal(money(-5), '−0.05 $');
  assert.throws(() => money(1.5), TypeError);
});

test('page is trilingual, escapes data, is read-only (no form but GET filters) and states it is indicative', () => {
  for (const lang of ['fr', 'en', 'es']) {
    const html = renderPage({ reports: sample(), lang, from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' });
    assert.match(html, new RegExp(`<html lang="${lang}"`));
    assert.ok(!html.includes('<b>Alpha</b>'));
    assert.ok(html.includes('&lt;b&gt;Alpha'));
    assert.ok(!/method="post"/i.test(html));
    assert.ok(!/name="csrf"/.test(html));
    assert.match(html, /114\.98 \$/);
    assert.ok(html.includes('Design &lt;i&gt;web'));
    assert.ok(!html.includes('<i>web</i>'));
    assert.ok(!/value="(POST|SEND|ISSUE)"/.test(html));
  }
  const en = renderPage({ reports: sample(), lang: 'en', from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' });
  assert.match(en, /Read-only/);
  assert.match(en, /does not mean unpaid/);
  assert.match(en, /nothing is posted/);
  assert.match(en, /Accounts receivable 114\.98 \$/);
  assert.match(en, /GST payable 5\.00 \$/);
  assert.match(en, /Test evidence excluded from amounts: \d/);
  assert.match(renderPage({ reports: null, lang: 'en', from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10', error: 'period' }), /role="alert">Invalid period/);
  assert.throws(() => renderPage({ reports: null, lang: 'de', from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' }), TypeError);
  assert.throws(() => renderPage({ reports: null, lang: 'en', from: 'x', to: '2026-12-31', asOf: '2026-12-10' }), TypeError);
});

async function withServer({ role = 'OWNER', getReports } = {}, run) {
  const calls = [];
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  attachBrowserReports(server, {
    origin: ORIGIN, businessId: BUSINESS, now: () => new Date('2026-12-10T15:00:00Z'),
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    reportsStore: { async getReports(v) { calls.push(v); return getReports ? getReports(v) : sample(); } },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { return await run(`http://127.0.0.1:${server.address().port}`, calls); } finally { server.close(); }
}
function request(base, path, { method = 'GET', headers = {} } = {}) {
  const url = new URL(base + path);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject); req.end();
  });
}

test('route: OWNER only, GET only, strict query, default period is the last 90 days in Toronto', async () => {
  await withServer({}, async (base, calls) => {
    assert.equal((await request(base, '/internal/reports')).status, 401);
    assert.equal((await request(base, '/internal/reports', { headers: { ...cookie, 'X-Admin-Key': 'k' } })).status, 401);
    assert.equal((await request(base, '/internal/reports', { method: 'POST', headers: cookie })).status, 405);
    assert.equal((await request(base, '/internal/reports?evil=1', { headers: cookie })).status, 422);
    assert.equal((await request(base, '/internal/reports?lang=de', { headers: cookie })).status, 422);
    assert.deepEqual(calls, []);
    const ok = await request(base, '/internal/reports?lang=en', { headers: cookie });
    assert.equal(ok.status, 200);
    assert.match(ok.headers['cache-control'], /no-store/);
    assert.deepEqual([calls[0].from, calls[0].to, calls[0].asOf], ['2026-09-12', '2026-12-10', '2026-12-10']);
    assert.equal(calls[0].ownerId, OWNER);
    const badDates = await request(base, '/internal/reports?from=junk', { headers: cookie });
    assert.equal(badDates.status, 422);
    assert.match(badDates.body, /Invalid period|Période invalide/);
  });
  await withServer({ role: 'STAFF' }, async (base) => {
    assert.equal((await request(base, '/internal/reports', { headers: cookie })).status, 403);
  });
});

test('route: a store refusal becomes a readable 422/503, never a stack trace', async () => {
  await withServer({ getReports: () => { throw new ReportsStoreError('INVALID_PERIOD'); } }, async (base) => {
    const r = await request(base, '/internal/reports?lang=en', { headers: cookie });
    assert.equal(r.status, 422);
    assert.match(r.body, /role="alert">Invalid period/);
  });
  await withServer({ getReports: () => { throw new ReportsStoreError('REPORT_TOO_LARGE', 503); } }, async (base) => {
    const r = await request(base, '/internal/reports?lang=en', { headers: cookie });
    assert.equal(r.status, 503);
    assert.match(r.body, /Too many rows/);
  });
  await withServer({ getReports: () => { throw new Error('secret db detail'); } }, async (base) => {
    const r = await request(base, '/internal/reports', { headers: cookie });
    assert.equal(r.status, 503);
    assert.ok(!r.body.includes('secret'));
  });
});

test('store: runs inside a READ ONLY transaction and never writes', async () => {
  const sqls = [];
  const client = {
    async query(sql, values = []) {
      sqls.push(sql);
      if (sql.startsWith("SELECT set_config('app.business_id'")) {
        return { rows: [{ business_id: values[0] }] };
      }
      if (sql.includes('facturations_staff_sessions')) return { rows: [{ id: OWNER }] };
      return { rows: [] };
    },
    release() {},
  };
  const store = createReportsStore({ pool: { connect: async () => client }, businessId: BUSINESS });
  const out = await store.getReports({ sessionToken: TOKEN, ownerId: OWNER, from: '2026-01-01', to: '2026-03-31', asOf: '2026-03-31' });
  assert.equal(out.readOnly, true);
  assert.match(sqls[0], /^BEGIN READ ONLY/);
  assert.ok(sqls.every((q) => !/\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER)\b/i.test(q)));
  assert.equal(sqls.at(-1), 'COMMIT');
  await assert.rejects(store.getReports({ sessionToken: 'bad', ownerId: OWNER, from: '2026-01-01', to: '2026-03-31', asOf: '2026-03-31' }), { code: 'OWNER_SESSION_REQUIRED' });
  await assert.rejects(store.getReports({ sessionToken: TOKEN, ownerId: OWNER, from: '2026-02-30', to: '2026-03-31', asOf: '2026-03-31' }), { code: 'INVALID_PERIOD' });
  await assert.rejects(store.getReports({ sessionToken: TOKEN, ownerId: OWNER, from: '2026-01-01', to: '2026-03-31', asOf: 'x' }), { code: 'INVALID_AS_OF' });
});

const databaseUrl = process.env.FACTURATIONS_TEST_DATABASE_URL;
test('PostgreSQL: reports use real rows, exclude test evidence, count only approved expenses, and stay tenant-scoped', { skip: !databaseUrl }, async () => {
  const { Pool } = require('pg');
  const { createStaffAuthStore } = require('../src/staff-auth-store');
  const { createDraftStore } = require('../src/draft-store');
  assert.equal(new URL(databaseUrl).pathname, '/facturations_test');
  const pool = new Pool({ connectionString: databaseUrl });
  const businessId = 'reports-test-' + crypto.randomUUID();
  const staff = createStaffAuthStore({ pool, businessId });
  const drafts = createDraftStore({ pool, businessId });
  const store = createReportsStore({ pool, businessId });
  const uid = () => crypto.randomUUID();
  const hex = () => crypto.randomBytes(32).toString('hex');
  try {
    const owner = await staff.createPendingStaff({ email: 'owner@example.test', password: 'fictional-strong-password-2026', role: 'OWNER' });
    await pool.query('UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2', [businessId, owner.id]);
    const session = await staff.authenticate({ email: 'owner@example.test', password: 'fictional-strong-password-2026' });
    const access = { sessionToken: session.token, ownerId: owner.id };
    const mk = (n, email) => drafts.createDraft({ currency: 'CAD', customer: { name: n, email, address: '1 Example St' }, invoiceDate: '2026-11-01', dueDate: '2026-11-15', notes: null,
      lines: [{ description: 'S', quantity: 1, unitPriceCents: 10000, discountCents: 0, taxable: true }], taxes: [{ code: 'TPS', label: 'TPS', rateMilliPercent: 5000 }, { code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 }] }, 'rep_' + crypto.randomBytes(12).toString('hex'));
    const d1 = await mk('Alpha Synthetic', 'alpha@example.test');
    const d2 = await mk('Beta Synthetic', 'beta@example.test');
    const snap = (name, date, due) => ({ customer: { name }, invoiceDate: date, dueDate: due, lines: [{ description: 'Web design', quantity: 1, taxable: true, lineTotalCents: 10000 }], subtotalCents: 10000, taxableSubtotalCents: 10000, taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 });
    const i1 = uid(), i2 = uid();
    const c = await pool.connect();
    try {
      // Test seed only: bypass the issuance chain (FKs/guards) as superuser; the code under test is the read path.
      await c.query("SET session_replication_role = replica");
      const insInv = (id, d, n, s) => c.query(`INSERT INTO facturations_issued_invoices(id,business_id,authorization_id,draft_id,attempt_id,provider,provider_invoice_id,official_invoice_number,request_hash,issued_snapshot,provider_confirmed_at) VALUES($1,$2,$3,$4,$5,'FACTURATIONS',$6,$7,$8,$9::jsonb,now())`, [id, businessId, uid(), d.id, uid(), 'p-' + id, n, hex(), JSON.stringify(s)]);
      await insInv(i1, d1, 'T-1', snap('Alpha Synthetic', '2026-11-01', '2026-11-15'));
      await insInv(i2, d2, 'T-2', snap('Beta Synthetic', '2026-11-05', '2026-12-05'));
      const insEv = async (inv, type, amt, at, mode, related = null) => (await c.query(`INSERT INTO facturations_payment_evidence(business_id,issued_invoice_id,provider_key,provider_event_id,provider_transaction_id,event_type,amount_cents,currency,occurred_at,source_mode,evidence_hash,related_payment_evidence_id) VALUES($1,$2,'STRIPE',$3,$4,$5,$6,'CAD',$7,$8,$9,$10) RETURNING id`, [businessId, inv, uid(), uid(), type, amt, at, mode, hex(), related])).rows[0].id;
      const pay = await insEv(i1, 'PAYMENT_RECEIVED', 11498, '2026-11-20T15:00:00Z', 'VERIFIED_PROVIDER_WEBHOOK');
      await insEv(i1, 'REFUND_ISSUED', 1000, '2026-12-02T15:00:00Z', 'VERIFIED_PROVIDER_WEBHOOK', pay);
      await insEv(i2, 'PAYMENT_RECEIVED', 99999, '2026-11-21T15:00:00Z', 'SYNTHETIC_TEST');
      const rcpt = uid(), e1 = uid(), e2 = uid(), e3 = uid();
      const insExp = (id, receipt, rev, day, sub, tps, tvq) => c.query(`INSERT INTO facturations_expense_drafts(id,business_id,receipt_file_id,revision,source,vendor,expense_date,subtotal_cents,tps_cents,tvq_cents,total_cents,created_by) VALUES($1,$2,$3,$4,'MANUAL_ENTRY','Vendor',$5,$6,$7,$8,$9,$10)`, [id, businessId, receipt, rev, day, sub, tps, tvq, sub + tps + tvq, owner.id]);
      await insExp(e1, rcpt, 1, '2026-11-10', 1000, 50, 100); // older revision of the same receipt: must not double count
      await insExp(e2, rcpt, 2, '2026-11-10', 2000, 100, 199);
      await insExp(e3, uid(), 1, '2026-11-11', 3000, 150, 299); // never approved: ignored
      const rev = (e, dec) => c.query('INSERT INTO facturations_expense_reviews(business_id,expense_draft_id,reviewed_by,decision,confirmed_fields) VALUES($1,$2,$3,$4,$5)', [businessId, e, owner.id, dec, ['vendor']]);
      await rev(e1, 'APPROVED_FOR_ENTRY_REVIEW'); await rev(e2, 'APPROVED_FOR_ENTRY_REVIEW'); await rev(e3, 'REJECTED');
      const imp = uid();
      await c.query("INSERT INTO facturations_bank_imports(id,business_id,file_fingerprint,source_format,accepted_count,rejected_count,imported_by) VALUES($1,$2,$3,'CSV',2,0,$4)", [imp, businessId, hex(), owner.id]);
      for (const [day, amt] of [['2026-11-20', 11498], ['2026-12-03', -4000]]) {
        await c.query('INSERT INTO facturations_bank_transactions(business_id,bank_import_id,fingerprint,transaction_date,description,amount_cents) VALUES($1,$2,$3,$4,$5,$6)', [businessId, imp, hex(), day, 'Synthetic', amt]);
      }
      await c.query("SET session_replication_role = origin");
    } finally { c.release(); }

    const r = await store.getReports({ ...access, from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' });
    assert.equal(r.readOnly, true);
    assert.deepEqual([r.tax.invoiceCount, r.tax.salesCents, r.tax.collected.tpsCents, r.tax.collected.tvqCents], [2, 20000, 1000, 1996]);
    assert.deepEqual(r.tax.paidOnApprovedExpenses, { expenseCount: 1, purchasesCents: 2000, tpsCents: 100, tvqCents: 199 });
    // Alpha: paid 11498 − refund 1000 => owes 1000 (due 2026-11-15, 25 days). Beta: synthetic payment ignored => owes 11498 (due 12-05, 5 days).
    assert.equal(r.receivables.outstandingCents, 12498);
    assert.deepEqual([r.receivables.buckets.D1_30, r.receivables.invoicesWithoutPaymentEvidence, r.receivables.excludedSyntheticEvidence], [12498, 1, 1]);
    const dec = r.cashFlow.months.find((m) => m.month === '2026-12');
    assert.deepEqual([r.cashFlow.totals.customerReceiptsCents, r.cashFlow.totals.customerRefundsCents, r.cashFlow.totals.bankInflowCents, r.cashFlow.totals.bankOutflowCents, dec.customerRefundsCents], [11498, 1000, 11498, 4000, 1000]);
    assert.deepEqual(r.salesByClient.clients.map((x) => [x.customerName, x.balanceCents]), [['Alpha Synthetic', 1000], ['Beta Synthetic', 11498]]);

    assert.deepEqual(r.statements.statements.map((x) => [x.customerName, x.closingCents]), [['Beta Synthetic', 11498], ['Alpha Synthetic', 1000]]);
    assert.deepEqual(r.salesByProduct.products.map((x) => [x.description, x.quantity, x.salesCents, x.invoiceCount]), [['Web design', 2, 20000, 2]]);
    assert.deepEqual([r.revenueProposals.proposals.length, r.revenueProposals.totals.debitCents, r.revenueProposals.totals.balanced, r.revenueProposals.posted], [2, 22996, true, false]);
    assert.equal((await pool.query('SELECT count(*)::int n FROM facturations_journal_entries WHERE business_id=$1', [businessId])).rows[0].n, 0);
    await assert.rejects(createReportsStore({ pool, businessId: businessId + '-other' }).getReports({ ...access, from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' }), { code: 'OWNER_AUTH_REQUIRED' });
    const empty = await createReportsStore({ pool, businessId }).getReports({ ...access, from: '2025-01-01', to: '2025-01-31', asOf: '2025-01-31' });
    assert.equal(empty.tax.invoiceCount, 0);
    await staff.revokeSession(session.token);
    await assert.rejects(store.getReports({ ...access, from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' }), { code: 'OWNER_AUTH_REQUIRED' });
  } finally {
    // The seed deliberately bypassed FKs; remove those orphan rows so the CI backup/restore drill
    // (which restores this database and validates constraints) never sees them.
    const c = await pool.connect();
    try {
      await c.query('SET session_replication_role = replica');
      for (const table of ['facturations_payment_evidence', 'facturations_expense_reviews', 'facturations_expense_drafts', 'facturations_issued_invoices', 'facturations_bank_transactions', 'facturations_bank_imports']) {
        await c.query(`DELETE FROM ${table} WHERE business_id=$1`, [businessId]);
      }
      await c.query('SET session_replication_role = origin');
    } finally { c.release(); }
    await pool.end();
  }
});
