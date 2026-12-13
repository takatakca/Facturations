'use strict';

// Operator console only. The application role must NOT be granted ledger access.
const { Client } = require('pg');
const { operatorTarget } = require('./operator-database-target');
const { planPendingMigrations } = require('../src/dedicated-db-migrator');
const { verifyMigrationIntegrity } = require('./verify-migration-integrity');
const { EXPECTED_TABLES, EXPECTED_VIEWS, verifySequenceInventory } = require('./verify-runtime-db-privileges');

const LEDGER = 'facturations_schema_migrations';
const inventory = new Map([
  ...EXPECTED_TABLES.map(name => [name, 'r']),
  ...EXPECTED_VIEWS.map(name => [name, 'v']),
  [LEDGER, 'r'],
]);

function connectionOptions(raw, runtime) {
  return { ...operatorTarget(raw, runtime), connectionTimeoutMillis: 5000, query_timeout: 15000 };
}

// Only counters leave the operator console. Treat a wrong type or durability
// as a mismatch even when the object counts and names agree.
function inventorySummary(rows) {
  const found = new Set();
  let extra = 0;
  let invalid = 0;
  for (const { relname, relkind, relpersistence } of rows) {
    if (!inventory.has(relname) || found.has(relname)) { extra++; continue; }
    found.add(relname);
    if (relpersistence !== 'p' || inventory.get(relname) !== relkind) invalid++;
  }
  return {
    missingTables: EXPECTED_TABLES.filter(name => !found.has(name)).length,
    missingViews: EXPECTED_VIEWS.filter(name => !found.has(name)).length,
    missingLedger: !found.has(LEDGER),
    invalid, extra, truncated: rows.length > inventory.size,
  };
}

async function verifyAppliedMigrations(client, expectedDatabase) {
  const lock = verifyMigrationIntegrity();
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query('SET LOCAL search_path = pg_catalog');
    await client.query('SET LOCAL row_security = off');
    const target = await client.query(
      "SELECT current_database() = $1 AND current_setting('transaction_read_only') = 'on' AS ok",
      [expectedDatabase]
    );
    if (target.rows[0]?.ok !== true) throw new Error('TARGET_MISMATCH');

    // Check object kinds before reading anything in public. Reject views posing
    // as the ledger, unexpected relations and missing application tables.
    const objects = await client.query(
      "SELECT c.relname, c.relkind, c.relpersistence FROM pg_catalog.pg_class c " +
      "JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace " +
      "WHERE n.nspname = 'public' AND c.relkind IN ('r','p','f','v','m') LIMIT $1",
      [inventory.size + 1]
    );
    const summary = inventorySummary(objects.rows);
    if (summary.missingTables || summary.missingViews || summary.missingLedger ||
        summary.invalid || summary.extra) {
      const error = new Error('PUBLIC_INVENTORY_MISMATCH');
      error.inventory = summary;
      throw error;
    }
    await verifySequenceInventory(client, 'PUBLIC_INVENTORY_MISMATCH');
    const ledger = await client.query(
      'SELECT sequence, filename, git_blob_sha1, state, ' +
      'applied_at IS NOT NULL AND isfinite(applied_at) AS dated ' +
      'FROM ONLY public.facturations_schema_migrations ORDER BY sequence LIMIT $1',
      [lock.lockedThrough + 1]
    );
    const pending = planPendingMigrations(lock.migrations, ledger.rows);
    if (pending.length) throw new Error('MIGRATIONS_PENDING');
    if (ledger.rows.some(row => row.dated !== true)) throw new Error('MIGRATION_DATE_MISSING');
    return { applied: ledger.rows.length, total: lock.lockedThrough, proofSha256: lock.proofSha256 };
  } finally {
    await client.query('ROLLBACK');
  }
}

async function main() {
  const options = connectionOptions(process.env.FACTURATIONS_MIGRATION_DATABASE_URL,
    process.env.FACTURATIONS_DATABASE_URL);
  const client = new Client(options);
  client.on('error', () => { /* Never print server diagnostics. */ });
  let result;
  try {
    await client.connect();
    result = await verifyAppliedMigrations(client, options.database);
  } finally {
    await client.end();
  }
  console.info('PASS: read-only migration ledger ' + result.applied + '/' + result.total +
    ' | lock SHA-256 ' + result.proofSha256);
}

if (require.main === module) {
  main().catch(error => {
    // Print only fixed diagnostic codes, never raw database errors or relation names.
    const safe = new Set(['TARGET_MISMATCH', 'UNSAFE_MIGRATION_TARGET', 'PUBLIC_INVENTORY_MISMATCH',
      'MIGRATIONS_PENDING', 'MIGRATION_DATE_MISSING', 'INTERRUPTED_MIGRATION', 'MIGRATION_LEDGER_DRIFT',
      'MIGRATION_CONTENT_DRIFT', 'MIGRATION_SET_DRIFT', 'MIGRATION_LOCK_INVALID', 'DATABASE_URL_REQUIRED',
      'DATABASE_URL_INVALID']);
    if (error.message === 'PUBLIC_INVENTORY_MISMATCH' && error.inventory) {
      console.error('INVENTORY_SAMPLE=' + JSON.stringify(error.inventory));
    }
    console.error('FAIL: ' + (safe.has(error.message) ? error.message : 'MIGRATION_CHECK_FAILED'));
    process.exitCode = 1;
  });
}

module.exports = { verifyAppliedMigrations, connectionOptions, inventorySummary };
