'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { withTenantTransaction } = require('../src/tenant-transaction');

function fakePool({ contextBusinessId } = {}) {
  const calls = [];
  let released = 0;
  let releaseError = null;
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("set_config('app.business_id'")) {
        return { rows: [{ business_id: contextBusinessId || params[0] }] };
      }
      if (sql === 'SELECT payload') return { rows: [{ payload: 'synthetic-ok' }] };
      return { rows: [] };
    },
    release(error) { released += 1; releaseError = error || null; },
  };
  let connects = 0;
  return {
    pool: { async connect() { connects += 1; return client; } },
    client,
    calls,
    get released() { return released; },
    get releaseError() { return releaseError; },
    get connects() { return connects; },
  };
}

test('tenant transaction sets server-derived context and runs the callback on the same client', async () => {
  const fake = fakePool();
  const result = await withTenantTransaction(fake.pool, ' tenant-a ', async client => {
    assert.equal(client, fake.client);
    const query = await client.query('SELECT payload');
    return query.rows[0].payload;
  });

  assert.equal(result, 'synthetic-ok');
  assert.deepEqual(fake.calls.map(call => call.sql), [
    'BEGIN',
    "SELECT set_config('app.business_id', $1, true) AS business_id",
    'SELECT payload',
    'COMMIT',
  ]);
  assert.deepEqual(fake.calls[1].params, ['tenant-a']);
  assert.equal(fake.released, 1);
  assert.equal(fake.releaseError, null);
});

test('tenant transaction preserves explicit read-only repeatable-read mode', async () => {
  const fake = fakePool();
  const result = await withTenantTransaction(fake.pool, 'tenant-a', async client => {
    const query = await client.query('SELECT payload');
    return query.rows[0].payload;
  }, { readOnlyRepeatableRead: true });

  assert.equal(result, 'synthetic-ok');
  assert.deepEqual(fake.calls.map(call => call.sql), [
    'BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ',
    "SELECT set_config('app.business_id', $1, true) AS business_id",
    'SELECT payload',
    'COMMIT',
  ]);
  assert.equal(fake.released, 1);
  assert.equal(fake.releaseError, null);
});

test('tenant transaction rolls back and releases the connection when work fails', async () => {
  const fake = fakePool();
  await assert.rejects(
    withTenantTransaction(fake.pool, 'tenant-a', async () => {
      throw new Error('synthetic transaction failure');
    }),
    /synthetic transaction failure/
  );
  assert.deepEqual(fake.calls.map(call => call.sql), [
    'BEGIN',
    "SELECT set_config('app.business_id', $1, true) AS business_id",
    'ROLLBACK',
  ]);
  assert.equal(fake.released, 1);
  assert.equal(fake.releaseError, null);
});

test('tenant transaction destroys the client when rollback fails', async () => {
  const rollbackFailure = new Error('synthetic rollback failure');
  let releasedWith = null;
  const client = {
    async query(sql, params) {
      if (sql.includes("set_config('app.business_id'")) {
        return { rows: [{ business_id: params[0] }] };
      }
      if (sql === 'ROLLBACK') throw rollbackFailure;
      return { rows: [] };
    },
    release(error) { releasedWith = error || null; },
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    withTenantTransaction(pool, 'tenant-a', async () => {
      throw new Error('synthetic work failure');
    }),
    /synthetic work failure/
  );
  assert.equal(releasedWith, rollbackFailure);
});

test('tenant transaction fails closed if PostgreSQL does not confirm the requested context', async () => {
  const fake = fakePool({ contextBusinessId: 'tenant-b' });
  let called = false;
  await assert.rejects(
    withTenantTransaction(fake.pool, 'tenant-a', async () => { called = true; }),
    /TENANT_CONTEXT_NOT_ESTABLISHED/
  );
  assert.equal(called, false);
  assert.equal(fake.calls.at(-1).sql, 'ROLLBACK');
  assert.equal(fake.released, 1);
  assert.equal(fake.releaseError, null);
});

test('tenant transaction rejects invalid input before acquiring a connection', async () => {
  const fake = fakePool();
  await assert.rejects(withTenantTransaction(fake.pool, '  ', async () => {}), /Dedicated business ID required/);
  await assert.rejects(withTenantTransaction(fake.pool, 'tenant-a', null), /Tenant transaction callback required/);
  await assert.rejects(
    withTenantTransaction(fake.pool, 'tenant-a', async () => {}, { readOnlyRepeatableRead: 'yes' }),
    /Tenant transaction mode must be boolean/
  );
  assert.equal(fake.connects, 0);
  assert.equal(fake.released, 0);
});

test('tenant transaction discards the client when BEGIN fails before confirmation', async () => {
  const fake = fakePool();
  const failure = new Error('synthetic BEGIN response lost');
  fake.client.query = async sql => { fake.calls.push({sql}); throw failure; };
  let invoked = 0;
  await assert.rejects(withTenantTransaction(fake.pool, 'tenant-a', async () => { invoked++; }), error => error === failure);
  assert.equal(invoked, 0);
  assert.deepEqual(fake.calls.map(call => call.sql), ['BEGIN']);
  assert.equal(fake.released, 1);
  assert.equal(fake.releaseError, failure);
});

test('tenant transaction discards the client and never retries work after ambiguous COMMIT', async () => {
  const fake = fakePool();
  const failure = new Error('synthetic COMMIT response lost');
  const query = fake.client.query.bind(fake.client);
  fake.client.query = async (sql, params) => {
    if (sql === 'COMMIT') { fake.calls.push({sql, params}); throw failure; }
    return query(sql, params);
  };
  let invoked = 0;
  await assert.rejects(withTenantTransaction(fake.pool, 'tenant-a', async () => { invoked++; }), error => error === failure);
  assert.equal(invoked, 1);
  assert.deepEqual(fake.calls.map(call => call.sql), [
    'BEGIN', "SELECT set_config('app.business_id', $1, true) AS business_id", 'COMMIT', 'ROLLBACK',
  ]);
  assert.equal(fake.released, 1);
  assert.equal(fake.releaseError, failure);
});
