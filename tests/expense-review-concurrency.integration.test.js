'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');
const { attachBrowserReceiptIntake } = require('../src/browser-receipt-intake');
const { attachBrowserExpenseReview } = require('../src/browser-expense-review');
const { createReceiptVault } = require('../src/receipt-vault');
const { createStaffSessionCookie } = require('../src/staff-session-cookie');
const { createExpenseReviewStore, CONFIRMED } = require('../src/expense-review-store');
const { createReceiptFileStore } = require('../src/receipt-file-store');
const { createBankImportStore } = require('../src/bank-import-store');
const { createGeneralLedgerStore } = require('../src/general-ledger-store');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');

const database = process.env.FACTURATIONS_TEST_DATABASE_URL;
const runtime = process.env.FACTURATIONS_RUNTIME_DATABASE_URL || database;
const fields = {
  date: '2026-12-01', vendor: 'Synthetic supplies', currency: 'CAD',
  subtotalCents: 1000, taxes: [], totalCents: 1000,
};
const approve = { decision: 'APPROVED_FOR_ENTRY_REVIEW', confirmedFields: [...CONFIRMED] };
const conflict = code => ({ code, statusCode: 409 });

async function onlyWinner(promises, conflictCode) {
  const outcomes = await Promise.allSettled(promises);
  const winners = outcomes.filter(r => r.status === 'fulfilled');
  assert.equal(winners.length, 1);
  for (const r of outcomes.filter(r => r.status === 'rejected')) {
    assert.equal(r.reason.code, conflictCode);
    assert.equal(r.reason.statusCode, 409);
  }
  return winners[0].value;
}

