'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { operatorTarget, psqlEnvironment } = require('../scripts/operator-database-target');
const { connectionOptions, inventorySummary } = require('../scripts/verify-applied-migrations');
const { EXPECTED_TABLES, EXPECTED_VIEWS } = require('../scripts/verify-runtime-db-privileges');

const operator = 'postgresql://migrator:synthetic@example.test/facturations';
const runtime = 'postgresql://app:synthetic@example.test/facturations';
const local = 'postgresql://owner:synthetic@127.0.0.1:5432/disposable';
const prepare = require.resolve('../scripts/prepare-dedicated-database');
const verify = require.resolve('../scripts/verify-applied-migrations');
const confirm = '--confirm=APPLY_FACTURATIONS_MIGRATIONS';

test('operator parser binds both clients to one verified remote target', () => {
  for (const suffix of ['', '?sslmode=verify-full']) {
    const options = operatorTarget(operator + suffix, runtime, 'app');
    const env = psqlEnvironment(operator + suffix);
    assert.deepEqual(options.ssl, { rejectUnauthorized: true });
    assert.equal(env.PGSSLMODE, 'verify-full');
    assert.equal(env.PGHOST, options.host);
    assert.equal(env.PGPORT, String(options.port));
    assert.equal(env.PGDATABASE, options.database);
    assert.equal(env.PGUSER, options.user);
    assert.equal(env.PGPASSWORD, options.password);
    assert.deepEqual(connectionOptions(operator + suffix, runtime).ssl, options.ssl);
  }
  assert.equal(psqlEnvironment(local).PGSSLMODE, 'disable');
  assert.equal(psqlEnvironment(local + '?sslmode=verify-full').PGSSLMODE, 'verify-full');
  assert.equal(operatorTarget(local + '?sslmode=disable').ssl, false);
});

test('wrong database, host, port, login and ambiguous target parameters fail before access', () => {
  for (const other of [operator, runtime + '2', runtime.replace('example.test', 'other.test'),
    runtime.replace('.test/', '.test:5433/'), runtime + '?host=other.test',
    runtime.replace('app:', '%6Digrator:')]) {
    assert.throws(() => operatorTarget(operator, other), /UNSAFE_MIGRATION_TARGET/);
    assert.throws(() => connectionOptions(operator, other), /UNSAFE_MIGRATION_TARGET/);
  }
  for (const option of ['sslmode=disable', 'sslmode=no-verify', 'sslmode=require', 'host=localhost',
    'sslmode=verify-full&sslmode=verify-full', 'user=other', 'dbname=other', 'options=other']) {
    assert.throws(() => psqlEnvironment(operator + '?' + option), /UNSAFE_MIGRATION_TARGET/);
  }
  assert.throws(() => operatorTarget(operator, runtime, 'another'), /UNSAFE_MIGRATION_TARGET/);
  assert.throws(() => operatorTarget(operator, undefined, 'migrator'), /UNSAFE_MIGRATION_TARGET/);
});

