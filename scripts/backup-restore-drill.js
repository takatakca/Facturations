'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { prepareDedicatedDatabase, CONFIRMATION } = require('../src/dedicated-db-migrator');
const { psqlEnvironment } = require('./prepare-dedicated-database');
const { verifyAppliedMigrations } = require('./verify-applied-migrations');
const { runFullRuntimeDbPreflight } = require('./postgres-runtime-preflight');
const { createReadinessProbe } = require('../src/readiness-probe');

const SOURCE_DB = 'facturations_test';
const RESTORE_DB = 'facturations_restore_test';
const DOCKER_IMAGE = 'postgres:16@sha256:1a6ab3f5345eb6dbe04a1349529caabdb0ab09293a09590fad07b2246bfa4b54';

function validateTestDatabaseUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('FACTURATIONS_TEST_DATABASE_URL is required');
  }
  let url;
  try { url = new URL(raw); }
  catch { throw new Error('Invalid FACTURATIONS_TEST_DATABASE_URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.search || url.hash || url.pathname !== '/' + SOURCE_DB) {
    throw new Error('Refusing backup/restore drill outside localhost/facturations_test');
  }
  const port = url.port || '5432';
  if (port !== '5432') {
    throw new Error('Backup/restore drill requires isolated PostgreSQL on port 5432');
  }
  if (!url.username || !url.password) {
    throw new Error('Backup/restore drill requires disposable database credentials');
  }
  url.hostname = '127.0.0.1';
  return Object.freeze({
    raw: url.toString(),
    host: '127.0.0.1',
    port,
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  });
}

function restoredDatabaseUrl(sourceRaw, database = RESTORE_DB) {
  const url = new URL(sourceRaw);
  url.pathname = '/' + database;
  return url.toString();
}

function adminDatabaseUrl(sourceRaw) {
  const url = new URL(sourceRaw);
  url.pathname = '/postgres';
  return url.toString();
}

function quoteIdent(value) {
  return '"' + String(value).replaceAll('"', '""') + '"';
}

// The server emits only an aggregate hash and count. Fixed-width hashes sorted
// under C collation preserve duplicate rows without depending on physical order.
async function captureTableProof(pool, table, schema = 'public') {
  const relation = quoteIdent(schema) + '.' + quoteIdent(table);
  const result = await pool.query(`
    SELECT count(*)::text AS count,
           encode(sha256(convert_to(coalesce(string_agg(h, '' ORDER BY h COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
      FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS h FROM ${relation} t) digests
  `);
  return { table, ...result.rows[0] };
}

async function captureDatabaseProof(pool) {
  const columns = await pool.query(`
      SELECT table_name,column_name,ordinal_position,data_type,udt_name,is_nullable,column_default
        FROM information_schema.columns
       WHERE table_schema='public'
       ORDER BY table_name,ordinal_position
    `);
  const constraints = await pool.query(`
      SELECT c.conrelid::regclass::text AS table_name,c.conname,c.contype,
             pg_get_constraintdef(c.oid,true) AS definition
        FROM pg_constraint AS c
        JOIN pg_namespace AS n ON n.oid=c.connamespace
       WHERE n.nspname='public'
       ORDER BY table_name,c.conname
    `);
  const indexes = await pool.query(`
      SELECT tablename,indexname,indexdef
        FROM pg_indexes
       WHERE schemaname='public'
       ORDER BY tablename,indexname
    `);
  const triggers = await pool.query(`
      SELECT event_object_table,trigger_name,event_manipulation,action_timing,action_statement
        FROM information_schema.triggers
       WHERE trigger_schema='public'
       ORDER BY event_object_table,trigger_name,event_manipulation
    `);
  const views = await pool.query(`
      SELECT table_name,view_definition
        FROM information_schema.views
       WHERE table_schema='public'
       ORDER BY table_name
    `);
  const functions = await pool.query(`
      SELECT p.proname,
             pg_get_function_identity_arguments(p.oid) AS arguments,
             pg_get_functiondef(p.oid) AS definition
        FROM pg_proc AS p
        JOIN pg_namespace AS n ON n.oid=p.pronamespace
       WHERE n.nspname='public'
       ORDER BY p.proname,arguments
    `);
  const sequences = await pool.query(`
      SELECT sequencename,start_value,min_value,max_value,increment_by,cycle,cache_size,last_value
        FROM pg_sequences
       WHERE schemaname='public'
       ORDER BY sequencename
    `);
  const tables = await pool.query(`
      SELECT tablename
        FROM pg_tables
       WHERE schemaname='public'
       ORDER BY tablename
    `);

  const rowCounts = [];
  let totalRows = 0;
  for (const { tablename } of tables.rows) {
    const table = await captureTableProof(pool, tablename);
    rowCounts.push(table);
    totalRows += Number(table.count);
  }

  return Object.freeze({
    columns: columns.rows,
    constraints: constraints.rows,
    indexes: indexes.rows,
    triggers: triggers.rows,
    views: views.rows,
    functions: functions.rows,
    sequences: sequences.rows,
    rowCounts,
    totals: Object.freeze({
      tables: tables.rows.length,
      rows: totalRows,
    }),
  });
}

