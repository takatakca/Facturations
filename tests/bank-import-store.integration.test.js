'use strict';

// Real PostgreSQL proof for the synthetic Interac/bank-credit boundary.
// This test only targets the disposable localhost /facturations_test database.
// It creates unique fictional tenants and never contacts a bank or provider.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const DATE = '2026-12-14';
const DESCRIPTION = 'PAPETERIE SYNTHETIQUE';
const CSV = `date,description,amount\n${DATE},${DESCRIPTION},114.98\n`;
const OVERLAP_CSV = `date,description,amount\n2026-12-13,AUTRE CREDIT SYNTHETIQUE,1.00\n${DATE},${DESCRIPTION},114.98\n`;
const CONFIRMED_FIELDS = ['date', 'vendor', 'subtotalCents', 'taxes', 'totalCents'];

async function createSyntheticOwner({ pool, businessId, label }) {
  const { createStaffAuthStore } = require('../src/staff-auth-store');
  const auth = createStaffAuthStore({ pool, businessId });
  const email = `${label}-${crypto.randomUUID()}@example.test`;
  const password = `Synthetic-only-${crypto.randomUUID()}-2026`;
  const owner = await auth.createPendingStaff({ email, password, role: 'OWNER' });
  await pool.query(
    'UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2',
    [businessId, owner.id],
  );
  const session = await auth.authenticate({ email, password });
  return { owner, access: { sessionToken: session.token, ownerId: owner.id } };
}

