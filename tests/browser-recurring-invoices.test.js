'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { attachBrowserRecurringInvoices, renderPage, csrfFor, buildCreate, parseCents } = require('../src/browser-recurring-invoices');
const { previewDraft } = require('../src/draft-preview');

const ORIGIN = 'https://facturations.example.test';
const BUSINESS = 'fictional-recurring-business';
const TOKEN = 'T'.repeat(43);
const OWNER = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = '33333333-3333-4333-8333-333333333333';
const TEMPLATE = '44444444-4444-4444-8444-444444444444';
const KEY_HEX = 'cd'.repeat(32);
const customers = [{ id: CUSTOMER, name: 'Client <b>Test</b>', email: 'client@example.test', address: null }];
const csrfKey = crypto.createHmac('sha256', Buffer.from(KEY_HEX, 'hex')).update('facturations-recurring-csrf-key-v1').digest();
const csrf = csrfFor(csrfKey, TOKEN);

test('parseCents is strict and exact', () => {
  assert.equal(parseCents('12'), 1200);
  assert.equal(parseCents('12.5'), 1250);
  assert.equal(parseCents('0.07'), 7);
  for (const bad of ['', '-1', '1.234', '1,5', '1e3', ' 1', '12345678']) assert.equal(parseCents(bad), null, bad);
});

test('buildCreate yields a payload accepted by previewDraft with only legal TPS/TVQ rates', () => {
  const params = new URLSearchParams({ csrf, intent: 'CREATE', customer: CUSTOMER, frequency: 'MONTHLY', start: '2027-01-15',
    end: '', terms: '30', description: 'Abonnement synthétique', quantity: '2', price: '10.00', taxable: '1', notes: '' });
  const built = buildCreate(params, customers);
  assert.equal(built.customerId, CUSTOMER);
  assert.equal(built.payload.dueDate, '2027-02-14');
  const preview = previewDraft(built.payload);
  assert.equal(preview.subtotalCents, 2000);
  assert.equal(preview.taxTotalCents, 100 + 200);
  assert.deepEqual(preview.taxes.map(t => [t.code, t.rateMilliPercent]), [['TPS', 5000], ['TVQ', 9975]]);
  const untaxed = new URLSearchParams(params); untaxed.delete('taxable');
  assert.deepEqual(buildCreate(untaxed, customers).payload.taxes, []);
  for (const mutate of [p => p.set('customer', '55555555-5555-4555-8555-555555555555'), p => p.set('frequency', 'WEEKLY'),
    p => p.set('price', '1.999'), p => p.set('terms', '999'), p => p.append('surprise', '1'), p => p.append('price', '1')]) {
    const bad = new URLSearchParams(params); mutate(bad);
    assert.throws(() => buildCreate(bad, customers), n => n === 422);
  }
});

test('page escapes data, is trilingual and states that only drafts are produced', () => {
  const templates = [{ id: TEMPLATE, customerName: '<script>x</script>', frequency: 'MONTHLY', startDate: '2027-01-15', endDate: null,
    status: 'CREATED', draftsPlanned: 0, totalCents: 2300, lineCount: 1 }];
  for (const [lang, draftsOnly] of [['fr', /BROUILLONS/], ['en', /DRAFTS/], ['es', /BORRADORES/]]) {
    const html = renderPage({ templates, customers, lang, csrf });
    assert.match(html, draftsOnly);
    assert.match(html, new RegExp(`<html lang="${lang}"`));
    assert.ok(!html.includes('<script>x'));
    assert.ok(!html.includes('<b>Test</b>'));
    assert.match(html, /name="intent" value="CREATE"/);
    assert.match(html, /value="APPROVED"/);
  }
  assert.match(renderPage({ templates: [], customers: [], lang: 'fr', csrf }), /Aucun client/);
  assert.throws(() => renderPage({ templates: [], customers: [], lang: 'de', csrf }), TypeError);
});