// Creation must succeed before cleanup is armed. Never replace an existing database.
async function withRestoreDatabase(admin, work) {
  const name = RESTORE_DB + '_' + crypto.randomBytes(12).toString('hex');
  await admin.query('CREATE DATABASE ' + name);
  try {
    return await work(name);
  } finally {
    await admin.query('DROP DATABASE ' + name);
  }
}

function runDockerPostgresTool({ tool, args, password, input }) {
  const result = spawnSync('docker', [
    'run', '--rm', '-i', '--network', 'host', '--env', 'PGPASSWORD', DOCKER_IMAGE, tool, ...args,
  ], {
    env: { ...process.env, PGPASSWORD: password },
    input, stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 128 * 1024 * 1024, timeout: 120000,
  });
  if (result.error || result.status !== 0) throw new Error('Isolated PostgreSQL utility failed');
  return result.stdout;
}

// Keep the disposable archive off disk. Authenticate the whole stream before
// giving pg_restore any bytes. A real recovery must use independently held keys.
function sealDump(bytes, key) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const data = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return { data, nonce, tag: cipher.getAuthTag() };
}

function openDump(archive, key) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, archive.nonce);
  decipher.setAuthTag(archive.tag);
  return Buffer.concat([decipher.update(archive.data), decipher.final()]);
}

function archiveRoundTrip(target, sourceDb, destinationDb, run) {
  const connection = ['-h', target.host, '-p', target.port, '-U', target.username, '--no-owner', '--no-acl'];
  const dump = run({ tool: 'pg_dump', password: target.password, args: [...connection, '-d', sourceDb, '-Fc'] });
  if (!Buffer.isBuffer(dump) || dump.length < 1024 || !dump.subarray(0, 5).equals(Buffer.from('PGDMP'))) {
    throw new Error('Invalid custom-format dump');
  }
  const key = crypto.randomBytes(32);
  let input;
  try {
    const archive = sealDump(dump, key);
    dump.fill(0);
    input = openDump(archive, key);
    run({ tool: 'pg_restore', password: target.password, input,
      args: [...connection, '-d', destinationDb, '--exit-on-error', '--single-transaction'] });
  } finally {
    dump.fill(0);
    input?.fill(0);
    key.fill(0);
  }
}

async function withClient(connectionString, work) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  client.on('error', () => { /* never include credentials or driver diagnostics */ });
  try {
    await client.connect();
    return await work(client);
  } finally {
    await client.end();
  }
}

function hashProof(proof) {
  return crypto.createHash('sha256').update(JSON.stringify(proof)).digest('hex');
}

async function checkRestoredRole(url, name, role, password) {
  const runtime = new URL(url);
  runtime.username = role;
  runtime.password = password;
  const check = async client => {
    const probe = createReadinessProbe({ pool: client });
    return probe.check();
  };
  // No ACLs are carried in the archive. Prove that the check rejects the
  // freshly restored database before provisioning the disposable role.
  if (await withClient(runtime.href, check)) throw new Error('Unexpected read access before grants');
  const grant = spawnSync('psql', [
    '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'runtime_role=' + role, '-v', 'database_name=' + name,
    '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql'),
  ], { env: psqlEnvironment(url), stdio: 'ignore', timeout: 30000 });
  if (grant.error || grant.status !== 0) throw new Error('Isolated restore grants failed');
  await runFullRuntimeDbPreflight({ databaseUrl: runtime.href });
  if (!await withClient(runtime.href, check)) throw new Error('Restored application role is not ready');
}

