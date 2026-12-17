'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { attachBrowserQuotes, renderPage, csrfFor, buildCreate } = require('../src/browser-quotes');
const { createQuoteStore, QuoteError } = require('../src/quote-store');

const ORIGIN = 'https://facturations.example.test';
const BUSINESS = 'fictional-quote-business';
const TOKEN = 'T'.repeat(43);
const OWNER = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = '33333333-3333-4333-8333-333333333333';
const QUOTE = '44444444-4444-4444-8444-444444444444';
const KEY_HEX = 'ef'.repeat(32);
const customers = [{ id: CUSTOMER, name: 'Client <b>Test</b>', email: 'client@example.test', address: null }];
const csrfKey = crypto.createHmac('sha256', Buffer.from(KEY_HEX, 'hex')).update('facturations-quotes-csrf-key-v1').digest();
const csrf = csrfFor(csrfKey, TOKEN);

test('buildCreate produces a quote payload with legal taxes only and rejects odd forms', () => {
  const params = new URLSearchParams({ csrf, intent: 'CREATE', customer: CUSTOMER, expires: '2027-03-01', description: 'Projet synthétique',
    quantity: '3', price: '100.00', taxable: '1', notes: '' });
  const built = buildCreate(params, customers, '2027-02-01');
  assert.equal(built.expiresOn, '2027-03-01');
  assert.equal(built.payload.lines[0].unitPriceCents, 10000);
  assert.deepEqual(built.payload.taxes.map(t => [t.code, t.rateMilliPercent]), [['TPS', 5000], ['TVQ', 9975]]);
  for (const mutate of [p => p.set('customer', '55555555-5555-4555-8555-555555555555'), p => p.set('price', '1.999'),
    p => p.set('expires', '01/03/2027'), p => p.append('surprise', '1')]) {
    const bad = new URLSearchParams(params); mutate(bad);
    assert.throws(() => buildCreate(bad, customers, '2027-02-01'), n => n === 422);
  }
});

test('page escapes data, is trilingual and states that nothing is sent to the customer', () => {
  const quotes = [{ id: QUOTE, state: 'DRAFT', expiresOn: '2027-03-01', customerName: '<script>x</script>', totalCents: 1150, description: '<b>d</b>' }];
  for (const [lang, rx] of [['fr', /n’envoie rien au client/], ['en', /sends nothing to the customer/], ['es', /no envía nada al cliente/]]) {
    const html = renderPage({ quotes, customers, lang, csrf });
    assert.match(html, rx);
    assert.ok(!html.includes('<script>x') && !html.includes('<b>d</b>'));
    assert.match(html, /value="APPROVE"/);
  }
  const approved = renderPage({ quotes: [{ ...quotes[0], state: 'INTERNALLY_APPROVED', converted: false }], customers, lang: 'en', csrf });
  assert.ok(!approved.includes('value="APPROVE"'));
  assert.match(approved, /value="CONVERT"/);
  const done = renderPage({ quotes: [{ ...quotes[0], state: 'INTERNALLY_APPROVED', converted: true }], customers, lang: 'en', csrf });
  assert.ok(!done.includes('value="CONVERT"'));
  assert.match(done, /Draft created/);
  assert.match(approved, /value="PREPARE_DELIVERY"/);
  const prepared = renderPage({ quotes: [{ ...quotes[0], state: 'INTERNALLY_APPROVED', converted: false, deliveryPrepared: true }], customers, lang: 'en', csrf });
  assert.ok(!prepared.includes('value="PREPARE_DELIVERY"'));
  assert.match(prepared, /Delivery prepared — not sent/);
  assert.ok(!/value="(SEND|ACCEPT|ISSUE)"/.test(prepared));
  assert.match(renderPage({ quotes: [], customers, lang: 'en', csrf, error: 'expired' }), /role="alert">This quote has expired/);
  assert.throws(() => renderPage({ quotes: [], customers, lang: 'en', csrf, error: '<x>' }), TypeError);
  assert.throws(() => renderPage({ quotes: [], customers: [], lang: 'de', csrf }), TypeError);
});

