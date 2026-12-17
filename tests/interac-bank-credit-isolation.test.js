'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBankImportStore } = require('../src/bank-import-store');
const { parseBankCsv } = require('../src/bank-csv-import');

const TENANT = 'synthetic-interac-tenant';
const OWNER = '11111111-1111-4111-8111-111111111111';
const IMPORT = '22222222-2222-4222-8222-222222222222';
const BANK = '33333333-3333-4333-8333-333333333333';
const RECEIPT = '55555555-5555-4555-8555-555555555555';
const EXPENSE = '44444444-4444-4444-8444-444444444444';
const ACCESS = { sessionToken: 'A'.repeat(43), ownerId: OWNER };
const DESCRIPTION = 'INTERAC SYNTHETIC';
const DATE = '2026-12-14';
const AMOUNT = 12500;

// Fail closed on an unexpected query. No live pool, provider or network.
function fixture(mode) {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [] };
      if (mode === 'reconcile' && sql === 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))') {
        assert.deepEqual(values, ['expense-review:' + TENANT + ':' + RECEIPT]);
        assert.ok(calls.some(c => c.sql.startsWith('SELECT d.receipt_file_id')));
        return { rows: [] };
      }
      assert.equal(values[0], TENANT, 'every business query is tenant-scoped');
      if (sql === "SELECT set_config('app.business_id', $1, true) AS business_id") {
        assert.deepEqual(values, [TENANT]);
        assert.equal(calls.length, 2, 'tenant context must precede business queries');
        assert.equal(calls[0].sql, 'BEGIN');
        return { rows: [{ business_id: TENANT }] };
      }
      if (sql.includes('facturations_staff_sessions')) {
        assert.equal(values[1], OWNER);
        return { rows: [{ id: OWNER }] };
      }
      if (mode === 'import') {
        if (sql.startsWith('SELECT id,accepted_count,rejected_count FROM facturations_bank_imports')) {
          return { rows: [] };
        }
        if (sql.startsWith('INSERT INTO facturations_bank_imports')) {
          return { rows: [{ id: IMPORT }] };
        }
        if (sql.startsWith('INSERT INTO facturations_bank_transactions')) {
          assert.equal(values[1], IMPORT);
          assert.equal(values[3], DATE);
          assert.equal(values[4], DESCRIPTION);
          assert.equal(values[5], AMOUNT, 'incoming credit stays positive');
          return { rows: [{ id: BANK }] };
        }
      }
      if (mode === 'reconcile') {
        if (sql.includes('FROM facturations_bank_transactions WHERE')) {
          assert.equal(values[1], BANK);
          return { rows: [{ id: BANK, date: DATE, description: DESCRIPTION, amount_cents: String(AMOUNT) }] };
        }
        if (sql.startsWith('SELECT d.receipt_file_id FROM facturations_expense_drafts d')) {
          assert.deepEqual(values, [TENANT, EXPENSE]);
          return { rows: [{ receipt_file_id: RECEIPT }] };
        }
        if (sql.includes('FROM facturations_expense_drafts d')) {
          assert.ok(calls.some(c => c.sql === 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))'));
          assert.equal(values[1], EXPENSE);
          return { rows: [{ id: EXPENSE, date: DATE, vendor: DESCRIPTION, total_cents: String(AMOUNT),
            currency: 'CAD', decision: 'APPROVED_FOR_ENTRY_REVIEW', multiple_approvals: false }] };
        }
      }
      assert.fail('Unexpected database query in isolated credit regression: ' + sql);
    },
    release() { calls.push({ sql: 'RELEASE' }); },
  };
  const pool = { connect: async () => client, query: client.query };
  return { calls, store: createBankImportStore({ pool, businessId: TENANT }) };
}

for (const csv of [
  'date,description,amount\n' + DATE + ',' + DESCRIPTION + ',125.00\n',
  'date,description,debit,credit\n' + DATE + ',' + DESCRIPTION + ',,125.00\n',
]) {
  test('incoming bank credit remains bank evidence only (' + csv.split('\n')[0] + ')', async () => {
    const { calls, store } = fixture('import');
    const result = await store.importCsv({ ...ACCESS, csv });
    assert.deepEqual(result, { id: IMPORT, duplicate: false, accepted: 1, rejected: 0, persisted: 1 });
    const writes = calls.filter(c => /^(INSERT|UPDATE|DELETE)/i.test(c.sql));
    assert.equal(writes.length, 2);
    assert.ok(writes[0].sql.startsWith('INSERT INTO facturations_bank_imports'));
    assert.ok(writes[1].sql.startsWith('INSERT INTO facturations_bank_transactions'));
    assert.deepEqual(calls.slice(-2).map(c => c.sql), ['COMMIT', 'RELEASE']);
  });
}

test('matching approved expense cannot reconcile an incoming credit; rolls back without mutation', async () => {
  const { calls, store } = fixture('reconcile');
  await assert.rejects(
    () => store.reconcile({ ...ACCESS, bankTransactionId: BANK, expenseDraftId: EXPENSE }),
    { code: 'BANK_LINE_NOT_EXPENSE', statusCode: 422 },
  );
  assert.ok(calls.some(c => c.sql.includes('FROM facturations_expense_drafts d')));
  assert.equal(calls.filter(c => /^(INSERT|UPDATE|DELETE)/i.test(c.sql)).length, 0);
  assert.deepEqual(calls.slice(-2).map(c => c.sql), ['ROLLBACK', 'RELEASE']);
});


test('incoming credit fingerprint is stable across overlapping statement files', () => {
  const target = DATE + ',INTERAC REF ABC123,125.00';
  const first = parseBankCsv({
    businessId: TENANT,
    text: 'date,description,amount\n' + target + '\n',
  });
  const overlapping = parseBankCsv({
    businessId: TENANT,
    text: 'date,description,amount\n2026-12-13,UNRELATED,-10.00\n' + target + '\n',
  });
  assert.equal(first.lines[0].fingerprint, overlapping.lines[1].fingerprint);
});

test('two legitimate identical same-day incoming credits retain distinct occurrence fingerprints', () => {
  const target = DATE + ',INTERAC REF ABC123,125.00';
  const parsed = parseBankCsv({
    businessId: TENANT,
    text: 'date,description,amount\n' + target + '\n' + target + '\n',
  });
  assert.equal(parsed.lines.length, 2);
  assert.notEqual(parsed.lines[0].fingerprint, parsed.lines[1].fingerprint);
});

test('same date and amount with different Interac reference text cannot collapse to one fingerprint', () => {
  const a = parseBankCsv({
    businessId: TENANT,
    text: 'date,description,amount\n' + DATE + ',INTERAC REF ABC123,125.00\n',
  });
  const b = parseBankCsv({
    businessId: TENANT,
    text: 'date,description,amount\n' + DATE + ',INTERAC REF XYZ999,125.00\n',
  });
  assert.equal(a.lines[0].amountCents, b.lines[0].amountCents);
  assert.notEqual(a.lines[0].fingerprint, b.lines[0].fingerprint);
});