// The ordinary CI database has synthetic business data but no operator ledger.
// Exercise the actual migrator independently, never backfill a fabricated ledger.
async function verifyReferenceRestore(target, admin, run) {
  const role = 'fac_restore_' + crypto.randomBytes(12).toString('hex');
  const password = crypto.randomBytes(32).toString('hex');
  const roleSql = await admin.query(
    "SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD %L', $1::text, $2::text) AS sql",
    [role, password]);
  await admin.query(roleSql.rows[0].sql);
  try {
    return await withRestoreDatabase(admin, async sourceName => {
      const sourceUrl = restoredDatabaseUrl(target.raw, sourceName);
      const marker = crypto.randomBytes(32).toString('hex');
      const before = await withClient(sourceUrl, async client => {
        await prepareDedicatedDatabase({ client, confirmation: CONFIRMATION });
        await verifyAppliedMigrations(client, sourceName);
        // Synthetic metadata only. No real file, customer or live tenant.
        await client.query(
          `INSERT INTO facturations_receipt_files
             (business_id, fingerprint, mime_type, size_bytes, object_key, encryption_key_id, received_by)
           VALUES ('restore-drill', $1, 'application/pdf', 10, $1, 'synthetic', $2)`,
          [marker, crypto.randomUUID()]);
        return hashProof(await captureDatabaseProof(client));
      });
      return withRestoreDatabase(admin, async name => {
        archiveRoundTrip(target, sourceName, name, run);
        const url = restoredDatabaseUrl(target.raw, name);
        const ledger = await withClient(url, async client => {
          const result = await verifyAppliedMigrations(client, name);
          if (hashProof(await captureDatabaseProof(client)) !== before) throw new Error('Reference restore differs');
          return result;
        });
        await checkRestoredRole(url, name, role, password);
        const runtimeUrl = new URL(url);
        runtimeUrl.username = role;
        runtimeUrl.password = password;
        await withClient(runtimeUrl.href, async client => {
          const row = await client.query(
            'SELECT 1 FROM facturations_receipt_files WHERE business_id=$1 AND fingerprint=$2',
            ['restore-drill', marker]);
          if (row.rowCount !== 1) throw new Error('Missing synthetic marker');
        });
        return ledger;
      });
    });
  } finally {
    await admin.query('DROP ROLE ' + role);
  }
}

async function runDrill(run = runDockerPostgresTool) {
  if (process.env.FACTURATIONS_DATABASE_URL || process.env.FACTURATIONS_MIGRATION_DATABASE_URL) {
    throw new Error('Refusing drill with application or operator connection settings');
  }
  const target = validateTestDatabaseUrl(process.env.FACTURATIONS_TEST_DATABASE_URL);
  return withClient(adminDatabaseUrl(target.raw), async admin => {
    const before = await withClient(target.raw, client => captureDatabaseProof(client));
    const proof = hashProof(before);
    await withRestoreDatabase(admin, async name => {
      archiveRoundTrip(target, SOURCE_DB, name, run);
      await withClient(restoredDatabaseUrl(target.raw, name), async client => {
        if (hashProof(await captureDatabaseProof(client)) !== proof) throw new Error('Restored schema or rows differ');
      });
    });
    const ledger = await verifyReferenceRestore(target, admin, run);
    return { ...before.totals, proof, ledger };
  });
}

if (require.main === module) {
  runDrill().then(({ tables, rows, proof, ledger }) => {
    console.info('PASS: isolated PostgreSQL backup/restore drill restored ' + tables + ' tables and ' + rows +
      ' rows; proof SHA-256 ' + proof);
    console.info('PASS: separate restored ledger ' + ledger.applied + '/' + ledger.total +
      ', application role denied before grants, privileges and readiness verified after grants.');
    console.info('Synthetic CI evidence only. Production recovery remains unverified.');
  }).catch(() => {
    console.error('FAIL: isolated PostgreSQL backup/restore drill');
    process.exitCode = 1;
  });
}

module.exports = {
  SOURCE_DB, RESTORE_DB, validateTestDatabaseUrl, restoredDatabaseUrl, adminDatabaseUrl,
  captureTableProof, captureDatabaseProof, withRestoreDatabase, sealDump, openDump, runDrill,
};