async function withServer({ role = 'OWNER', calls = [], conversionError } = {}, run) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  attachBrowserQuotes(server, {
    origin: ORIGIN, businessId: BUSINESS, encryptionKeyHex: KEY_HEX, now: () => new Date('2027-02-01T12:00:00Z'),
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    customerDirectory: { async listCustomers() { return { customers }; } },
    quoteStore: {
      async listQuotes() { calls.push('list'); return []; },
      async createQuote(v) { calls.push(['create', v]); return { id: QUOTE }; },
      async approveInternally(v) { calls.push(['approve', v]); return { id: QUOTE }; },
      async convertToDraft(v) { calls.push(['convert', v]); if (conversionError) throw conversionError; return { draftId: 'd' }; },
      async prepareDelivery(v) { calls.push(['prepare', v]); return { prepared: true, sent: false }; },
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
      let html = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { html += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, html, headers: { get: n => res.headers[n.toLowerCase()] ?? null } }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const cookie = { Cookie: `__Host-facturations-session=${TOKEN}` };
const post = (base, body, headers = {}, lang = 'en') => request(base, '/internal/quotes?lang=' + lang, {
  method: 'POST',
  headers: { ...cookie, Origin: ORIGIN, Host: new URL(ORIGIN).host, 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
  body: body.toString(),
});

test('routes deny unauthenticated and non-OWNER access', async () => {
  await withServer({}, async (base, calls) => {
    assert.equal((await request(base, '/internal/quotes')).status, 401);
    assert.equal((await request(base, '/internal/quotes', { headers: { ...cookie, 'X-Admin-Key': 'k' } })).status, 401);
    assert.equal((await request(base, '/internal/quotes?lang=de', { headers: cookie })).status, 422);
    assert.equal((await request(base, '/internal/quotes?lang=fr', { headers: cookie })).status, 200);
    assert.deepEqual(calls, ['list']);
  });
  await withServer({ role: 'STAFF' }, async (base) => {
    assert.equal((await request(base, '/internal/quotes', { headers: cookie })).status, 403);
  });
});

test('POST needs same origin and CSRF; create and approve are strict', async () => {
  await withServer({}, async (base, calls) => {
    const create = new URLSearchParams({ csrf, intent: 'CREATE', customer: CUSTOMER, expires: '2027-03-01', description: 'Service',
      quantity: '1', price: '50', taxable: '1', notes: '' });
    assert.equal((await post(base, create, { Origin: 'https://evil.example.test' })).status, 403);
    const badCsrf = new URLSearchParams(create); badCsrf.set('csrf', 'B'.repeat(43));
    assert.equal((await post(base, badCsrf)).status, 403);
    assert.deepEqual(calls, []);
    assert.equal((await post(base, create)).status, 303);
    assert.equal(calls[0][1].payload.invoiceDate, '2027-02-01');
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'APPROVE', qid: QUOTE }))).status, 303);
    assert.equal(calls[1][1].quoteId, QUOTE);
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'APPROVE', qid: QUOTE, extra: '1' }))).status, 422);
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'CONVERT', qid: QUOTE }))).status, 303);
    assert.equal(calls[2][0], 'convert');
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'CONVERT', qid: QUOTE, extra: '1' }))).status, 422);
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'PREPARE_DELIVERY', qid: QUOTE }))).status, 303);
    assert.equal(calls[3][0], 'prepare');
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'PREPARE_DELIVERY', qid: QUOTE, to: 'x@example.test' }))).status, 422);
    for (const intent of ['SEND', 'ACCEPT', 'ISSUE']) {
      assert.equal((await post(base, new URLSearchParams({ csrf, intent, qid: QUOTE }))).status, 422);
    }
  });
});