test('PostgreSQL: bank imports are idempotent and tenant-scoped; incoming credit cannot reconcile as an expense', {
  skip: !DATABASE,
  timeout: 60000,
}, async () => {
  const url = new URL(DATABASE);
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);

  const { Pool } = require('pg');
  const { createBankImportStore } = require('../src/bank-import-store');
  const { createReceiptFileStore } = require('../src/receipt-file-store');
  const { createExpenseReviewStore } = require('../src/expense-review-store');
  const pool = new Pool({ connectionString: DATABASE, max: 8 });
  const tenantA = 'interac-credit-a-' + crypto.randomUUID();
  const tenantB = 'interac-credit-b-' + crypto.randomUUID();

  try {
    const [ownerA, ownerB] = await Promise.all([
      createSyntheticOwner({ pool, businessId: tenantA, label: 'owner-a' }),
      createSyntheticOwner({ pool, businessId: tenantB, label: 'owner-b' }),
    ]);
    const bankA = createBankImportStore({ pool, businessId: tenantA });
    const bankB = createBankImportStore({ pool, businessId: tenantB });

    // Concurrent duplicate upload: the database uniqueness constraint, not a prior SELECT,
    // must make the import single-write under a race.
    const duplicateRace = await Promise.all([
      bankA.importCsv({ ...ownerA.access, csv: CSV }),
      bankA.importCsv({ ...ownerA.access, csv: CSV }),
    ]);
    assert.equal(new Set(duplicateRace.map(x => x.id)).size, 1);
    assert.equal(duplicateRace.filter(x => x.duplicate === false).length, 1);
    assert.equal(duplicateRace.filter(x => x.duplicate === true).length, 1);

    const importA = duplicateRace[0].id;
    const rowsA = await pool.query(
      'SELECT id,amount_cents,currency FROM facturations_bank_transactions WHERE business_id=$1 AND bank_import_id=$2',
      [tenantA, importA],
    );
    assert.equal(rowsA.rows.length, 1);
    assert.equal(Number(rowsA.rows[0].amount_cents), 11498);
    assert.equal(rowsA.rows[0].currency, 'CAD');

    // Different statement file, same target credit line: keep the second import batch
    // for audit, but database line-fingerprint uniqueness must prevent a duplicate
    // transaction row for the overlapping credit.
    const overlap = await bankA.importCsv({ ...ownerA.access, csv: OVERLAP_CSV });
    assert.equal(overlap.duplicate, false);
    assert.equal(overlap.accepted, 2);
    assert.equal(overlap.persisted, 1);
    const overlapRows = await pool.query(
      'SELECT transaction_date::text AS date,description,amount_cents FROM facturations_bank_transactions WHERE business_id=$1',
      [tenantA],
    );
    assert.equal(overlapRows.rows.length, 2);
    assert.equal(
      overlapRows.rows.filter(row =>
        row.date === DATE &&
        row.description === DESCRIPTION &&
        Number(row.amount_cents) === 11498
      ).length,
      1,
      'overlapping statements must not duplicate the same credit line',
    );

    // Race two different statement files containing the same previously unseen credit.
    // The per-line unique constraint must arbitrate concurrent inserts, while each
    // statement batch and its non-overlapping line remain independently auditable.
    const CONCURRENT_SHARED = '2026-12-17,INTERAC REF CONCURRENT-SHARED,12.34';
    const CONCURRENT_A = `date,description,amount\n${CONCURRENT_SHARED}\n2026-12-18,UNIQUE STATEMENT A,3.00\n`;
    const CONCURRENT_B = `date,description,amount\n${CONCURRENT_SHARED}\n2026-12-19,UNIQUE STATEMENT B,4.00\n`;
    const [raceA, raceB] = await Promise.all([
      bankA.importCsv({ ...ownerA.access, csv: CONCURRENT_A }),
      bankA.importCsv({ ...ownerA.access, csv: CONCURRENT_B }),
    ]);
    assert.equal(raceA.duplicate, false);
    assert.equal(raceB.duplicate, false);
    assert.notEqual(raceA.id, raceB.id, 'distinct source files retain distinct import batches');
    assert.equal(raceA.accepted, 2);
    assert.equal(raceB.accepted, 2);
    assert.equal(raceA.persisted + raceB.persisted, 3, 'one shared line plus both unique lines persist');
    const concurrentRows = await pool.query(
      'SELECT transaction_date::text AS date,description,amount_cents FROM facturations_bank_transactions WHERE business_id=$1',
      [tenantA],
    );
    assert.equal(
      concurrentRows.rows.filter(row =>
        row.date === '2026-12-17' &&
        row.description === 'INTERAC REF CONCURRENT-SHARED' &&
        Number(row.amount_cents) === 1234
      ).length,
      1,
      'concurrent overlapping statements must persist the shared credit exactly once',
    );
    assert.equal(concurrentRows.rows.filter(row => row.description === 'UNIQUE STATEMENT A').length, 1);
    assert.equal(concurrentRows.rows.filter(row => row.description === 'UNIQUE STATEMENT B').length, 1);

    // Imported statement evidence is append-only: application-level callers cannot
    // rewrite or delete either the batch metadata or its transaction rows.
    await assert.rejects(
      pool.query(
        'UPDATE facturations_bank_transactions SET description=$1 WHERE business_id=$2 AND id=$3',
        ['MUTATED SYNTHETIC CREDIT', tenantA, rowsA.rows[0].id],
      ),
      error => error && error.code === '55000',
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_bank_transactions WHERE business_id=$1 AND id=$2',
        [tenantA, rowsA.rows[0].id],
      ),
      error => error && error.code === '55000',
    );
    await assert.rejects(
      pool.query(
        'UPDATE facturations_bank_imports SET accepted_count=0 WHERE business_id=$1 AND id=$2',
        [tenantA, importA],
      ),
      error => error && error.code === '55000',
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_bank_imports WHERE business_id=$1 AND id=$2',
        [tenantA, importA],
      ),
      error => error && error.code === '55000',
    );

    // Identical evidence under another tenant is independent, not a cross-tenant duplicate.
    const importB = await bankB.importCsv({ ...ownerB.access, csv: CSV });
    assert.equal(importB.duplicate, false);
    assert.notEqual(importB.id, importA);
    const rowsB = await pool.query(
      'SELECT id,amount_cents,currency FROM facturations_bank_transactions WHERE business_id=$1 AND bank_import_id=$2',
      [tenantB, importB.id],
    );
    assert.equal(rowsB.rows.length, 1);
    assert.notEqual(rowsB.rows[0].id, rowsA.rows[0].id);

    const listB = await bankB.listForReconciliation(ownerB.access);
    assert.deepEqual(listB.transactions.map(x => x.id), [rowsB.rows[0].id]);
    assert.deepEqual(listB.expenses, []);
    await assert.rejects(
      bankB.listForReconciliation(ownerA.access),
      { code: 'OWNER_AUTH_REQUIRED' },
    );

    // Create a fully approved, synthetic expense in tenant A so the positive-credit guard
    // is exercised after both bank and expense records have been found.
    const receipts = createReceiptFileStore({ pool, businessId: tenantA });
    const fingerprint = crypto.createHash('sha256').update('synthetic receipt ' + crypto.randomUUID()).digest('hex');
    const objectKey = crypto.createHash('sha256').update('synthetic object ' + crypto.randomUUID()).digest('hex');
    const savedReceipt = await receipts.recordReceipt({
      fingerprint,
      mimeType: 'application/pdf',
      sizeBytes: 8,
      objectKey,
      encryptionKeyId: 'synthetic-test-key',
      receivedBy: ownerA.owner.id,
    });
    const expenses = createExpenseReviewStore({ pool, businessId: tenantA });
    const expense = await expenses.createDraft({
      ...ownerA.access,
      receiptId: savedReceipt.receipt.id,
      fields: {
        date: DATE,
        vendor: DESCRIPTION,
        currency: 'CAD',
        subtotalCents: 10000,
        taxes: [{ code: 'TPS', cents: 500 }, { code: 'TVQ', cents: 998 }],
        totalCents: 11498,
      },
    });
    const review = await expenses.recordReview({
      ...ownerA.access,
      draftId: expense.id,
      decision: 'APPROVED_FOR_ENTRY_REVIEW',
      confirmedFields: CONFIRMED_FIELDS,
    });
    assert.equal(review.decision, 'APPROVED_FOR_ENTRY_REVIEW');

    await assert.rejects(
      bankA.reconcile({
        ...ownerA.access,
        bankTransactionId: rowsA.rows[0].id,
        expenseDraftId: expense.id,
      }),
      { code: 'BANK_LINE_NOT_EXPENSE', statusCode: 422 },
    );
    assert.equal(
      (await pool.query(
        'SELECT count(*)::int AS n FROM facturations_bank_reconciliations WHERE business_id=$1',
        [tenantA],
      )).rows[0].n,
      0,
    );

    // The migration-055 database trigger independently rejects the same attempted bypass.
    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_bank_reconciliations
           (business_id,bank_transaction_id,expense_draft_id,matched_amount_cents,reconciled_by)
         VALUES ($1,$2,$3,11498,$4)`,
        [tenantA, rowsA.rows[0].id, expense.id, ownerA.owner.id],
      ),
      error => error && error.code === '23514',
    );

    const [importsA, transactionsA, importsB, transactionsB, paymentsA, ledgerA] = await Promise.all([
      pool.query('SELECT count(*)::int AS n FROM facturations_bank_imports WHERE business_id=$1', [tenantA]),
      pool.query('SELECT count(*)::int AS n FROM facturations_bank_transactions WHERE business_id=$1', [tenantA]),
      pool.query('SELECT count(*)::int AS n FROM facturations_bank_imports WHERE business_id=$1', [tenantB]),
      pool.query('SELECT count(*)::int AS n FROM facturations_bank_transactions WHERE business_id=$1', [tenantB]),
      pool.query('SELECT count(*)::int AS n FROM facturations_payment_evidence WHERE business_id=$1', [tenantA]),
      pool.query('SELECT count(*)::int AS n FROM facturations_journal_entries WHERE business_id=$1', [tenantA]),
    ]);
    assert.deepEqual(
      [importsA.rows[0].n, transactionsA.rows[0].n, importsB.rows[0].n, transactionsB.rows[0].n],
      [4, 5, 1, 1],
    );
    assert.equal(paymentsA.rows[0].n, 0);
    assert.equal(ledgerA.rows[0].n, 0);
  } finally {
    await pool.end();
  }
});
