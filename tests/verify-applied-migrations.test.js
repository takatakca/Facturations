'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { connectionOptions, verifyAppliedMigrations } = require('../scripts/verify-applied-migrations');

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
