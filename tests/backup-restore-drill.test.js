'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {
  SOURCE_DB,
  RESTORE_DB,
  validateTestDatabaseUrl,
  restoredDatabaseUrl,
  adminDatabaseUrl,
  captureTableProof,
  withRestoreDatabase,
  sealDump,
  openDump,
}=require('../scripts/backup-restore-drill');

test('backup drill accepts only the exact disposable localhost database',()=>{
  const raw='postgresql://postgres:test-only@127.0.0.1:5432/facturations_test';
  const target=validateTestDatabaseUrl(raw);
  assert.equal(target.host,'127.0.0.1');
  assert.equal(target.port,'5432');
  assert.equal(target.username,'postgres');
  assert.equal(target.password,'test-only');
  assert.equal(new URL(restoredDatabaseUrl(raw)).pathname,'/'+RESTORE_DB);
  assert.equal(new URL(adminDatabaseUrl(raw)).pathname,'/postgres');
  assert.equal(SOURCE_DB,'facturations_test');

  for(const invalid of [
    '',
    'not-a-url',
    'postgresql://postgres:test-only@example.test:5432/facturations_test',
    'postgresql://postgres:test-only@127.0.0.1:5432/production',
    'postgresql://postgres:test-only@127.0.0.1:5433/facturations_test',
    'postgresql://127.0.0.1:5432/facturations_test',
    'https://postgres:test-only@127.0.0.1:5432/facturations_test',
    raw + '?database=another_test',
    raw + '?host=example.test',
    raw + '#unrelated',
  ]){
    assert.throws(()=>validateTestDatabaseUrl(invalid));
  }
});

test('the encrypted dump rejects a changed archive, tag or key before restore', () => {
  const { randomBytes } = require('node:crypto');
  const key = randomBytes(32);
  const bytes = Buffer.from('synthetic database archive');
  const envelope = sealDump(bytes, key);
  assert.deepEqual(openDump(envelope, key), bytes);
  assert.notDeepEqual(envelope.data, bytes);
  assert.throws(() => openDump(envelope, randomBytes(32)));
  for (const field of ['nonce', 'tag', 'data']) {
    const changed = Buffer.from(envelope[field]);
    changed[0] ^= 1;
    assert.throws(() => openDump({ ...envelope, [field]: changed }, key));
  }
});

test('the drill never replaces an existing target or cleans up a database it failed to create', async () => {
  const queries = [];
  const admin = { async query(sql) { queries.push(sql); throw new Error('collision'); } };
  await assert.rejects(withRestoreDatabase(admin, async () => assert.fail('unexpected restore')), /collision/);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /^CREATE DATABASE facturations_restore_test_[a-f0-9]{24}$/);
});

test('cleanup applies only to the unique database created by that run, including failed restores', async () => {
  const queries = [];
  const admin = { async query(sql) { queries.push(sql); } };
  const names = [];
  for (let i = 0; i < 2; i++) {
    await assert.rejects(withRestoreDatabase(admin, async name => {
      names.push(name);
      throw new Error('failed on purpose');
    }), /failed on purpose/);
  }
  assert.notEqual(names[0], names[1]);
  assert.deepEqual(queries, names.flatMap(n => ['CREATE DATABASE ' + n, 'DROP DATABASE ' + n]));
});

test('the backup proof detects changed values with equal counts, ignores insertion order and hides data',
  { skip: !process.env.FACTURATIONS_TEST_DATABASE_URL }, async () => {
    const { Client } = require('pg');
    const target = validateTestDatabaseUrl(process.env.FACTURATIONS_TEST_DATABASE_URL);
    const client = new Client({ connectionString: target.raw });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query('CREATE TEMP TABLE proof_rows (id int, note text)');
      const snapshot = () => captureTableProof(client, 'proof_rows', 'pg_temp');
      await client.query("INSERT INTO proof_rows VALUES (1,'synthetic-A'),(2,'synthetic-B')");
      const first = await snapshot();
      await client.query("DELETE FROM proof_rows");
      await client.query("INSERT INTO proof_rows VALUES (2,'synthetic-B'),(1,'synthetic-A')");
      assert.deepEqual(await snapshot(), first);
      await client.query("UPDATE proof_rows SET note='synthetic-C' WHERE id=1");
      const changed = await snapshot();
      assert.equal(first.count, '2');
      assert.equal(changed.count, first.count);
      assert.notEqual(changed.sha256, first.sha256);
      assert.doesNotMatch(JSON.stringify(first), /synthetic/);
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  });