async function withServer({ role = 'OWNER', calls = [] } = {}, run) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  attachBrowserRecurringInvoices(server, {
    origin: ORIGIN, businessId: BUSINESS, encryptionKeyHex: KEY_HEX,
    now: () => new Date('2027-02-01T12:00:00Z'),
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    customerDirectory: { async listCustomers() { return { customers }; } },
    recurringStore: {
      async listTemplates() { calls.push('list'); return []; },
      async createTemplate(v) { calls.push(['create', v]); return { id: TEMPLATE }; },
      async recordTemplateEvent(v) { calls.push(['event', v]); return { id: 'e' }; },
      async planDueDrafts(v) { calls.push(['plan', v]); return [{ draftId: 'd1' }, { draftId: 'd2' }]; },
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { return await run(`http://127.0.0.1:${server.address().port}`, calls); } finally { server.close(); }
}

function request(base, path, { method = 'GET', headers = {}, body } = {}) {
  const url = new URL(base + path);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: url.hostname, port: url.port, path: url.pathname + url.search, method, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: { get: name => res.headers[name.toLowerCase()] ?? null } }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const cookie = { Cookie: `__Host-facturations-session=${TOKEN}` };
const post = (base, body, headers = {}, path = '/internal/recurring?lang=en') => request(base, path, {
  method: 'POST',
  headers: { ...cookie, Origin: ORIGIN, Host: new URL(ORIGIN).host, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
  body: body.toString(),
});

test('routes deny unauthenticated, non-OWNER and admin-key access', async () => {
  await withServer({}, async (base, calls) => {
    assert.equal((await request(base, '/internal/recurring')).status, 401);
    assert.equal((await request(base, '/internal/recurring', { headers: { ...cookie, 'X-Admin-Key': 'k' } })).status, 401);
    assert.equal((await request(base, '/internal/recurring?lang=de', { headers: cookie })).status, 422);
    const ok = await request(base, '/internal/recurring?lang=fr', { headers: cookie });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(calls, ['list']);
  });
  await withServer({ role: 'STAFF' }, async (base) => {
    assert.equal((await request(base, '/internal/recurring', { headers: cookie })).status, 403);
  });
});

test('POST needs same origin and CSRF; create, event and plan are strict and draft-only', async () => {
  await withServer({}, async (base, calls) => {
    const create = new URLSearchParams({ csrf, intent: 'CREATE', customer: CUSTOMER, frequency: 'QUARTERLY', start: '2027-01-15',
      end: '', terms: '15', description: 'Service', quantity: '1', price: '99.99', taxable: '1', notes: '' });
    assert.equal((await post(base, create, { Origin: 'https://evil.example.test' })).status, 403);
    const badCsrf = new URLSearchParams(create); badCsrf.set('csrf', 'B'.repeat(43));
    assert.equal((await post(base, badCsrf)).status, 403);
    const extra = new URLSearchParams(create); extra.append('surprise', '1');
    assert.equal((await post(base, extra)).status, 422);
    assert.deepEqual(calls, []);
    assert.equal((await post(base, create)).status, 303);
    assert.equal(calls[0][0], 'create');
    assert.equal(calls[0][1].frequency, 'QUARTERLY');
    assert.equal(calls[0][1].payload.lines[0].unitPriceCents, 9999);

    const approve = new URLSearchParams({ csrf, intent: 'EVENT', tid: TEMPLATE, event: 'APPROVED' });
    assert.equal((await post(base, approve)).status, 303);
    assert.deepEqual([calls[1][0], calls[1][1].eventType], ['event', 'APPROVED']);
    const bogus = new URLSearchParams({ csrf, intent: 'EVENT', tid: TEMPLATE, event: 'CREATED' });
    assert.equal((await post(base, bogus)).status, 422);

    const plan = await post(base, new URLSearchParams({ csrf, intent: 'PLAN' }));
    assert.equal(plan.status, 303);
    assert.match(plan.headers.get('location'), /done=2/);
    assert.equal(calls[2][1].asOf, '2027-02-01');
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'ISSUE' }))).status, 422);
  });
});
