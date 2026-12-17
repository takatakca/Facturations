'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { connectionOptions, verifyAppliedMigrations, ledgerSummary } = require('../scripts/verify-applied-migrations');

test('operator connection uses verified TLS off loopback and rejects ambiguous targets', () => {
  const remote = 'postgresql://owner:synthetic@example.test/dedicated';
  const local = 'postgres://owner:synthetic@127.0.0.1:5432/disposable';
  assert.deepEqual(connectionOptions(remote).ssl, { rejectUnauthorized: true });
  assert.equal(connectionOptions(local).ssl, false);
  assert.deepEqual(connectionOptions(local + '?sslmode=verify-full').ssl, { rejectUnauthorized: true });
  assert.throws(() => connectionOptions(remote, 'postgres://owner:other@example.test/dedicated'));
  assert.throws(() => connectionOptions(undefined));
  for (const option of ['sslmode=no-verify', 'sslmode=disable', 'host=localhost', 'user=other',
    'dbname=other', 'sslmode=verify-full&sslmode=disable', 'options=unsafe']) {
    assert.throws(() => connectionOptions(remote + '?' + option));
  }
});

test('the operator CLI does not print a connection string or credentials on failure', () => {
  const result = spawnSync(process.execPath, [require.resolve('../scripts/verify-applied-migrations')], {
    env: { FACTURATIONS_MIGRATION_DATABASE_URL: 'postgresql://demo:synthetic@example.test/db?sslmode=disable' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'FAIL: UNSAFE_MIGRATION_TARGET');
});

test('the operator check always ends a failed read with a rollback', async () => {
  const calls = [];
  const client = { async query(sql) {
    calls.push(sql);
    if (sql.startsWith('SELECT')) throw new Error('simulated interruption');
  } };
  await assert.rejects(verifyAppliedMigrations(client, 'synthetic'), /simulated interruption/);
  assert.equal(calls[0], 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.ok(calls.slice(1, -1).every(sql => /^(SET LOCAL|SELECT) /.test(sql)));
  assert.equal(calls.at(-1), 'ROLLBACK');
});

test('ledger counters separate a clean prefix, a gap, and a malformed or excessive sample', () => {
  const { migrations } = require('../scripts/verify-migration-integrity').verifyMigrationIntegrity();
  const rows = migrations.map(m => ({
    sequence: m.sequence, filename: m.file, git_blob_sha1: m.sha1, state: 'APPLIED', dated: true,
  }));
  const n = rows.length;
  const summary = input => ledgerSummary(migrations, input);
  const clean = length => ({
    observed: length, capped: false, verifiedPrefix: length, gaps: 0,
    duplicates: 0, outOfRange: 0, wrongName: 0, wrongHash: 0, notApplied: 0, invalidDate: 0,
  });
  for (let length = 0; length <= n; length++) {
    assert.deepEqual(summary(rows.slice(0, length)), clean(length));
  }
  const gap = rows.filter(row => row.sequence !== 47);
  assert.deepEqual(summary(gap), { ...clean(n - 1), verifiedPrefix: 46, gaps: 1 });
  const partial = rows.slice(0, n - 1);
  partial[1] = { ...partial[1], dated: false };
  assert.deepEqual(summary(partial), { ...clean(n - 1), verifiedPrefix: 1, invalidDate: 1 });
  const capped = { ...clean(n), observed: n + 1, capped: true };
  assert.deepEqual(summary([...rows, rows.at(-1)]), { ...capped, duplicates: 1 });
  assert.deepEqual(summary([...rows, { ...rows.at(-1), sequence: n + 1 }]), { ...capped, outOfRange: 1 });
});
