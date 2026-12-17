'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { createReceiptVault } = require('../src/receipt-vault');
const { createReceiptFileStore } = require('../src/receipt-file-store');
const { preflightReceiptEvidence } = require('../src/receipt-evidence-preflight');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client, Pool } = require('pg');
const { prepareDedicatedDatabase, CONFIRMATION } = require('../src/dedicated-db-migrator');
const { psqlEnvironment } = require('./prepare-dedicated-database');
const { verifyAppliedMigrations } = require('./verify-applied-migrations');
const { runFullRuntimeDbPreflight } = require('./postgres-runtime-preflight');
const { createReadinessProbe } = require('../src/readiness-probe');

const SOURCE_DB = 'facturations_test';
const RESTORE_DB = 'facturations_restore_test';
const DOCKER_IMAGE = 'postgres:16@sha256:1a6ab3f5345eb6dbe04a1349529caabdb0ab09293a09590fad07b2246bfa4b54';

function requireGithubActionsContext(env = process.env) {
  const valid = env.GITHUB_ACTIONS === 'true' &&
    env.CI === 'true' &&
    /^\d+$/.test(env.GITHUB_RUN_ID || '') &&
    env.GITHUB_REPOSITORY === 'takatakca/Facturations' &&
    typeof env.GITHUB_WORKFLOW_REF === 'string' &&
    /\.github\/workflows\/ci\.yml@/.test(env.GITHUB_WORKFLOW_REF) &&
    env.GITHUB_JOB === 'test' &&
    ['pull_request', 'push'].includes(env.GITHUB_EVENT_NAME);
  if (!valid) {
    throw new Error('Backup/restore drill is restricted to the Facturations ci.yml test job');
  }
}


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

// Empty tables cannot reveal changes to type modifiers, identity rules or
// computed values through their row hashes. Keep object OIDs out of the proof.
async function captureColumnProof(pool, schema = 'public', table = null) {
  const result = await pool.query(`
      SELECT c.table_name,c.column_name,c.ordinal_position,c.data_type,c.udt_name,
             c.is_nullable,c.column_default,c.character_maximum_length,a.atttypmod,
             c.is_identity,c.identity_generation,c.is_generated,c.generation_expression
        FROM information_schema.columns c
        JOIN pg_catalog.pg_namespace n ON n.nspname=c.table_schema
        JOIN pg_catalog.pg_class t ON t.relnamespace=n.oid AND t.relname=c.table_name
        JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attnum=c.ordinal_position
       WHERE c.table_schema=$1 AND ($2::text IS NULL OR c.table_name=$2)
       ORDER BY c.table_name,c.ordinal_position
    `, [schema, table]);
  return result.rows;
}

// Catalog OIDs and the order of option/role arrays can change across a restore.
// Compare names, policy semantics and flags even when enforcement is disabled.
async function captureAccessProof(pool, schema = 'public') {
  const relations = await pool.query(`
      SELECT c.relname AS name, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
             ARRAY(SELECT opt FROM unnest(c.reloptions) AS opt ORDER BY opt) AS options
        FROM pg_catalog.pg_class AS c
        JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm')
       ORDER BY c.relname
    `, [schema]);
  const policies = await pool.query(`
      SELECT p.tablename, p.policyname, p.permissive, p.cmd,
             ARRAY(SELECT r::text FROM unnest(p.roles) AS r ORDER BY r::text) AS roles,
             p.qual, p.with_check
        FROM pg_catalog.pg_policies AS p
       WHERE p.schemaname = $1
       ORDER BY p.tablename, p.policyname
    `, [schema]);
  return { relations: relations.rows, policies: policies.rows };
}

