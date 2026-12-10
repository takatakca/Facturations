'use strict';

// Per-route behavioural proof for POST /internal/receipts/review (it had only the happy path):
// each forged request must be refused before the store is touched; the positive control proves the
// harness is able to succeed, so the refusals are meaningful. Synthetic values only; no database.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { attachBrowserExpenseReview, csrfFor } = require('../src/browser-expense-review');
const { createStaffSessionCookie } = require('../src/staff-session-cookie');

const OWNER = '11111111-1111-4111-8111-111111111111';
const RECEIPT = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'A'.repeat(43);
const KEY = 'a'.repeat(64);
const ORIGIN = 'https://facturations.example.test';
const HOST = 'facturations.example.test';
const PATH = '/internal/receipts/review?lang=fr';

async function start(t) {
  const calls = { create: 0, review: 0 };
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  attachBrowserExpenseReview(server, {
    origin: ORIGIN, businessId: 'biz-a', encryptionKeyHex: KEY,
    staffAuthStore: { async getSession() { return { id: OWNER, businessId: 'biz-a', role: 'OWNER' }; } },
    expenseReviewStore: { async listReceipts() { return []; }, async createDraft() { calls.create += 1; }, async recordReview() { calls.review += 1; } },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { calls, url: `http://127.0.0.1:${server.address().port}` };
}
function post(url, { headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const req = http.request(url + PATH, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.end(body);
  });
}
const key = crypto.createHmac('sha256', Buffer.from(KEY, 'hex')).update('facturations-expense-review-csrf-v1').digest();
const goodCsrf = csrfFor(key, TOKEN);
const form = (csrf) => new URLSearchParams({ csrf, intent: 'CREATE_EXPENSE_DRAFT', receiptId: RECEIPT, date: '2026-12-01', vendor: 'Papeterie Exemple',
  subtotal: '100.00', tps: '5.00', tvq: '9.98', total: '114.98' }).toString();
const good = () => ({ Cookie: createStaffSessionCookie(TOKEN), Host: HOST, Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/x-www-form-urlencoded' });

test('positive control: a same-origin POST with a valid CSRF reaches the store', async (t) => {
  const { calls, url } = await start(t);
  assert.equal(await post(url, { headers: good(), body: form(goodCsrf) }), 303);
  assert.equal(calls.create, 1);
});

test('forged POSTs are refused before the store is touched', async (t) => {
  const { calls, url } = await start(t);
  const cases = [
    ['foreign Origin', { ...good(), Origin: 'https://evil.example.test' }, form(goodCsrf), 403],
    ['missing Origin', (() => { const h = good(); delete h.Origin; return h; })(), form(goodCsrf), 403],
    ['foreign Host', { ...good(), Host: 'evil.example.test' }, form(goodCsrf), 403],
    ['cross-site fetch metadata', { ...good(), 'Sec-Fetch-Site': 'cross-site' }, form(goodCsrf), 403],
    ['missing CSRF', good(), form('').replace(/csrf=&/, ''), 403],
    ['wrong CSRF', good(), form('x'.repeat(goodCsrf.length)), 403],
    ['CSRF minted for another session', good(), form(csrfFor(key, 'B'.repeat(43))), 403],
    ['no session cookie', (() => { const h = good(); delete h.Cookie; return h; })(), form(goodCsrf), 401],
    ['X-Admin-Key header', { ...good(), 'X-Admin-Key': 'synthetic' }, form(goodCsrf), 401],
    ['Authorization header', { ...good(), Authorization: 'Bearer synthetic' }, form(goodCsrf), 401],
    ['JSON content type', { ...good(), 'Content-Type': 'application/json' }, form(goodCsrf), 415],
  ];
  for (const [label, headers, body, expected] of cases) assert.equal(await post(url, { headers, body }), expected, label);
  assert.deepEqual(calls, { create: 0, review: 0 });
});
