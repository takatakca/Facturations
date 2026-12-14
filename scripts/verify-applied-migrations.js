'use strict';

// Operator console only. The application role must NOT be granted ledger access.
const { Client } = require('pg');
const { databaseTarget } = require('../src/postgres-runtime-security');
const { planPendingMigrations, RLS_MIGRATION_FILE } = require('../src/dedicated-db-migrator');
const { verifyMigrationIntegrity } = require('./verify-migration-integrity');
const { EXPECTED_TABLES, EXPECTED_VIEWS, verifySequenceInventory } = require('./verify-runtime-db-privileges');

const LEDGER = 'facturations_schema_migrations';
const inventory = new Map([
  ...EXPECTED_TABLES.map(name => [name, 'r']),
  ...EXPECTED_VIEWS.map(name => [name, 'v']),
  [LEDGER, 'r'],
]);

function connectionOptions(raw, runtime) {
  const target = databaseTarget(raw);
  const url = new URL(raw);
  const user = decodeURIComponent(url.username);
  // Do not allow query-string overrides of host, user, database or TLS options.
  const modes = url.searchParams.getAll('sslmode');
  if (!url.hostname || [...url.searchParams.keys()].some(key => key !== 'sslmode') ||
      modes.length > 1 || (modes.length && modes[0] !== 'verify-full' &&
        !(target.loopback && modes[0] === 'disable')) ||
      (runtime && decodeURIComponent(new URL(runtime).username) === user)) {
    throw new Error('UNSAFE_MIGRATION_TARGET');
  }
  return {
    host: url.hostname, port: Number(url.port || 5432), user,
    password: decodeURIComponent(url.password), database: target.database,
    ssl: target.loopback && modes[0] !== 'verify-full' ? false : { rejectUnauthorized: true },
    connectionTimeoutMillis: 5000, query_timeout: 15000,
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
    if (objects.rows.length !== inventory.size || objects.rows.some(row =>
      row.relpersistence !== 'p' || inventory.get(row.relname) !== row.relkind)) {
      throw new Error('PUBLIC_INVENTORY_MISMATCH');
    }
    await verifySequenceInventory(client, 'PUBLIC_INVENTORY_MISMATCH');
    const ledger = await client.query(
      'SELECT sequence, filename, git_blob_sha1, state, ' +
      'applied_at IS NOT NULL AND isfinite(applied_at) AS dated ' +
      'FROM ONLY public.facturations_schema_migrations ORDER BY sequence LIMIT $1',
      [lock.lockedThrough + 1]
    );
    const pending = planPendingMigrations(lock.migrations, ledger.rows);
    let rls='ON';
    if (pending.length===1 && pending[0].file===RLS_MIGRATION_FILE) {
      const s=await client.query("SELECT count(*)::integer AS total,count(*) FILTER (WHERE relrowsecurity)::integer AS enabled,count(*) FILTER (WHERE relforcerowsecurity)::integer AS forced FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[])",[EXPECTED_TABLES]);
      if(s.rows[0].total!==EXPECTED_TABLES.length||s.rows[0].enabled!==0||s.rows[0].forced!==0)throw new Error('MIGRATIONS_PENDING');
      rls='OFF_STAGED_063';
    } else if(pending.length) throw new Error('MIGRATIONS_PENDING');
    else {
      const s=await client.query("SELECT count(*)::integer AS total,count(*) FILTER (WHERE relrowsecurity AND NOT relforcerowsecurity)::integer AS safe FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[])",[EXPECTED_TABLES]);
      if(s.rows[0].total!==EXPECTED_TABLES.length||s.rows[0].safe!==EXPECTED_TABLES.length)throw new Error('RLS_LEDGER_STATE_MISMATCH');
    }
    if (ledger.rows.some(row => row.dated !== true)) throw new Error('MIGRATION_DATE_MISSING');
    return { applied: ledger.rows.length, total: lock.lockedThrough, proofSha256: lock.proofSha256, rls };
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
      'MIGRATION_CONTENT_DRIFT', 'RLS_LEDGER_STATE_MISMATCH', 'MIGRATION_SET_DRIFT', 'MIGRATION_LOCK_INVALID', 'DATABASE_URL_REQUIRED',
      'DATABASE_URL_INVALID']);
    console.error('FAIL: ' + (safe.has(error.message) ? error.message : 'MIGRATION_CHECK_FAILED'));
    process.exitCode = 1;
  });
}

module.exports = { verifyAppliedMigrations, connectionOptions };