test('both operator commands reject unsafe TLS without disclosing the URL', () => {
  for (const script of [prepare, verify]) {
    const result = spawnSync(process.execPath, [script, confirm], {
      env: { FACTURATIONS_MIGRATION_DATABASE_URL: operator + '?sslmode=no-verify' }, encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^FAIL: UNSAFE_MIGRATION_TARGET\n/);
    assert.doesNotMatch(result.stderr, /synthetic|example\.test|migrator/i);
  }
});

test('inventory sample distinguishes same-size substitutions, wrong kinds and missing ledger', () => {
  const rows = [...EXPECTED_TABLES, 'facturations_schema_migrations', ...EXPECTED_VIEWS]
    .map(relname => ({ relname, relkind: EXPECTED_VIEWS.includes(relname) ? 'v' : 'r', relpersistence: 'p' }));
  const clear = { missingTables: 0, missingViews: 0, missingLedger: false, invalid: 0, extra: 0, truncated: false };
  assert.deepEqual(inventorySummary(rows), clear);
  assert.deepEqual(inventorySummary([...rows, rows[0]]), { ...clear, extra: 1, truncated: true });
  assert.deepEqual(inventorySummary(rows.filter(r => r.relname !== 'facturations_schema_migrations')),
    { ...clear, missingLedger: true });
  rows[0].relname = 'private_unknown';
  rows[1].relkind = 'v';
  rows[2].relpersistence = 'u';
  rows.at(-1).relname = 'private_view';
  assert.deepEqual(inventorySummary(rows), { ...clear, missingTables: 1, missingViews: 1, invalid: 2, extra: 2 });
});

const source = process.env.FACTURATIONS_TEST_DATABASE_URL;
test('operator CLI prepares a disposable database, checks drift and refuses to expose object names',
  { skip: !source, timeout: 90000 }, async () => {
    const url = new URL(source);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/facturations_test');
    assert.equal(url.search, '');
    const name = 'facturations_test_target_' + randomBytes(8).toString('hex');
    const admin = new Client({ connectionString: source });
    await admin.connect();
    let created = false;
    let client;
    try {
      await admin.query('CREATE DATABASE ' + name);
      created = true;
      url.pathname = '/' + name;
      const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], {
        env: { PATH: process.env.PATH, FACTURATIONS_MIGRATION_DATABASE_URL: url.href },
        encoding: 'utf8', timeout: 20000,
      });
      assert.match(run(prepare).stderr, /^FAIL: CONFIRMATION_REQUIRED/);
      assert.match(run(verify).stderr, /"missingLedger":true/);
      // A missing psql binary must stop the optional role path before any DDL.
      const unavailable = spawnSync(process.execPath, [prepare, confirm], {
        env: { PATH: '/no-such-fixture-directory', FACTURATIONS_MIGRATION_DATABASE_URL: url.href,
          FACTURATIONS_RUNTIME_DB_ROLE: 'fixture_app', FACTURATIONS_RUNTIME_DB_PASSWORD: 'synthetic-password-for-this-fixture' },
        encoding: 'utf8',
      });
      assert.equal(unavailable.status, 1);
      assert.match(unavailable.stderr, /PSQL_TARGET_UNVERIFIED/);
      assert.match(run(verify).stderr, /"missingLedger":true/);
      const ready = run(prepare, confirm);
      assert.equal(ready.status, 0, ready.stderr);
      assert.equal(run(verify).status, 0);
      client = new Client({ connectionString: url.href });
      await client.connect();
      // The ledger exists only in this newly created disposable database.
      const ledger = 'public.facturations_schema_migrations';
      const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM ' + ledger);
      await client.query("UPDATE " + ledger +
        " SET filename='fixture_private.sql', git_blob_sha1='private_digest', state='STARTED', applied_at=NULL" +
        " WHERE sequence=$1", [n]);
      const invalid = run(verify);
      assert.equal(invalid.status, 1);
      assert.equal(invalid.stdout, '');
      assert.match(invalid.stderr, /FAIL: MIGRATION_LEDGER_DRIFT/);
      assert.doesNotMatch(invalid.stderr, /fixture_private|private_digest|facturations_test_target_/);
      const sample = JSON.parse(invalid.stderr.match(/^LEDGER_SAMPLE=(.*)$/m)[1]);
      assert.deepEqual(sample, {
        observed: n, capped: false, verifiedPrefix: n - 1, gaps: 0, duplicates: 0, outOfRange: 0,
        wrongName: 1, wrongHash: 1, notApplied: 1, invalidDate: 1,
      });

      // A short prefix takes precedence over the date check. Both facts matter.
      await client.query('DELETE FROM ' + ledger + ' WHERE sequence=$1', [n]);
      await client.query('UPDATE ' + ledger + ' SET applied_at=NULL WHERE sequence=$1', [n - 1]);
      const partial = run(verify);
      assert.equal(partial.status, 1);
      assert.match(partial.stderr, /FAIL: MIGRATIONS_PENDING/);
      assert.deepEqual(JSON.parse(partial.stderr.match(/^LEDGER_SAMPLE=(.*)$/m)[1]), {
        observed: n - 1, capped: false, verifiedPrefix: n - 2, gaps: 0, duplicates: 0, outOfRange: 0,
        wrongName: 0, wrongHash: 0, notApplied: 0, invalidDate: 1,
      });

      await client.query('ALTER TABLE public.facturations_quote_delivery_drafts RENAME TO private_synthetic_name');
      const drift = run(verify);
      assert.equal(drift.status, 1);
      assert.match(drift.stderr, /"missingTables":1/);
      assert.match(drift.stderr, /"extra":1/);
      assert.match(drift.stderr, /PUBLIC_INVENTORY_MISMATCH/);
      const refused = run(prepare, confirm);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /FOREIGN_SCHEMA_DETECTED/);
      assert.doesNotMatch(drift.stderr + refused.stderr, /private_synthetic_name|facturations_test_target_/);
      // The existing ledger error must stay hidden on ANY catalog failure.
      await client.query('CREATE VIEW public.aaa_private_one AS SELECT 1 AS id');
      await client.query('CREATE VIEW public.aaa_private_two AS SELECT 2 AS id');
      await client.query('CREATE VIEW public.aaa_private_three AS SELECT 3 AS id');
      for (const missing of [1, 0]) {
        if (!missing) {
          await client.query('ALTER TABLE public.private_synthetic_name RENAME TO facturations_quote_delivery_drafts');
        }
        const crowded = run(verify);
        assert.equal(crowded.status, 1);
        assert.equal(crowded.stdout, '');
        assert.match(crowded.stderr, /FAIL: PUBLIC_INVENTORY_MISMATCH/);
        assert.doesNotMatch(crowded.stderr, /LEDGER_SAMPLE|private_|facturations_test_target_/);
        assert.deepEqual(JSON.parse(crowded.stderr.match(/^INVENTORY_SAMPLE=(.*)$/m)[1]), {
          missingTables: missing, missingViews: 0, missingLedger: false,
          invalid: 0, extra: 1 + missing, truncated: true,
        });
      }
    } finally {
      await client?.end();
      try {
        if (created) await admin.query('DROP DATABASE ' + name);
      } finally { await admin.end(); }
    }
  });
