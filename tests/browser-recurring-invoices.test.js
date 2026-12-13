'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { attachBrowserRecurringInvoices, renderPage, csrfFor, buildCreate, parseCents } = require('../src/browser-recurring-invoices');
const { RecurringInvoiceError } = require('../src/recurring-invoice-store');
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

function createDates(start, end = '', terms = '0') {
  return buildCreate(new URLSearchParams({ csrf, intent: 'CREATE', customer: CUSTOMER,
    frequency: 'MONTHLY', start, end, terms, description: 'Service', quantity: '1', price: '10.00' }), customers);
}

test('buildCreate rejects impossible calendar dates and reversed periods with 422', () => {
  for (const [start, end] of [
    ['2026-13-01', ''], ['2026-02-29', ''], ['2026-04-31', ''],
    ['2026-01-01', '2026-02-29'], ['2026-01-01', '2026-13-01'], ['2026-01-01', '2025-12-31'],
  ]) {
    assert.throws(() => createDates(start, end), error => error === 422, start + ' / ' + end);
  }
});

test('buildCreate rejects terms that push the due date past year 9999', () => {
  assert.throws(() => createDates('9999-12-31', '', '1'), error => error === 422);
});

test('buildCreate supports leap days, inclusive end dates and the last four-digit due date', () => {
  assert.equal(createDates('2028-02-28', '2028-02-29', '1').payload.dueDate, '2028-02-29');
  assert.equal(createDates('2028-02-29', '2028-02-29', '1').payload.dueDate, '2028-03-01');
  assert.equal(createDates('9999-12-30', '', '1').payload.dueDate, '9999-12-31');
  assert.equal(createDates('9999-12-31').payload.dueDate, '9999-12-31');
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

async function withServer({ role = 'OWNER', calls = [], now = () => new Date('2027-02-01T12:00:00Z'), plan } = {}, run) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end('previous'); });
  attachBrowserRecurringInvoices(server, {
    origin: ORIGIN, businessId: BUSINESS, encryptionKeyHex: KEY_HEX,
    now,
    staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role } : null; } },
    customerDirectory: { async listCustomers() { return { customers }; } },
    recurringStore: {
      async listTemplates() { calls.push('list'); return []; },
      async createTemplate(v) { calls.push(['create', v]); return { id: TEMPLATE }; },
      async recordTemplateEvent(v) { calls.push(['event', v]); return { id: 'e' }; },
      async planDueDrafts(v) { calls.push(['plan', v]); return plan ? plan(v) : [{ draftId: 'd1' }, { draftId: 'd2' }]; },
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
      res.on('end', () => resolve({ status: res.statusCode, html, headers: { get: name => res.headers[name.toLowerCase()] ?? null } }));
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


test('manual PLAN uses the Toronto calendar day across winter, summer and both clock changes', async () => {
  let instant;
  await withServer({ now: () => new Date(instant) }, async (base, calls) => {
    const params = new URLSearchParams({ csrf, intent: 'PLAN' });
    for (const [utc, day] of [
      ['2027-01-01T04:59:59Z', '2026-12-31'], ['2027-01-01T05:00:00Z', '2027-01-01'],
      ['2027-03-14T06:59:59Z', '2027-03-14'], ['2027-03-14T07:00:00Z', '2027-03-14'],
      ['2027-07-01T03:59:59Z', '2027-06-30'], ['2027-07-01T04:00:00Z', '2027-07-01'],
      ['2027-11-07T05:30:00Z', '2027-11-07'], ['2027-11-07T06:30:00Z', '2027-11-07'],
      ['2027-11-08T04:59:59Z', '2027-11-07'], ['2027-11-08T05:00:00Z', '2027-11-08'],
    ]) {
      instant = utc;
      assert.equal((await post(base, params)).status, 303);
      assert.deepEqual(calls.pop(), ['plan', { sessionToken: TOKEN, ownerId: OWNER, asOf: day }], utc);
    }
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'PLAN', asOf: '2030-01-01' }))).status, 422);
    assert.deepEqual(calls, []);
  });
});

