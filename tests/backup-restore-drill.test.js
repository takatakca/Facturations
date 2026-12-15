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
  captureColumnProof,
  withReceiptPool,
  captureAccessProof,
  captureDatabaseProof,
  withRestoreDatabase,
  sealDump,
  openDump,
  requireGithubActionsContext,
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

test('backup/restore drill refuses execution outside the Facturations ci.yml test job', () => {
  const base = {
    GITHUB_ACTIONS: 'true',
    CI: 'true',
    GITHUB_RUN_ID: '123',
    GITHUB_REPOSITORY: 'takatakca/Facturations',
    GITHUB_WORKFLOW_REF: 'takatakca/Facturations/.github/workflows/ci.yml@refs/heads/main',
    GITHUB_JOB: 'test',
    GITHUB_EVENT_NAME: 'push',
  };
  assert.throws(() => requireGithubActionsContext({}), /Facturations ci.yml test job/);
  assert.throws(() => requireGithubActionsContext({ ...base, GITHUB_REPOSITORY: 'other/repo' }), /Facturations ci.yml test job/);
  assert.throws(() => requireGithubActionsContext({ ...base, GITHUB_WORKFLOW_REF: 'takatakca/Facturations/.github/workflows/other.yml@refs/heads/main' }), /Facturations ci.yml test job/);
  assert.throws(() => requireGithubActionsContext({ ...base, GITHUB_JOB: 'other' }), /Facturations ci.yml test job/);
  assert.throws(() => requireGithubActionsContext({ ...base, GITHUB_EVENT_NAME: 'workflow_dispatch' }), /Facturations ci.yml test job/);
  assert.doesNotThrow(() => requireGithubActionsContext(base));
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

test('the backup proof distinguishes column rules even when restored tables are empty',
  { skip: !process.env.FACTURATIONS_TEST_DATABASE_URL }, async () => {
    const { Client } = require('pg');
    const target = validateTestDatabaseUrl(process.env.FACTURATIONS_TEST_DATABASE_URL);
    const client = new Client({ connectionString: target.raw });
    await client.connect();
    try {
      await client.query('BEGIN');
      async function snapshot({ length = 64, scale = 2, mode = 'ALWAYS', offset = 1 } = {}) {
        await client.query(`CREATE TEMP TABLE proof_columns (
          id bigint GENERATED ${mode} AS IDENTITY,
          marker char(${length}), amount numeric(12,${scale}),
          derived bigint GENERATED ALWAYS AS (id + ${offset}) STORED
        )`);
        const { rows: [temp] } = await client.query(
          'SELECT nspname FROM pg_catalog.pg_namespace WHERE oid=pg_my_temp_schema()');
        const columns = await captureColumnProof(client, temp.nspname, 'proof_columns');
        await client.query('DROP TABLE pg_temp.proof_columns');
        assert.equal(columns.length, 4);
        return columns;
      }
      const baseline = await snapshot();
      assert.deepEqual(await snapshot(), baseline);
      assert.notDeepEqual(await snapshot({ length: 65 }), baseline);
      assert.notDeepEqual(await snapshot({ scale: 3 }), baseline);
      assert.notDeepEqual(await snapshot({ mode: 'BY DEFAULT' }), baseline);
      assert.notDeepEqual(await snapshot({ offset: 2 }), baseline);
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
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

test('both restore comparisons include the public access metadata in their database proof', async () => {
  const pool = { async query(sql, params) {
    if (sql.includes('relrowsecurity') || sql.includes('pg_policies')) {
      assert.deepEqual(params, ['public']);
      return { rows: [{ marker: sql.includes('relrowsecurity') ? 'relation' : 'policy' }] };
    }
    return { rows: [] };
  } };
  const proof = await captureDatabaseProof(pool);
  assert.deepEqual(proof.access, {
    relations: [{ marker: 'relation' }],
    policies: [{ marker: 'policy' }],
  });
});

test('restore proof detects policy, RLS and view option drift independently of row content and object IDs',
  { skip: !process.env.FACTURATIONS_TEST_DATABASE_URL }, async () => {
    const { Client } = require('pg');
    const target = validateTestDatabaseUrl(process.env.FACTURATIONS_TEST_DATABASE_URL);
    const client = new Client({ connectionString: target.raw });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query('CREATE TEMP TABLE proof_tenant (business_id int)');
      await client.query('CREATE TEMP VIEW proof_summary AS SELECT business_id FROM proof_tenant');
      const { rows: [namespace] } = await client.query(
        'SELECT nspname FROM pg_namespace WHERE oid = pg_my_temp_schema()');
      const read = () => captureAccessProof(client, namespace.nspname);
      const initial = await read();
      assert.deepEqual(initial.relations.map(r => r.name), ['proof_summary', 'proof_tenant']);
      assert.deepEqual(initial.policies, []);
      const policy = 'CREATE POLICY proof_policy ON proof_tenant USING (business_id = 1) WITH CHECK (business_id = 2)';
      await client.query(policy);
      const staged = await read();
      assert.notDeepEqual(staged, initial);
      assert.deepEqual(staged.policies[0].roles, ['public']);
      assert.equal(staged.policies[0].cmd, 'ALL');
      assert.equal(staged.policies[0].permissive, 'PERMISSIVE');
      await client.query('DROP POLICY proof_policy ON proof_tenant');
      await client.query(policy);
      assert.deepEqual(await read(), staged);
      for (const change of [
        'ALTER POLICY proof_policy ON proof_tenant USING (business_id = 3)',
        'ALTER POLICY proof_policy ON proof_tenant WITH CHECK (business_id = 4)',
        'ALTER POLICY proof_policy ON proof_tenant TO CURRENT_USER',
        'ALTER TABLE proof_tenant ENABLE ROW LEVEL SECURITY',
        'ALTER TABLE proof_tenant FORCE ROW LEVEL SECURITY',
        'ALTER VIEW proof_summary SET (security_invoker = true)',
      ]) {
        await client.query('SAVEPOINT drift');
        await client.query(change);
        assert.notDeepEqual(await read(), staged, change);
        await client.query('ROLLBACK TO drift');
        assert.deepEqual(await read(), staged);
      }
      for (const clause of ['AS RESTRICTIVE', 'FOR UPDATE']) {
        await client.query('SAVEPOINT semantics');
        await client.query('DROP POLICY proof_policy ON proof_tenant');
        await client.query(policy.replace('ON proof_tenant', 'ON proof_tenant ' + clause));
        assert.notDeepEqual(await read(), staged, clause);
        await client.query('ROLLBACK TO semantics');
      }
      await client.query('ALTER VIEW proof_summary SET (security_invoker=true, security_barrier=true)');
      const options = await read();
      await client.query('ALTER VIEW proof_summary SET (security_invoker=true)');
      assert.deepEqual(await read(), options);
    } finally {
      await client.query('ROLLBACK');
      await client.end();
    }
  });

test('receipt work can borrow and release a pooled connection twice and closes the pool on failure',
  { skip: !process.env.FACTURATIONS_TEST_DATABASE_URL }, async () => {
    const target = validateTestDatabaseUrl(process.env.FACTURATIONS_TEST_DATABASE_URL);
    let used;
    await assert.rejects(withReceiptPool(target.raw, async pool => {
      used = pool;
      for (let i = 0; i < 2; i++) {
        const client = await pool.connect();
        try {
          assert.equal((await client.query('SELECT 1 AS ok')).rows[0].ok, 1);
        } finally {
          client.release();
        }
      }
      throw new Error('synthetic receipt failure');
    }), /synthetic receipt failure/);
    assert.equal(used.totalCount, 0);
    await assert.rejects(used.connect(), /after calling end/);
  });