test('PostgreSQL serializes OWNER expense corrections and decisions per receipt', {
  skip: !database,
}, async t => {
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
  for (const raw of [database, runtime]) {
    const url = new URL(raw);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/facturations_test');
  }
  const fixture = new Pool({ connectionString: database, max: 2 });
  const pool = new Pool({ connectionString: runtime, max: 3 });
  t.after(async () => { await pool.end(); await fixture.end(); });
  const businessId = 'review-' + randomUUID();
  const staff = createStaffAuthStore({ pool: fixture, businessId });
  const invitations = createStaffInvitationStore({ pool: fixture, businessId });
  const store = createExpenseReviewStore({ pool, businessId });

  async function login(role) {
    const email = randomUUID() + '@example.test';
    const password = 'synthetic-staff-passphrase-2026';
    const user = await staff.createPendingStaff({ email, password, role });
    const invite = await invitations.issueInvitation({ staffId: user.id });
    await invitations.redeemInvitation({ token: invite.token, password });
    const session = await staff.authenticate({ email, password });
    return { ownerId: user.id, sessionToken: session.token };
  }
  const access = await login('OWNER');
  async function receipt(tenant = businessId) {
    const files = createReceiptFileStore({ pool, businessId: tenant });
    const saved = await files.recordReceipt({
      fingerprint: randomBytes(32).toString('hex'), objectKey: randomBytes(32).toString('hex'),
      mimeType: 'application/pdf', sizeBytes: 50, encryptionKeyId: 'synthetic', receivedBy: access.ownerId,
    });
    return saved.receipt.id;
  }
  // Legacy rows are immutable and could contain multiple drafts for the same file.
  async function legacyRevision(receiptId, revision) {
    const result = await fixture.query(
      `INSERT INTO facturations_expense_drafts
         (business_id,receipt_file_id,revision,source,vendor,expense_date,subtotal_cents,total_cents,created_by)
       VALUES ($1,$2,$3,'MANUAL_ENTRY','Synthetic supplies','2026-12-01',1000,1000,$4) RETURNING id`,
      [businessId, receiptId, revision, access.ownerId]);
    return result.rows[0].id;
  }
  async function history(id) {
    return (await fixture.query(
      `SELECT d.revision,v.decision FROM facturations_expense_drafts d
       LEFT JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id
       WHERE d.business_id=$1 AND d.receipt_file_id=$2 ORDER BY d.revision`, [businessId, id])).rows;
  }

  await t.test('OWNER summary distinguishes possible duplicates from unreconciled bank debits', async () => {
    const empty = { unmatchedDebits: 0, unreviewedReceipts: 0, duplicateGroups: 0, multipleApprovals: 0 };
    await receipt(businessId + '-outside');
    assert.deepEqual(await store.receiptSummary(access), empty);
    const a = await receipt();
    const b = await receipt();
    const c = await receipt();
    assert.deepEqual(await store.receiptSummary(access), { ...empty, unreviewedReceipts: 3 });
    const draft = await store.createDraft({ ...access, receiptId: a, fields });
    await store.recordReview({ ...access, draftId: draft.id, ...approve });
    await store.createDraft({ ...access, receiptId: c, fields: { ...fields, vendor: 'Different' } });
    const other = await store.createDraft({ ...access, receiptId: b, fields: { ...fields, vendor: 'SYNTHETIC SUPPLIES' } });
    assert.deepEqual(await store.receiptSummary(access), { ...empty, unreviewedReceipts: 2, duplicateGroups: 1 });
    await store.recordReview({ ...access, draftId: other.id, decision: 'REJECTED' });
    assert.deepEqual(await store.receiptSummary(access), { ...empty, unreviewedReceipts: 2 });
    await store.createDraft({ ...access, receiptId: b, previousDraftId: other.id,
      fields: { ...fields, date: '2026-12-02' } });
    const bank = createBankImportStore({ pool, businessId });
    const csv = 'date,description,amount\n2026-12-01,SYNTHETIC SUPPLIES,-10.00\n2026-12-01,OTHER,10.00\n';
    const imported = await bank.importCsv({ ...access, csv });
    assert.equal(imported.accepted, 2);
    assert.equal((await bank.importCsv({ ...access, csv })).duplicate, true);
    assert.deepEqual(await store.receiptSummary(access), { ...empty, unreviewedReceipts: 2, unmatchedDebits: 1 });
    const { transactions } = await bank.listForReconciliation(access);
    const debit = transactions.find(row => Number(row.amount_cents) < 0);
    const match = { ...access, bankTransactionId: debit.id, expenseDraftId: draft.id };
    assert.equal((await bank.reconcile(match)).ledgerPosted, false);
    await assert.rejects(bank.reconcile(match), conflict('ALREADY_RECONCILED'));
    assert.deepEqual(await store.receiptSummary(access), { ...empty, unreviewedReceipts: 2 });
    const ledger = createGeneralLedgerStore({ pool, businessId });
    assert.deepEqual((await ledger.listPendingExpenses(access)).map(row => row.id), [draft.id]);
    const expense = await ledger.createAccount({ ...access, code: '6000', name: 'Supplies', type: 'EXPENSE' });
    const cash = await ledger.createAccount({ ...access, code: '1000', name: 'Cash', type: 'ASSET' });
    const before = await ledger.getReport({ ...access, asOf: fields.date, from: fields.date });
    assert.deepEqual(before.trialBalanceTotals, { debits: '0', credits: '0', balanced: true });
    const post = { ...access, expenseDraftId: draft.id, debitAccountId: expense.id, creditAccountId: cash.id,
      confirmation: 'POST_APPROVED_EXPENSE' };
    await assert.rejects(ledger.postExpense({ ...post, confirmation: '' }), { code: 'INVALID_POSTING_CONFIRMATION' });
    const entry = await onlyWinner([ledger.postExpense(post), ledger.postExpense(post)], 'EXPENSE_ALREADY_POSTED');
    assert.equal(entry.amountCents, '1000');
    assert.equal(entry.entryDate, fields.date);
    assert.deepEqual(await ledger.listPendingExpenses(access), []);
    const report = await ledger.getReport({ ...access, asOf: fields.date, from: fields.date, to: fields.date });
    assert.deepEqual(report.trialBalanceTotals, { debits: '1000', credits: '1000', balanced: true });
    assert.equal(report.balanceSheet.balanced, true);
    assert.equal(report.incomeStatement.expenseCents, '1000');
    assert.equal(report.entries.length, 1);
  });

  await t.test('multiple historical approvals are flagged and cannot be matched or posted', async () => {
    const receiptId = await receipt();
    const drafts = [await legacyRevision(receiptId, 1), await legacyRevision(receiptId, 2)];
    for (const id of drafts) {
      await fixture.query(
        `INSERT INTO facturations_expense_reviews (business_id,expense_draft_id,reviewed_by,decision,confirmed_fields)
         VALUES ($1,$2,$3,'APPROVED_FOR_ENTRY_REVIEW',$4)`, [businessId, id, access.ownerId, CONFIRMED]);
    }
    const bank = createBankImportStore({ pool, businessId });
    const ledger = createGeneralLedgerStore({ pool, businessId });
    await bank.importCsv({ ...access, csv: 'date,description,amount\n2026-12-01,SYNTHETIC SUPPLIES 2,-10.00\n' });
    const { transactions, expenses } = await bank.listForReconciliation(access);
    const pending = await ledger.listPendingExpenses(access);
    const debit = transactions.find(row => row.description === 'SYNTHETIC SUPPLIES 2');
    assert.equal((await store.receiptSummary(access)).multipleApprovals, 1);
    for (const expenseDraftId of drafts) {
      assert.equal(expenses.some(row => row.id === expenseDraftId), false);
      assert.equal(pending.some(row => row.id === expenseDraftId), false);
      await assert.rejects(bank.reconcile({ ...access, expenseDraftId, bankTransactionId: debit.id }),
        conflict('MULTIPLE_RECEIPT_APPROVALS'));
      await assert.rejects(ledger.postExpense({ ...access, expenseDraftId, debitAccountId: randomUUID(),
        creditAccountId: randomUUID(), confirmation: 'POST_APPROVED_EXPENSE' }),
        conflict('MULTIPLE_RECEIPT_APPROVALS'));
    }
  });

  await t.test('two creation requests produce one pending revision and two approvals one decision', async () => {
    const receiptId = await receipt();
    const create = { ...access, receiptId, fields };
    const first = await onlyWinner([store.createDraft(create),
      store.createDraft({ ...create, receiptId: receiptId.toUpperCase() })], 'EXPENSE_DRAFT_PENDING');
    assert.equal(first.revision, 1);
    const review = { ...access, draftId: first.id, ...approve };
    const result = await onlyWinner([store.recordReview(review), store.recordReview(review)], 'ALREADY_REVIEWED');
    assert.equal(result.booked, false);
    await assert.rejects(store.createDraft(create), conflict('RECEIPT_ALREADY_APPROVED'));
    assert.deepEqual(await history(receiptId), [{ revision: 1, decision: approve.decision }]);
  });

  await t.test('correction requires the exact latest rejection, even after another rejection', async () => {
    const receiptId = await receipt();
    const create = { ...access, receiptId, fields };
    await assert.rejects(store.createDraft({ ...create, previousDraftId: '' }), { code: 'INVALID_PREVIOUS_DRAFT_ID' });
    await assert.rejects(store.createDraft({ ...create, previousDraftId: randomUUID() }), conflict('STALE_EXPENSE_DRAFT'));
    const first = await store.createDraft(create);
    await assert.rejects(store.createDraft(create), conflict('EXPENSE_DRAFT_PENDING'));
    await store.recordReview({ ...access, draftId: first.id, decision: 'REJECTED' });
    await assert.rejects(store.createDraft(create), conflict('STALE_EXPENSE_DRAFT'));
    const correction = { ...create, previousDraftId: first.id, fields: { ...fields, vendor: 'Corrected' } };
    const second = await onlyWinner([store.createDraft(correction), store.createDraft(correction)], 'EXPENSE_DRAFT_PENDING');
    assert.equal(second.revision, 2);
    await store.recordReview({ ...access, draftId: second.id, decision: 'REJECTED' });
    await assert.rejects(store.createDraft(correction), conflict('STALE_EXPENSE_DRAFT'));
    const third = await store.createDraft({ ...correction, previousDraftId: second.id });
    await store.recordReview({ ...access, draftId: third.id, ...approve });
    assert.deepEqual(await history(receiptId), [
      { revision: 1, decision: 'REJECTED' }, { revision: 2, decision: 'REJECTED' },
      { revision: 3, decision: approve.decision },
    ]);
  });

  await t.test('superseded draft cannot be approved or rejected from an old form', async () => {
    const receiptId = await receipt();
    const older = await legacyRevision(receiptId, 1);
    const latest = await legacyRevision(receiptId, 2);
    await assert.rejects(store.recordReview({ ...access, draftId: older, ...approve }), conflict('STALE_EXPENSE_DRAFT'));
    await assert.rejects(store.recordReview({ ...access, draftId: older, decision: 'REJECTED' }), conflict('STALE_EXPENSE_DRAFT'));
    await store.recordReview({ ...access, draftId: latest, ...approve });
    assert.deepEqual(await history(receiptId), [{ revision: 1, decision: null }, { revision: 2, decision: approve.decision }]);
  });

  await t.test('an earlier approval prevents a second one even in a legacy history', async () => {
    const receiptId = await receipt();
    const original = await legacyRevision(receiptId, 1);
    await store.recordReview({ ...access, draftId: original, ...approve });
    const newer = await legacyRevision(receiptId, 2);
    assert.equal((await store.listReceipts(access)).find(r => r.id === receiptId).prior_approval, true);
    await assert.rejects(store.recordReview({ ...access, draftId: newer, ...approve }), conflict('RECEIPT_ALREADY_APPROVED'));
    await assert.rejects(store.createDraft({ ...access, receiptId, fields }), conflict('RECEIPT_ALREADY_APPROVED'));
    assert.deepEqual(await history(receiptId), [{ revision: 1, decision: approve.decision }, { revision: 2, decision: null }]);
  });

  await t.test('an OWNER revoked while acquiring the receipt lock cannot commit a decision', async () => {
    const reviewer = await login('OWNER');
    const receiptId = await receipt();
    const draft = await store.createDraft({ ...access, receiptId, fields });
    // Inject the revocation from a separate connection at the lock boundary,
    // without depending on timers or on the order in which two requests start.
    const hookedPool = {
      query: pool.query.bind(pool),
      async connect() {
        const client = await pool.connect();
        return {
          release: () => client.release(),
          async query(sql, values) {
            if (sql.includes('pg_advisory_xact_lock')) {
              assert.equal(await staff.revokeSession(reviewer.sessionToken), true);
            }
            return client.query(sql, values);
          },
        };
      },
    };
    const waiting = createExpenseReviewStore({ pool: hookedPool, businessId });
    await assert.rejects(waiting.recordReview({ ...reviewer, draftId: draft.id, ...approve }),
      { code: 'OWNER_AUTH_REQUIRED', statusCode: 403 });
    assert.deepEqual(await history(receiptId), [{ revision: 1, decision: null }]);
  });

  await t.test('private upload, encrypted restore, rejection and correction yield one approval', async ctx => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-roundtrip-'));
    ctx.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const restored = path.join(root, 'restore');
    fs.mkdirSync(restored, { mode: 0o700 });
    const keyring = { keys: { k1: randomBytes(32) }, activeKeyId: 'k1' };
    const vault = createReceiptVault({ directory: root, ...keyring });
    const receiptStore = createReceiptFileStore({ pool, businessId });
    const common = {
      origin: 'https://example.test', businessId, encryptionKeyHex: randomBytes(32).toString('hex'),
      staffAuthStore: createStaffAuthStore({ pool, businessId }),
    };
    const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
    attachBrowserReceiptIntake(server, { ...common, receiptStore, vault });
    attachBrowserExpenseReview(server, { ...common, expenseReviewStore: store, uploadEnabled: true });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    ctx.after(() => new Promise(resolve => server.close(resolve)));
    const request = (url, body, headers = {}) => new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port: server.address().port, path: url, method: body ? 'POST' : 'GET',
        headers: {
          Host: 'example.test', Origin: common.origin, Cookie: createStaffSessionCookie(access.sessionToken),
          ...headers,
        },
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, bytes: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end(body);
    });
    const intake = '/internal/receipts';
    const pdf = Buffer.from('%PDF-1.4 synthetic receipt example.test');
    const meta = await request(intake);
    assert.equal(meta.status, 200);
    const uploadToken = JSON.parse(meta.bytes).csrf;
    const upload = () => request(intake, pdf, {
      'X-CSRF-Token': uploadToken, 'X-Receipt-Filename': 'receipt.pdf', 'Content-Type': 'application/pdf',
    });
    const first = await upload();
    assert.equal(first.status, 201);
    const { id } = JSON.parse(first.bytes);
    for (const [response, status, duplicate] of [[first, 201, false], [await upload(), 200, true]]) {
      assert.equal(response.status, status);
      assert.deepEqual(JSON.parse(response.bytes), {
        id, duplicate, status: 'REVIEW_REQUIRED', accountingPosted: false,
        customerMessageSent: false, paymentTriggered: false,
      });
    }
    assert.deepEqual((await request(intake + '/' + id + '/content')).bytes, pdf);
    const receipt = await receiptStore.getReceipt(id);
    const key = receipt.object_key;
    assert.match(key, /^[a-f0-9]{64}$/);
    assert.equal(fs.readFileSync(path.join(root, key)).includes(pdf), false);
    fs.copyFileSync(path.join(root, key), path.join(restored, key));
    const lookup = { businessId, fingerprint: receipt.fingerprint };
    const missing = createReceiptVault({ directory: restored, keys: { k2: randomBytes(32) }, activeKeyId: 'k2' });
    assert.throws(() => missing.get(lookup), { code: 'UNKNOWN_KEY_ID' });
    assert.deepEqual(createReceiptVault({ directory: restored, ...keyring }).get(lookup), pdf);
    const { reconcileReceiptRestore } = require('../scripts/reconcile-receipt-restore');
    const inventory = await reconcileReceiptRestore({
      directory: restored, keys: { ...keyring.keys, k2: randomBytes(32) }, activeKeyId: 'k2',
      businessId, rows: [{ ...receipt, business_id: businessId }], expectedRows: 1,
      maxEntries: 8, maxBytes: 8192,
    });
    assert.equal(inventory.ok, true);
    assert.equal(inventory.verified, 1);
    assert.equal(inventory.retainedKey, 1);


    const review = intake + '/review?lang=fr';
    const page = await request(review);
    assert.equal(page.status, 200);
    const csrf = page.bytes.toString().match(/name="csrf" value="([^"]+)"/)[1];
    assert.notEqual(csrf, uploadToken);
    async function submit(input, status, confirmations = []) {
      const form = new URLSearchParams({ csrf, ...input });
      for (const field of confirmations) form.append('confirmed', field);
      const response = await request(review, form.toString(), { 'Content-Type': 'application/x-www-form-urlencoded' });
      assert.equal(response.status, status);
    }
    const creation = {
      intent: 'CREATE_EXPENSE_DRAFT', receiptId: id, vendor: fields.vendor, date: fields.date,
      subtotal: '10.00', tps: '0.00', tvq: '0.00', total: '10.00',
    };
    const latest = async () => (await store.listReceipts(access)).find(row => row.id === id).draft_id;
    await submit({ ...creation, csrf: uploadToken }, 403);
    await submit(creation, 303);
    const previousDraftId = await latest();
    assert.equal((await store.listReceipts(access)).find(r => r.id === id).prior_approval, false);
    await submit({ intent: 'REVIEW_EXPENSE', draftId: previousDraftId, decision: 'REJECTED' }, 303);
    assert.ok((await request(review)).bytes.includes('name="previousDraftId" value="' + previousDraftId + '"'));
    await submit(creation, 409);
    const correction = { ...creation, previousDraftId, vendor: 'Corrected' };
    await submit(correction, 303);
    const decision = { intent: 'REVIEW_EXPENSE', draftId: await latest(), decision: approve.decision, warningsAck: '1' };
    await submit(decision, 303, CONFIRMED);
    await submit(decision, 409, CONFIRMED);
    await submit(correction, 409);
    assert.deepEqual(await history(id), [{ revision: 1, decision: 'REJECTED' }, { revision: 2, decision: approve.decision }]);
  });

  await t.test('another tenant, STAFF and a revoked OWNER cannot affect the history', async () => {
    const receiptId = await receipt();
    const other = await receipt(businessId + '-other');
    await assert.rejects(store.createDraft({ ...access, receiptId: other, fields }), { code: 'RECEIPT_NOT_FOUND' });
    const draft = await store.createDraft({ ...access, receiptId, fields });
    const member = await login('STAFF');
    await assert.rejects(store.receiptSummary(member), { code: 'OWNER_AUTH_REQUIRED' });
    await assert.rejects(store.recordReview({ ...member, draftId: draft.id, ...approve }), { code: 'OWNER_AUTH_REQUIRED' });
    const foreign = createExpenseReviewStore({ pool, businessId: businessId + '-other' });
    await assert.rejects(foreign.receiptSummary(access), { code: 'OWNER_AUTH_REQUIRED' });
    await assert.rejects(foreign.recordReview({ ...access, draftId: draft.id, ...approve }), { code: 'OWNER_AUTH_REQUIRED' });
    await staff.revokeSession(access.sessionToken);
    await assert.rejects(store.receiptSummary(access), { code: 'OWNER_AUTH_REQUIRED' });
    await assert.rejects(store.recordReview({ ...access, draftId: draft.id, ...approve }), { code: 'OWNER_AUTH_REQUIRED' });
    assert.deepEqual(await history(receiptId), [{ revision: 1, decision: null }]);
  });
});
