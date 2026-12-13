'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const vm = require('node:vm');
const { attachBrowserExpenseReview, renderPage } = require('../src/browser-expense-review');
const { ExpenseReviewStoreError } = require('../src/expense-review-store');
const { createStaffSessionCookie } = require('../src/staff-session-cookie');

const receiptId = '11111111-1111-4111-8111-111111111111';
const draftId = '22222222-2222-4222-8222-222222222222';
const ownerId = '33333333-3333-4333-8333-333333333333';
const sessionToken = 'T'.repeat(43);
const rejected = {
  id: receiptId, draft_id: draftId, review_decision: 'REJECTED',
  vendor: 'Papier "A" <Test>', expense_date: '2026-12-01',
  subtotal_cents: '105', tps_cents: '5', tvq_cents: '10', total_cents: '120',
};

async function fixture(t, uploadEnabled = true, { role = 'OWNER', businessId = 'biz-a', receiptSummary } = {}) {
  const calls = [];
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  attachBrowserExpenseReview(server, {
    origin: 'https://example.test', businessId: 'biz-a', encryptionKeyHex: 'a'.repeat(64), uploadEnabled,
    staffAuthStore: { async getSession() { return { role, id: ownerId, businessId }; } },
    expenseReviewStore: {
      receiptSummary,
      async listReceipts() { return [rejected]; },
      async createDraft(input) {
        calls.push(input);
        if (input.previousDraftId !== draftId) throw new ExpenseReviewStoreError('STALE_EXPENSE_DRAFT', 409);
      },
      async recordReview() { assert.fail('correction must not approve a draft'); },
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const request = (path, body) => new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: server.address().port, path, method: body ? 'POST' : 'GET',
      headers: {
        Host: 'example.test', Origin: 'https://example.test', Cookie: createStaffSessionCookie(sessionToken),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body?.toString());
  });
  return { calls, request };
}

const summary = { unmatchedDebits: 123, unreviewedReceipts: 104, duplicateGroups: 0, multipleApprovals: 2 };

test('OWNER sees business-wide counts and the limits of the review in all three languages', async t => {
  const reads = [];
  const { request, calls } = await fixture(t, false, {
    async receiptSummary(access) { reads.push(access); return { ...summary, extra: 'private-detail' }; },
  });
  for (const [lang, labels, warning, criteria] of [
    ['fr', ['Débits bancaires non rapprochés', 'Reçus à traiter', 'Groupes de doublons possibles', 'Reçus approuvés plusieurs fois'],
      /ne prouve pas.*manque/, /fournisseur.*date.*devise.*total/],
    ['en', ['Unmatched bank debits', 'Receipts awaiting review', 'Possible duplicate groups', 'Receipts approved more than once'],
      /does not prove.*missing/, /vendor.*date.*currency.*total/],
    ['es', ['Débitos bancarios sin conciliar', 'Recibos pendientes de revisión', 'Grupos de posibles duplicados', 'Recibos aprobados más de una vez'],
      /no demuestra.*falte/, /proveedor.*fecha.*moneda.*total/],
  ]) {
    const page = await request('/internal/receipts/review?lang=' + lang);
    assert.equal(page.status, 200);
    assert.equal(page.headers['cache-control'], 'private, no-store');
    const panel = page.text.match(/<section [^>]*aria-labelledby="receipt-summary-title"[^>]*>(.*?)<\/section>/s)?.[1];
    assert.ok(panel?.includes('<h2 id="receipt-summary-title">'));
    assert.deepEqual([...panel.matchAll(/<dt>([^<]+)<\/dt><dd>(\d+)<\/dd>/g)].map(m => [m[1], Number(m[2])]),
      labels.map((label, i) => [label, Object.values(summary)[i]]));
    assert.match(panel, warning);
    assert.match(panel, criteria);
    assert.doesNotMatch(panel, /<form|<button|Papier/);
    assert.ok(!page.text.includes(sessionToken) && !page.text.includes('private-detail'));
  }
  assert.deepEqual(reads, Array(3).fill({ ownerId, sessionToken }));
  assert.equal(calls.length, 0);
});

test('STAFF and owners from another business cannot read the summary or receipt details', async t => {
  let reads = 0;
  for (const [role, businessId, status] of [['STAFF', 'biz-a', 403], ['OWNER', 'biz-b', 401]]) {
    const { request } = await fixture(t, true, {
      role, businessId, async receiptSummary() { reads++; return summary; },
    });
    const page = await request('/internal/receipts/review');
    assert.equal(page.status, status);
    assert.doesNotMatch(page.text, /receipt-summary|123|Papier/);
  }
  assert.equal(reads, 0);
});

test('missing summary support hides the panel, invalid counts and revoked access never leak data', async t => {
  const path = '/internal/receipts/review';
  const legacy = await fixture(t);
  const page = await legacy.request(path);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, /id="receipt-summary"/);
  for (const invalid of [undefined, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '<img src=x>']) {
    const { request } = await fixture(t, true, {
      async receiptSummary() { return { ...summary, multipleApprovals: invalid }; },
    });
    const failed = await request(path);
    assert.equal(failed.status, 503);
    assert.doesNotMatch(failed.text, /receipt-summary|<img|Papier/);
  }
  const revoked = await fixture(t, true, {
    async receiptSummary() { throw new ExpenseReviewStoreError('private-detail', 403); },
  });
  const denied = await revoked.request(path);
  assert.equal(denied.status, 403);
  assert.doesNotMatch(denied.text, /receipt-summary|private-detail|Papier/);
});