async function captureDatabaseProof(pool) {
  const access = await captureAccessProof(pool);
  const columns = await captureColumnProof(pool);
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
    access,
    columns,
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

// The receipt store may borrow and release its own transaction client.
// Keep migration and catalog reads on their existing dedicated connections.
async function withReceiptPool(connectionString, work) {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  pool.on('error', () => { /* do not disclose driver diagnostics */ });
  try {
    return await work(pool);
  } finally {
    await pool.end();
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

// Each object is saved in a private temporary directory. Only ciphertext
// travels between the two volumes. The DB dump contains only the metadata.
async function withPrivateDirectory(work) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'facturations-restore-'));
  try {
    return await work(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function saveReceipt(pool, original) {
  const businessId = 'restore-drill';
  const bytes = Buffer.from('%PDF-1.4\n% synthetic ' + crypto.randomUUID() + '\n%%EOF\n');
  const evidence = preflightReceiptEvidence({ businessId, bytes, filename: 'synthetic.pdf', mimeType: 'application/pdf' });
  const scope = { businessId, fingerprint: evidence.fingerprint };
  const { objectKey, keyId, ciphertext } = await withPrivateDirectory(directory => {
    const vault = createReceiptVault({ directory, keys: { original }, activeKeyId: 'original' });
    const result = vault.put({ ...scope, bytes });
    assert.equal(result.created, true);
    const ciphertext = fs.readFileSync(path.join(directory, result.objectKey));
    assert.equal(ciphertext.includes(bytes), false);
    return { ...result, ciphertext };
  });
  const store = createReceiptFileStore({ pool, businessId });
  const metadata = {
    fingerprint: scope.fingerprint, mimeType: evidence.mimeType, sizeBytes: bytes.length,
    objectKey, encryptionKeyId: keyId, receivedBy: crypto.randomUUID(),
  };
  const result = await store.recordReceipt(metadata);
  assert.equal(result.created, true);
  return { scope, bytes, ciphertext, metadata, id: result.receipt.id };
}

async function verifyReceipt(pool, saved, original, active) {
  const { scope, bytes, metadata, ciphertext, id } = saved;
  const store = createReceiptFileStore({ pool, businessId: scope.businessId });
  const row = await store.getReceipt(id);
  assert.equal(row?.fingerprint, scope.fingerprint);
  assert.equal(row.object_key, metadata.objectKey);
  assert.equal(row.encryption_key_id, metadata.encryptionKeyId);
  assert.equal(row.mime_type, metadata.mimeType);
  assert.equal(row.size_bytes, bytes.length);
  assert.equal(await createReceiptFileStore({ pool, businessId: 'other-drill' }).getReceipt(id), null);
  await withPrivateDirectory(directory => {
    const vault = createReceiptVault({ directory, keys: { original, active }, activeKeyId: 'active' });
    const target = path.join(directory, row.object_key);
    assert.throws(() => vault.get(scope), { code: 'RECEIPT_NOT_FOUND' });
    const altered = Buffer.from(ciphertext);
    altered[altered.length - 1] ^= 1;
    fs.writeFileSync(target, altered, { flag: 'wx', mode: 0o600 });
    assert.throws(() => vault.get(scope), { code: 'RECEIPT_AUTH_FAILED' });
    fs.unlinkSync(target);
    fs.writeFileSync(target, ciphertext, { flag: 'wx', mode: 0o600 });
    const incomplete = createReceiptVault({ directory, keys: { active }, activeKeyId: 'active' });
    assert.throws(() => incomplete.get(scope), { code: 'UNKNOWN_KEY_ID' });
    assert.deepEqual(vault.get(scope), bytes);
    const retry = vault.put({ ...scope, bytes });
    assert.equal(retry.created, false);
    assert.equal(retry.keyId, row.encryption_key_id);
    assert.deepEqual(fs.readFileSync(target), ciphertext);
  });
  const retry = await store.recordReceipt(metadata);
  assert.equal(retry.created, false);
  assert.equal(retry.receipt.id, id);
}

// The ordinary CI database has synthetic business data but no operator ledger.
// Exercise the actual migrator independently, never backfill a fabricated ledger.
async function verifyReferenceRestore(target, admin, run) {
  const role = 'fac_restore_' + crypto.randomBytes(12).toString('hex');
  const password = crypto.randomBytes(32).toString('hex');
  const roleSql = await admin.query(
    "SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT PASSWORD %L', $1::text, $2::text) AS sql",
    [role, password]);
  const original = crypto.randomBytes(32);
  const active = crypto.randomBytes(32);
  await admin.query(roleSql.rows[0].sql);
  try {
    return await withRestoreDatabase(admin, async sourceName => {
      const sourceUrl = restoredDatabaseUrl(target.raw, sourceName);
      const { before, saved } = await withClient(sourceUrl, async client => {
        await prepareDedicatedDatabase({ client, confirmation: CONFIRMATION });
        await verifyAppliedMigrations(client, sourceName);
        const saved = await withReceiptPool(sourceUrl, pool => saveReceipt(pool, original));
        return { before: hashProof(await captureDatabaseProof(client)), saved };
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
        await withReceiptPool(runtimeUrl.href, pool => verifyReceipt(pool, saved, original, active));
        return ledger;
      });
    });
  } finally {
    original.fill(0);
    active.fill(0);
    await admin.query('DROP ROLE ' + role);
  }
}

async function runDrill(run = runDockerPostgresTool) {
  requireGithubActionsContext();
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
    console.info('PASS: synthetic receipt restored with retained key, integrity and duplicate checks passed.');
    console.info('Synthetic CI evidence only. Production recovery remains unverified.');
  }).catch(() => {
    console.error('FAIL: isolated PostgreSQL backup/restore drill');
    process.exitCode = 1;
  });
}

module.exports = {
  SOURCE_DB, RESTORE_DB, validateTestDatabaseUrl, restoredDatabaseUrl, adminDatabaseUrl,
  captureTableProof, captureColumnProof, captureAccessProof, captureDatabaseProof, withReceiptPool, withRestoreDatabase, sealDump, openDump, requireGithubActionsContext, runDrill,
};
