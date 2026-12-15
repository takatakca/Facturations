'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { attachBrowserPayLink, csrfFor } = require('../src/browser-pay-link');

const ORIGIN = 'https://facturations.example.test';
const KEYHEX = 'a'.repeat(64);
const INV = '11111111-1111-4111-8111-111111111111';
const TOKEN = 'T'.repeat(43);
const calls = [];

function build({ role = 'OWNER', business = 'tenant-x', checkoutImpl } = {}) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('fallthrough'); });
  attachBrowserPayLink(server, {
    origin: ORIGIN, businessId: 'tenant-x', encryptionKeyHex: KEYHEX,
    staffAuthStore: { getSession: async t => (t === TOKEN ? { id: 'o1', role, businessId: business } : null) },
    registry: { getById: async ({ id }) => { if (id !== INV) { const e = new Error('x'); e.statusCode = 404; throw e; } return { id: INV, officialInvoiceNumber: 'FAC-2026-0001' }; } },
    summaryStore: { getByIssuedInvoice: async () => ({ balanceCents: 114975 }) },
    checkout: { createCheckoutLink: checkoutImpl || (async a => { calls.push(a); return { sessionId: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', amountCents: 114975, currency: 'CAD', livemode: false }; }) },
  });
  return server;
}
async function call(server, { method = 'GET', path, headers = {}, body } = {}) {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    return await new Promise((resolve, reject) => {
      const req = http.request({ port, host: '127.0.0.1', method, path, headers }, res => {
        let d = ''; res.on('data', c => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d, headers: res.headers }));
      });
      req.on('error', reject); if (body) req.write(body); req.end();
    });
  } finally { server.close(); }
}
const cookie = { cookie: `__Host-facturations-session=${TOKEN}` };
const csrfNow = () => { const key = require('node:crypto').createHmac('sha256', Buffer.from(KEYHEX, 'hex')).update('facturations-pay-link-csrf-key-v1').digest(); return csrfFor(key, TOKEN); };
const post = (extra = {}, form) => ({ method: 'POST', path: '/internal/pay-link?lang=fr', body: form ?? new URLSearchParams({ csrf: csrfNow(), intent: 'CREATE', invoice: INV }).toString(),
  headers: { ...cookie, origin: ORIGIN, host: new URL(ORIGIN).host, 'content-type': 'application/x-www-form-urlencoded', ...extra } });

test('GET shows invoice and balance, no charge wording, form with CSRF', async () => {
  const r = await call(build(), { path: `/internal/pay-link?id=${INV}&lang=fr`, headers: cookie });
  assert.equal(r.status, 200);
  assert.match(r.body, /FAC-2026-0001/); assert.match(r.body, /1149\.75/); assert.match(r.body, /ne débite rien/);
  assert.match(r.body, /name="csrf"/);
  assert.equal(r.headers['cache-control'], 'private, no-store');
});

test('POST creates the link and shows it; checkout called once with registry label', async () => {
  calls.length = 0;
  const r = await call(build(), post());
  assert.equal(r.status, 200); assert.match(r.body, /checkout\.stripe\.com\/c\/pay\/cs_test_1/); assert.match(r.body, /ESSAI/);
  assert.deepEqual(calls, [{ issuedInvoiceId: INV, invoiceLabel: 'FAC-2026-0001' }]);
});

test('denials: no session, wrong role, other tenant, admin key, bad CSRF, bad origin, extra field, unknown invoice', async () => {
  const noCall = { checkoutImpl: async () => { throw new Error('must not be called'); } };
  assert.equal((await call(build(noCall), { path: `/internal/pay-link?id=${INV}` })).status, 401);
  assert.equal((await call(build({ ...noCall, role: 'STAFF' }), { path: `/internal/pay-link?id=${INV}`, headers: cookie })).status, 403);
  assert.equal((await call(build({ ...noCall, business: 'other' }), { path: `/internal/pay-link?id=${INV}`, headers: cookie })).status, 401);
  assert.equal((await call(build(noCall), { path: `/internal/pay-link?id=${INV}`, headers: { ...cookie, 'x-admin-key': 'k' } })).status, 401);
  assert.equal((await call(build(noCall), post({}, new URLSearchParams({ csrf: 'x'.repeat(43), intent: 'CREATE', invoice: INV }).toString()))).status, 403);
  assert.equal((await call(build(noCall), post({ origin: 'https://evil.example.test' }))).status, 403);
  assert.equal((await call(build(noCall), post({}, new URLSearchParams({ csrf: csrfNow(), intent: 'CREATE', invoice: INV, amount: '1' }).toString()))).status, 422);
  assert.equal((await call(build(noCall), post({}, new URLSearchParams({ csrf: csrfNow(), intent: 'CREATE', invoice: '22222222-2222-4222-8222-222222222222' }).toString()))).status, 404);
  assert.equal((await call(build(noCall), { path: '/internal/pay-link?id=not-a-uuid', headers: cookie })).status, 422);
});

test('checkout refusal maps to its status and leaks nothing', async () => {
  const r = await call(build({ checkoutImpl: async () => { const e = new Error('INVOICE_NOT_PAYABLE'); e.statusCode = 409; throw e; } }), post());
  assert.equal(r.status, 409); assert.doesNotMatch(r.body, /INVOICE_NOT_PAYABLE/);
  const r2 = await call(build({ checkoutImpl: async () => { throw new Error('boom sk_test_secret'); } }), post());
  assert.equal(r2.status, 503); assert.doesNotMatch(r2.body, /secret/);
});

test('public return page is neutral, GET only, strict query', async () => {
  const ok = await call(build(), { path: '/pay/return?status=success&lang=en' });
  assert.equal(ok.status, 200); assert.match(ok.body, /signed confirmation/); assert.doesNotMatch(ok.body, /paid in full|payment confirmed/i);
  assert.equal((await call(build(), { path: '/pay/return?status=cancel' })).status, 200);
  assert.equal((await call(build(), { path: '/pay/return?status=hack' })).status, 422);
  assert.equal((await call(build(), { path: '/pay/return?status=success&x=1' })).status, 422);
  assert.equal((await call(build(), { method: 'POST', path: '/pay/return?status=success' })).status, 405);
});

test('other paths fall through to the previous handler', async () => {
  assert.equal((await call(build(), { path: '/nope' })).body, 'fallthrough');
});