test('rejected drafts can be corrected without modifying the original or accepting a stale form', async t => {
  const { calls, request } = await fixture(t);
  const path = '/internal/receipts/review?lang=fr';
  const page = await request(path);
  assert.equal(page.status, 200);
  assert.match(page.text, /Corriger le brouillon/);
  assert.doesNotMatch(page.text, /REVIEW_EXPENSE/);
  const inputs = new URLSearchParams();
  for (const [, name, value] of page.text.matchAll(/<input [^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) {
    inputs.set(name, value);
  }
  assert.equal(inputs.get('previousDraftId'), draftId);
  assert.equal(inputs.get('vendor'), 'Papier &quot;A&quot; &lt;Test&gt;');
  inputs.set('vendor', 'Papier corrigé');
  assert.equal((await request(path, inputs)).status, 303);
  assert.deepEqual(calls[0], {
    sessionToken, ownerId, receiptId, previousDraftId: draftId,
    fields: { date: rejected.expense_date, vendor: 'Papier corrigé', currency: 'CAD', subtotalCents: 105,
      taxes: [{ code: 'TPS', cents: 5 }, { code: 'TVQ', cents: 10 }], totalCents: 120 },
  });
  inputs.set('previousDraftId', '44444444-4444-4444-8444-444444444444');
  for (const [lang, link] of [['fr', 'Actualiser la liste'], ['en', 'Refresh the receipt'], ['es', 'Actualizar la lista']]) {
    const stale = await request('/internal/receipts/review?lang=' + lang, inputs);
    assert.equal(stale.status, 409);
    assert.ok(stale.text.includes('href="/internal/receipts/review?lang=' + lang + '">' + link));
    assert.doesNotMatch(stale.text, /STALE_EXPENSE_DRAFT|Papier/);
  }
  inputs.append('previousDraftId', draftId);
  assert.equal((await request(path, inputs)).status, 422);
  inputs.set('previousDraftId', draftId);
  inputs.set('csrf', 'é'.repeat(43));
  assert.equal((await request(path, inputs)).status, 403);
  assert.equal(calls.length, 4);
});

test('only a rejection opens a replacement form, with an explicit link to the last draft', () => {
  const page = row => renderPage({ rows: [row], lang: 'en', csrf: 'C'.repeat(43) });
  for (const decision of [null, 'APPROVED_FOR_ENTRY_REVIEW']) {
    assert.doesNotMatch(page({ ...rejected, review_decision: decision }), /CREATE_EXPENSE_DRAFT|previousDraftId/);
  }
  assert.match(page({ id: receiptId }), /CREATE_EXPENSE_DRAFT/);
  assert.doesNotMatch(page({ id: receiptId }), /previousDraftId/);
  assert.match(page({ ...rejected, tps_cents: '0' }), /name="tps"[^>]*value="0\.00"/);
  for (const decision of [null, 'REJECTED']) {
    const legacy = page({ ...rejected, review_decision: decision, prior_approval: true });
    assert.match(legacy, /earlier version/);
    assert.doesNotMatch(legacy, /CREATE_EXPENSE_DRAFT|REVIEW_EXPENSE/);
  }
});

test('upload requires local API access only with an enabled vault', async t => {
  for (const enabled of [false, true]) {
    const { request } = await fixture(t, enabled);
    const page = await request('/internal/receipts/review');
    const policy = page.headers['content-security-policy'].split(';').map(s => s.trim());
    assert.ok(policy.includes("default-src 'none'"));
    assert.deepEqual(policy.filter(d => d.startsWith('connect-src')), enabled ? ["connect-src 'self'"] : []);
    assert.equal((await request('/internal/receipts/upload.js')).status, enabled ? 200 : 404);
  }
});

// Run the same script served to OWNER, without real files, a vault or a browser.
async function upload(script, lang, status, duplicate) {
  const calls = [];
  const file = { type: 'image/png', name: 'reçu–hôtel.png', size: 150 };
  const input = { files: [file], value: file.name };
  let submit;
  const elements = {
    'receipt-upload': {
      elements: { receipt: input },
      addEventListener(event, handler) { if (event === 'submit') submit = handler; },
    },
    'upload-status': {},
    'receipt-refresh': { hidden: true },
    'receipt-empty': { hidden: false },
    'receipt-summary': { hidden: false },
    'receipt-submit': { disabled: true },
  };
  vm.runInNewContext(script, {
    document: { documentElement: { lang }, getElementById(id) { return elements[id]; } },
    async fetch(path, options) {
      calls.push({ path, options, locked: input.disabled });
      const meta = { csrf: 'synthetic', mimeTypes: ['image/png'], maxBytes: 1024 };
      const result = { id: receiptId, status: 'REVIEW_REQUIRED', duplicate, accountingPosted: false,
        customerMessageSent: false, paymentTriggered: false };
      return { ok: true, status, json: async () => options.method === 'POST' ? result : meta };
    },
  }, { timeout: 1000 });
  await submit({ preventDefault() {} });
  assert.deepEqual(calls.map(c => c.path), ['/internal/receipts', '/internal/receipts']);
  assert.equal(calls[1].options.headers['X-CSRF-Token'], 'synthetic');
  assert.equal(calls[1].options.headers['X-Receipt-Filename'], 're_u_h_tel.png');
  assert.ok(calls.every(c => c.locked));
  assert.equal(input.disabled, false);
  assert.equal(elements['receipt-empty'].hidden, !elements['receipt-refresh'].hidden);
  assert.equal(elements['receipt-summary'].hidden, !elements['receipt-refresh'].hidden);
  assert.equal(input.value, elements['receipt-refresh'].hidden ? file.name : '');
  assert.equal(calls[1].options.body, file);
  assert.equal(elements['receipt-submit'].disabled, false);
  return { message: elements['upload-status'].textContent, refresh: !elements['receipt-refresh'].hidden };
}

test('receipt creation and identical file uploads have distinct statuses in all three languages', async t => {
  const { request } = await fixture(t);
  const script = (await request('/internal/receipts/upload.js')).text;
  for (const [lang, title, created, existing, failure] of [
    ['fr', 'Téléverser un reçu', /Reçu enregistré/, /déjà enregistré/, /impossible/],
    ['en', 'Upload receipt', /Receipt saved/, /already saved/, /unavailable/],
    ['es', 'Subir recibo', /Recibo guardado/, /ya está guardado/, /No se pudo/],
  ]) {
    const page = await request('/internal/receipts/review?lang=' + lang);
    assert.ok(page.text.includes('<h2>' + title + '</h2>'));
    assert.ok(page.text.includes('>' + title + '</button>'));
    assert.ok(page.text.includes('href="/internal/receipts/review?lang=' + lang + '"'));
    const first = await upload(script, lang, 201, false);
    const again = await upload(script, lang, 200, true);
    assert.match(first.message, created);
    assert.match(again.message, existing);
    assert.equal(first.refresh && again.refresh, true);
    for (const [status, duplicate] of [[200, false], [201, true], [200, 'true'], [201, undefined]]) {
      const bad = await upload(script, lang, status, duplicate);
      assert.match(bad.message, failure);
      assert.equal(bad.refresh, false);
    }
  }
});
