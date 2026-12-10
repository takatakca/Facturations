'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { computeOverview } = require('../src/overview');
const { attachBrowserOverview, renderPage } = require('../src/browser-overview');
const { taxReport, receivablesAging, cashFlow } = require('../src/sales-reports');

const BUSINESS = 'fictional-overview-business';
const TOKEN = 'O'.repeat(43);
const OWNER = '44444444-4444-4444-8444-444444444444';
const cookie = { Cookie: `__Host-facturations-session=${TOKEN}` };

function reports() {
  const invoices = [
    { id: 'a', customerId: 'c1', customerName: 'Client <b>Alpha</b>', number: 'F-1', invoiceDate: '2026-12-02', dueDate: '2026-12-05', subtotalCents: 10000, taxableSubtotalCents: 10000, taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 },
    { id: 'b', customerId: 'c2', customerName: 'Beta', number: 'F-2', invoiceDate: '2026-12-08', dueDate: '2027-01-08', subtotalCents: 20000, taxableSubtotalCents: 20000, taxes: [{ code: 'TPS', amountCents: 1000 }, { code: 'TVQ', amountCents: 1995 }], totalCents: 22995 },
  ];
  const evidence = [{ invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 1000, date: '2026-12-06', verified: true }];
  const args = { from: '2026-12-01', to: '2026-12-10' };
  return { tax: taxReport({ invoices, ...args }), receivables: receivablesAging({ invoices, evidence, asOf: '2026-12-10' }), cashFlow: cashFlow({ evidence, ...args }) };
}
const templates = [{ status: 'APPROVED', drafts: 3 }, { status: 'PAUSED', drafts: 2 }];

test('overview: month figures, overdue split, draft notice; drafts never counted as revenue', () => {
  const o = computeOverview({ reports: reports(), templates, summary: { draftCount: '4', draftTotalCents: '99999999' } });
  assert.deepEqual([o.monthSalesCents, o.monthTaxBilledCents, o.monthInvoiceCount, o.monthPaymentsCents], [30000, 4493, 2, 1000]);
  assert.deepEqual([o.outstandingCents, o.overdueCents, o.overdueCount], [10498 + 22995, 10498, 1]);
  assert.deepEqual([o.draftsAwaitingReview, o.recurringApprovedTemplates, o.recurringDraftsCreated], [4, 1, 5]);
  assert.deepEqual([...o.notices], ['DRAFTS_AWAIT_REVIEW', 'OVERDUE_INVOICES']);
  assert.ok(!JSON.stringify(o).includes('99999999'));
  assert.deepEqual([...computeOverview({ reports: reports(), templates: [], summary: { draftCount: '0' } }).notices], ['OVERDUE_INVOICES']);
  assert.throws(() => computeOverview({ reports: null, templates, summary: {} }), TypeError);
});

test('overview page is trilingual, escapes data and states that nothing is sent', () => {
  const o = computeOverview({ reports: reports(), templates, summary: { draftCount: '1' } });
  for (const [lang, word] of [['fr', /aucun rappel/], ['en', /no reminder/], ['es', /ningún recordatorio/]]) {
    const html = renderPage({ overview: o, lang });
    assert.match(html, word);
    assert.ok(!/<form/i.test(html));
  }
  assert.match(renderPage({ overview: null, lang: 'en', error: true }), /role="alert"/);
});

async function withServer({ role = 'OWNER', fail = false } = {}, run) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  const calls = [];
  attachBrowserOverview(server, {
    origin: 'https://facturations.example.test', businessId: BUSINESS, now: () => new Date('2026-12-10T15:00:00Z'),
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    reportsStore: { async getReports(v) { calls.push(v); if (fail) throw new Error('db'); return reports(); } },
    recurringStore: { async listTemplates() { return templates; } },
    dashboardStore: { async getSummary() { return { draftCount: '2' }; } },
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

test('route: OWNER only, GET only, strict query, month-to-date period, no stack trace on failure', async () => {
  await withServer({}, async (base, calls) => {
    assert.equal((await request(base, '/internal/overview')).status, 401);
    assert.equal((await request(base, '/internal/overview', { headers: { ...cookie, 'X-Admin-Key': 'k' } })).status, 401);
    assert.equal((await request(base, '/internal/overview', { method: 'POST', headers: cookie })).status, 405);
    assert.equal((await request(base, '/internal/overview?x=1', { headers: cookie })).status, 422);
    assert.equal((await request(base, '/internal/overview?lang=de', { headers: cookie })).status, 422);
    assert.deepEqual(calls, []);
    const ok = await request(base, '/internal/overview?lang=en', { headers: cookie });
    assert.equal(ok.status, 200);
    assert.match(ok.headers['cache-control'], /no-store/);
    assert.deepEqual([calls[0].from, calls[0].to], ['2026-12-01', '2026-12-10']);
    assert.match(ok.body, /Drafts are waiting/);
    assert.ok(!ok.body.includes('<b>Alpha</b>'));
  });
  await withServer({ role: 'STAFF' }, async (base) => assert.equal((await request(base, '/internal/overview', { headers: cookie })).status, 403));
  await withServer({ fail: true }, async (base) => {
    const r = await request(base, '/internal/overview', { headers: cookie });
    assert.equal(r.status, 503);
    assert.ok(!/db|Error|at /.test(r.body.replace(/Overview unavailable|Vue d’ensemble indisponible/g, '')));
  });
});
