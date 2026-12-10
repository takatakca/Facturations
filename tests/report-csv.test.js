'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { buildCsv, REPORTS, cell, decimal } = require('../src/report-csv');
const { attachBrowserReports } = require('../src/browser-reports');
const { taxReport, receivablesAging, cashFlow, salesByClient, salesByProduct, revenueEntryProposals, customerStatements } = require('../src/sales-reports');

const BUSINESS = 'fictional-csv-business';
const TOKEN = 'C'.repeat(43);
const OWNER = '22222222-2222-4222-8222-222222222222';
const cookie = { Cookie: `__Host-facturations-session=${TOKEN}` };

function sample(name = 'Client Alpha', description = 'Design web') {
  const invoices = [{ id: 'a', customerId: 'c1', customerName: name, number: 'F-0001', invoiceDate: '2026-11-01', dueDate: '2026-11-15', subtotalCents: 10000, taxableSubtotalCents: 10000, lines: [{ description, quantity: 2, taxable: true, lineTotalCents: 10000 }], taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 }];
  const evidence = [{ invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 5000, date: '2026-11-20', verified: true }];
  const args = { from: '2026-10-01', to: '2026-12-31', asOf: '2026-12-10' };
  return { tax: taxReport({ invoices, ...args }), receivables: receivablesAging({ invoices, evidence, asOf: args.asOf }), cashFlow: cashFlow({ evidence, ...args }), salesByClient: salesByClient({ invoices, evidence, ...args }), salesByProduct: salesByProduct({ invoices, ...args }), revenueProposals: revenueEntryProposals({ invoices, ...args }), statements: customerStatements({ invoices, evidence, ...args }), readOnly: true };
}

test('cells: integer cents as decimals, formulas neutralised, quotes and newlines escaped', () => {
  assert.equal(decimal(11498), '114.98');
  assert.equal(decimal(-5), '-0.05');
  assert.equal(cell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  for (const bad of ['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx']) assert.ok(cell(bad).startsWith('\'') || cell(bad).startsWith('"\''), bad);
  assert.equal(cell('a,b'), '"a,b"');
  assert.equal(cell('ligne\n2'), '"ligne\n2"');
  assert.equal(cell(null), '');
});

test('every report serialises with a header, BOM, CRLF and correct amounts', () => {
  const reports = sample();
  for (const name of REPORTS) {
    const csv = buildCsv(name, reports);
    assert.ok(csv.startsWith('﻿'), name);
    assert.ok(csv.endsWith('\r\n'), name);
    assert.ok(csv.split('\r\n').length >= 3, `${name} has header and data`);
  }
  assert.match(buildCsv('tax', reports), /114\.98|100\.00,100\.00,5\.00,9\.98/);
  assert.match(buildCsv('receivables', reports), /F-0001,2026-11-15,25,D1_30,114\.98,50\.00,64\.98,yes/);
  assert.match(buildCsv('products', reports), /Design web,2,100\.00,100\.00,1/);
  const proposals = buildCsv('proposals', reports).split('\r\n');
  assert.ok(proposals.some((l) => l.includes('DEBIT,RECEIVABLE,114.98,no')));
  assert.ok(proposals.some((l) => l.includes('CREDIT,TPS_PAYABLE,5.00,no')));
});

test('hostile customer and product names cannot start a spreadsheet formula', () => {
  const csv = buildCsv('clients', sample('=cmd|\' /C calc\'!A0')) + buildCsv('products', sample('x', '@SUM(1+1)'));
  assert.ok(!/(^|,|\r\n)=cmd/.test(csv));
  assert.ok(!/(^|,|\r\n)@SUM/.test(csv));
  assert.match(csv, /'=cmd/);
  assert.match(csv, /'@SUM/);
});

test('unknown report or malformed input is refused', () => {
  assert.throws(() => buildCsv('secrets', sample()), TypeError);
  assert.throws(() => buildCsv('tax', null), TypeError);
});

async function withServer({ role = 'OWNER' } = {}, run) {
  const calls = [];
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  attachBrowserReports(server, {
    origin: 'https://facturations.example.test', businessId: BUSINESS, now: () => new Date('2026-12-10T15:00:00Z'),
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    reportsStore: { async getReports(v) { calls.push(v); return sample(); } },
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

test('route: CSV is OWNER-only, GET-only, strict query, no-store attachment', async () => {
  await withServer({}, async (base, calls) => {
    const p = '/internal/reports.csv?report=tax&from=2026-10-01&to=2026-12-31&asOf=2026-12-10';
    assert.equal((await request(base, p)).status, 401);
    assert.equal((await request(base, p, { headers: { ...cookie, 'X-Admin-Key': 'k' } })).status, 401);
    assert.equal((await request(base, p, { method: 'POST', headers: cookie })).status, 405);
    assert.equal((await request(base, '/internal/reports.csv', { headers: cookie })).status, 422);
    assert.equal((await request(base, '/internal/reports.csv?report=users', { headers: cookie })).status, 422);
    assert.equal((await request(base, `${p}&evil=1`, { headers: cookie })).status, 422);
    assert.equal((await request(base, '/internal/reports.csv?report=tax&from=junk', { headers: cookie })).status, 422);
    assert.deepEqual(calls, []);
    const ok = await request(base, p, { headers: cookie });
    assert.equal(ok.status, 200);
    assert.match(ok.headers['content-type'], /^text\/csv/);
    assert.match(ok.headers['content-disposition'], /^attachment; filename="facturations-tax-2026-12-31\.csv"$/);
    assert.match(ok.headers['cache-control'], /no-store/);
    assert.equal(ok.headers['x-content-type-options'], 'nosniff');
    assert.ok(ok.body.startsWith('﻿'));
    assert.equal(calls.length, 1);
    const page = await request(base, '/internal/reports?lang=en', { headers: cookie });
    for (const r of REPORTS) assert.ok(page.body.includes(`/internal/reports.csv?report=${r}&amp;`), r);
  });
  await withServer({ role: 'STAFF' }, async (base) => {
    assert.equal((await request(base, '/internal/reports.csv?report=tax', { headers: cookie })).status, 403);
  });
});

test('statements CSV: opening row then dated lines with running balance', () => {
  const csv = buildCsv('statements', sample());
  assert.match(csv, /client,date,type,invoice_number,debit,credit,balance/);
  assert.match(csv, /Client Alpha,2026-10-01,OPENING,,0\.00,0\.00,0\.00/);
  assert.match(csv, /Client Alpha,2026-11-01,INVOICE,F-0001,114\.98,0\.00,114\.98/);
  assert.match(csv, /Client Alpha,2026-11-20,PAYMENT,F-0001,0\.00,50\.00,64\.98/);
});