test('a draft mismatch has a separate translated alert and never approves or prepares delivery', async () => {
  const conversionError = new QuoteError('QUOTE_DRAFT_MISMATCH', 409);
  conversionError.message = 'private-detail';
  await withServer({ conversionError }, async (base, calls) => {
    for (const [lang, reason] of [['fr', 'Le brouillon de facture ne correspond pas au devis.'],
      ['en', 'The invoice draft does not match the quote.'], ['es', 'El borrador de factura no coincide con el presupuesto.']]) {
      const response = await post(base, new URLSearchParams({ csrf, intent: 'CONVERT', qid: QUOTE }), {}, lang);
      assert.equal(response.status, 303);
      assert.equal(response.headers.get('location'), '/internal/quotes?lang=' + lang + '&err=draft');
      const page = await request(base, response.headers.get('location'), { headers: cookie });
      assert.equal(page.status, 200);
      assert.ok(page.html.includes('role="alert">' + reason));
      assert.doesNotMatch(page.html, /QUOTE_DRAFT_MISMATCH|private-detail/);
    }
    assert.deepEqual(calls.map(call => typeof call === 'string' ? call : call[0]), ['convert', 'list', 'convert', 'list', 'convert', 'list']);
  });
  for (const [error, key] of [[new QuoteError('SNAPSHOT_INTEGRITY', 503), 'integrity'], [null, null]]) {
    await withServer({ conversionError: error }, async base => {
      const response = await post(base, new URLSearchParams({ csrf, intent: 'CONVERT', qid: QUOTE }));
      assert.equal(response.headers.get('location'), '/internal/quotes?lang=en' + (key ? '&err=' + key : ''));
    });
  }
});