test('PLAN reports occurrences, including replays, without claiming new drafts or clipping large counts', async () => {
  let count = 1;
  await withServer({ plan: () => Array(count).fill({ draftId: 'replayed' }) }, async base => {
    for (const [lang, label, empty] of [
      ['fr', 'Échéances traitées', 'Aucune échéance à traiter.'],
      ['en', 'Occurrences processed', 'No occurrences to process.'],
      ['es', 'Vencimientos procesados', 'No hay vencimientos que procesar.'],
    ]) {
      for (count of [1, 1, 0, 12000, 12120]) {
        const response = await post(base, new URLSearchParams({ csrf, intent: 'PLAN' }), {}, '/internal/recurring?lang=' + lang);
        const location = response.headers.get('location');
        assert.equal(location, '/internal/recurring?lang=' + lang + '&done=' + count);
        const page = await request(base, location, { headers: cookie });
        assert.equal(page.status, 200);
        assert.ok(page.html.includes('role="status">' + (count ? label + ' (' + count + ')' : empty) + '</p>'));
        assert.doesNotMatch(page.html, /role="alert"/);
      }
    }
  });
});

test('PLAN distinguishes customer, draft and integrity errors, with a warning about partial runs', async () => {
  let failure;
  await withServer({ plan() { throw failure; } }, async (base, calls) => {
    for (const [lang, warning, reasons] of [
      ['fr', 'D’autres modèles ont pu être traités.', ['client du modèle', 'brouillon existant', 'intégrité du modèle']],
      ['en', 'Other templates may have been processed.', ['customer on the template', 'existing draft', 'template integrity']],
      ['es', 'Es posible que se hayan procesado otras plantillas.', ['cliente de la plantilla', 'borrador existente', 'integridad de la plantilla']],
    ]) {
      for (const [index, code, status, key] of [
        [0, 'RECURRING_CUSTOMER_MISMATCH', 409, 'customer'],
        [1, 'RECURRING_DRAFT_MISMATCH', 409, 'draft'],
        [2, 'SNAPSHOT_INTEGRITY', 503, 'integrity'],
      ]) {
        failure = new RecurringInvoiceError(code, status);
        failure.message = 'private-detail';
        const response = await post(base, new URLSearchParams({ csrf, intent: 'PLAN' }), {}, '/internal/recurring?lang=' + lang);
        assert.equal(response.status, 303);
        const location = response.headers.get('location');
        assert.equal(location, '/internal/recurring?lang=' + lang + '&err=' + key);
        const page = await request(base, location, { headers: cookie });
        const alert = page.html.match(/role="alert">([^<]+)/)?.[1];
        assert.ok(alert?.includes(warning) && alert.toLowerCase().includes(reasons[index]));
        assert.doesNotMatch(page.html, /role="status"|private-detail|RECURRING_|SNAPSHOT_INTEGRITY/);
      }
    }
    failure = new RecurringInvoiceError('OTHER_CONFLICT', 409);
    assert.equal((await post(base, new URLSearchParams({ csrf, intent: 'PLAN' }))).status, 409);
    for (const query of ['err=unknown', 'err=draft&done=2', 'err=draft&err=customer', 'done=4294967296', 'done=-1', 'done=01']) {
      assert.equal((await request(base, '/internal/recurring?' + query, { headers: cookie })).status, 422);
    }
    assert.ok(calls.every(call => call === 'list' || call[0] === 'plan'));
  });
});

test('invalid calendar dates return 422 without creating a template', async () => {
  await withServer({}, async (base, calls) => {
    for (const start of ['2026-13-01', '2026-02-29', '9999-12-31']) {
      const create = new URLSearchParams({ csrf, intent: 'CREATE', customer: CUSTOMER,
        frequency: 'MONTHLY', start, terms: '1', description: 'Service', quantity: '1', price: '10.00' });
      assert.equal((await post(base, create)).status, 422);
    }
    assert.deepEqual(calls, []);
  });
});