const databaseUrl = process.env.FACTURATIONS_TEST_DATABASE_URL;
test('PostgreSQL: quotes are immutable, OWNER-only, tenant-scoped and approve once', { skip: !databaseUrl }, async () => {
  const { Pool } = require('pg');
  const { createStaffAuthStore } = require('../src/staff-auth-store');
  const { createDraftStore } = require('../src/draft-store');
  assert.equal(new URL(databaseUrl).pathname, '/facturations_test');
  const pool = new Pool({ connectionString: databaseUrl });
  const businessId = 'quote-test-' + crypto.randomUUID();
  const staff = createStaffAuthStore({ pool, businessId });
  const draftStore = createDraftStore({ pool, businessId });
  const store = createQuoteStore({ pool, businessId, draftStore, now: () => new Date('2027-02-01T12:00:00Z') });
  const payload = { currency: 'CAD', customer: { name: 'Client Synthetic', email: 'quote-client@example.test', address: null },
    invoiceDate: '2027-02-01', dueDate: '2027-02-01', notes: null,
    lines: [{ description: 'Service', quantity: 2, unitPriceCents: 5000, discountCents: 0, taxable: true }],
    taxes: [{ code: 'TPS', label: 'TPS', rateMilliPercent: 5000 }, { code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 }] };
  try {
    const owner = await staff.createPendingStaff({ email: 'owner@example.test', password: 'fictional-strong-password-2026', role: 'OWNER' });
    await pool.query('UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2', [businessId, owner.id]);
    const session = await staff.authenticate({ email: 'owner@example.test', password: 'fictional-strong-password-2026' });
    const access = { sessionToken: session.token, ownerId: owner.id };
    const source = await draftStore.createDraft(payload, 'quote-test-source');
    const customerId = (await pool.query('SELECT customer_id FROM invoice_drafts WHERE business_id=$1 AND id=$2', [businessId, source.id])).rows[0].customer_id;
    await assert.rejects(store.createQuote({ ...access, customerId, expiresOn: '2027-01-01', payload }), { code: 'EXPIRY_BEFORE_QUOTE_DATE' });
    const quote = await store.createQuote({ ...access, customerId, expiresOn: '2027-03-01', payload });
    assert.equal(quote.state, 'DRAFT');
    assert.equal(quote.delivered, false);
    let listed = await store.listQuotes(access);
    assert.deepEqual([listed.length, listed[0].state, listed[0].totalCents], [1, 'DRAFT', 11498]);
    const [a, b] = await Promise.allSettled([store.approveInternally({ ...access, quoteId: quote.id }), store.approveInternally({ ...access, quoteId: quote.id })]);
    assert.equal([a, b].filter(r => r.status === 'fulfilled').length, 1);
    assert.ok([a, b].some(r => r.status === 'rejected' && r.reason.code === 'INVALID_TRANSITION'));
    listed = await store.listQuotes(access);
    assert.equal(listed[0].state, 'INTERNALLY_APPROVED');
    // Conversion: only an approved quote, once, into a DRAFT invoice; nothing is issued or emailed.
    const second = await store.createQuote({ ...access, customerId, expiresOn: '2027-03-01', payload });
    await assert.rejects(store.convertToDraft({ ...access, quoteId: second.id }), { code: 'QUOTE_NOT_APPROVED' });
    // Abort after the real link was inserted. The draft, audit and link must roll back together.
    const rollbackStore = createQuoteStore({ pool, businessId, now: () => new Date('2027-02-01T12:00:00Z'),
      draftStore: { createLinkedDraft: (input, key, link) => draftStore.createLinkedDraft(input, key, async (client, row) => {
        await link(client, row);
        throw new Error('synthetic pre-commit failure');
      }) } });
    await assert.rejects(rollbackStore.convertToDraft({ ...access, quoteId: quote.id }), /synthetic pre-commit failure/);
    const counts = (await pool.query(`SELECT
      (SELECT count(*)::int FROM facturations_quote_conversions WHERE business_id=$1) conversions,
      (SELECT count(*)::int FROM invoice_drafts WHERE business_id=$1) drafts,
      (SELECT count(*)::int FROM invoice_audit_events WHERE business_id=$1) audits`, [businessId])).rows[0];
    assert.deepEqual(counts, { conversions: 0, drafts: 1, audits: 1 }); // Only the original fixture remains.
    const simultaneous = await Promise.all([1, 2].map(() => store.convertToDraft({ ...access, quoteId: quote.id })));
    assert.deepEqual(simultaneous.map(row => row.alreadyConverted).sort(), [false, true]);
    const converted = simultaneous[0];
    assert.deepEqual([converted.status, converted.issued, converted.emailed], ['DRAFT', false, false]);
    assert.equal(simultaneous[1].draftId, converted.draftId);
    const nextDay = createQuoteStore({ pool, businessId, draftStore, now: () => new Date('2027-02-02T12:00:00Z') });
    const replay = await nextDay.convertToDraft({ ...access, quoteId: quote.id });
    assert.deepEqual([replay.draftId, replay.alreadyConverted], [converted.draftId, true]);
    assert.equal((await pool.query('SELECT count(*)::int n FROM facturations_quote_conversions WHERE business_id=$1', [businessId])).rows[0].n, 1);
    assert.equal((await pool.query('SELECT count(*)::int n FROM invoice_drafts WHERE business_id=$1 AND id=$2', [businessId, converted.draftId])).rows[0].n, 1);
    assert.equal((await pool.query('SELECT count(*)::int n FROM facturations_issued_invoices WHERE business_id=$1', [businessId])).rows[0].n, 0);
    listed = await store.listQuotes(access);
    assert.equal(listed.find(q => q.id === quote.id).converted, true);
    assert.equal(listed.find(q => q.id === quote.id).state, 'INTERNALLY_APPROVED');
    await assert.rejects(pool.query('DELETE FROM facturations_quote_conversions WHERE business_id=$1', [businessId]), /immutable/);
    // Delivery DRAFT: recorded once, never sent, no state change, refused for unapproved/expired quotes.
    await assert.rejects(store.prepareDelivery({ ...access, quoteId: second.id }), { code: 'QUOTE_NOT_APPROVED' });
    const [p1, p2] = await Promise.all([store.prepareDelivery({ ...access, quoteId: quote.id }), store.prepareDelivery({ ...access, quoteId: quote.id })]);
    assert.deepEqual([p1.prepared, p1.sent, p2.sent, p1.quoteState], [true, false, false, 'INTERNALLY_APPROVED']);
    assert.equal((await pool.query('SELECT count(*)::int n FROM facturations_quote_delivery_drafts WHERE business_id=$1', [businessId])).rows[0].n, 1);
    assert.equal((await store.listQuotes(access)).find(q => q.id === quote.id).deliveryPrepared, true);
    assert.equal((await store.listQuotes(access)).find(q => q.id === quote.id).state, 'INTERNALLY_APPROVED');
    await assert.rejects(pool.query('UPDATE facturations_quote_delivery_drafts SET snapshot_hash=snapshot_hash WHERE business_id=$1', [businessId]), /immutable/);
    await assert.rejects(pool.query('DELETE FROM facturations_quote_delivery_drafts WHERE business_id=$1', [businessId]), /immutable/);
    await assert.rejects(createQuoteStore({ pool, businessId: businessId + '-other' }).prepareDelivery({ ...access, quoteId: quote.id }), QuoteError);
    const lateQuote = await store.createQuote({ ...access, customerId, expiresOn: '2027-03-01', payload });
    await store.approveInternally({ ...access, quoteId: lateQuote.id });
    await assert.rejects(createQuoteStore({ pool, businessId, draftStore, now: () => new Date('2027-04-01T00:00:00Z') }).prepareDelivery({ ...access, quoteId: lateQuote.id }), { code: 'QUOTE_EXPIRED' });
    const pastDue = createQuoteStore({ pool, businessId, draftStore, now: () => new Date('2027-04-01T00:00:00Z') });
    await assert.rejects(pastDue.approveInternally({ ...access, quoteId: second.id }), { code: 'QUOTE_EXPIRED' });
    // The old two-transaction writer could leave a committed draft without its quote link.
    const oldKey = id => 'quote_' + crypto.createHash('sha256').update(`${businessId}:quote:${id}:rev:1`).digest('hex').slice(0, 56);
    const legacyQuote = await store.createQuote({ ...access, customerId, expiresOn: '2027-03-01', payload });
    await store.approveInternally({ ...access, quoteId: legacyQuote.id });
    const legacyDraft = await draftStore.createDraft(payload, oldKey(legacyQuote.id));
    const recovered = await nextDay.convertToDraft({ ...access, quoteId: legacyQuote.id });
    assert.deepEqual([recovered.draftId, recovered.alreadyConverted], [legacyDraft.id, false]);
    // A next-day request can read before yesterday's conversion commits, then hit a different draft hash.
    const midnightQuote = await store.createQuote({ ...access, customerId, expiresOn: '2027-03-01', payload });
    await store.approveInternally({ ...access, quoteId: midnightQuote.id });
    let firstResult;
    const midnightStore = createQuoteStore({ pool, businessId, now: () => new Date('2027-02-02T00:00:01Z'),
      draftStore: { async createLinkedDraft(...args) {
        firstResult = await store.convertToDraft({ ...access, quoteId: midnightQuote.id });
        return draftStore.createLinkedDraft(...args);
      } } });
    const lateResult = await midnightStore.convertToDraft({ ...access, quoteId: midnightQuote.id });
    assert.deepEqual([lateResult.draftId, lateResult.alreadyConverted], [firstResult.draftId, true]);
    const mismatchedQuote = await store.createQuote({ ...access, customerId, expiresOn: '2027-03-01', payload });
    await store.approveInternally({ ...access, quoteId: mismatchedQuote.id });
    await draftStore.createDraft({ ...payload, notes: 'Unrelated draft' }, oldKey(mismatchedQuote.id));
    await assert.rejects(nextDay.convertToDraft({ ...access, quoteId: mismatchedQuote.id }), { code: 'QUOTE_DRAFT_MISMATCH' });
    assert.equal((await pool.query('SELECT id FROM facturations_quote_conversions WHERE business_id=$1 AND quote_id=$2',
      [businessId, mismatchedQuote.id])).rowCount, 0);
    await assert.rejects(pool.query('UPDATE facturations_quotes SET expires_on=expires_on WHERE business_id=$1', [businessId]), /immutable/);
    await assert.rejects(pool.query('DELETE FROM facturations_quote_events WHERE business_id=$1', [businessId]), /immutable/);
    const other = createQuoteStore({ pool, businessId: businessId + '-other' });
    await assert.rejects(other.listQuotes(access), { code: 'OWNER_AUTH_REQUIRED' });
    await assert.rejects(other.approveInternally({ ...access, quoteId: quote.id }), QuoteError);
    await staff.revokeSession(session.token);
    await assert.rejects(store.listQuotes(access), { code: 'OWNER_AUTH_REQUIRED' });
  } finally { await pool.end(); }
});
