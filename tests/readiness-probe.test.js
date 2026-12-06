'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createReadinessProbe } = require('../src/readiness-probe');

const PING = 'SELECT 1 AS ok';
const SCHEMA = 'SELECT 1 FROM public.invoice_customers AS c ' +
  'CROSS JOIN public.facturations_catalog_products AS p ' +
  'CROSS JOIN public.facturations_catalog_product_events AS e LIMIT 0';

test('readiness requires PostgreSQL and runtime-accessible migrated invoicing/catalog tables', async () => {
  const queries = [];
  const pool = { async query(sql) {
    queries.push(sql);
    if (sql === PING) return { rows: [{ ok: 1 }] };
    assert.equal(sql, SCHEMA);
    return { rows: [] }; // Zero-row query checks schema and grants without reading customer data.
  } };
  const probe = createReadinessProbe({ pool });
  assert.equal(await probe.check(), true);
  assert.deepEqual(queries, [PING, SCHEMA]);
  probe.markDraining();
  assert.equal(await probe.check(), false);
  assert.deepEqual(queries, [PING, SCHEMA], 'draining must not query PostgreSQL');
});

test('readiness refuses a database without catalog migration or SELECT grants', async () => {
  for (const code of ['42P01', '42501']) {
    const queries = [];
    const probe = createReadinessProbe({ pool: { async query(sql) {
      queries.push(sql);
      if (sql === PING) return { rows: [{ ok: 1 }] };
      assert.equal(sql, SCHEMA);
      const error = new Error('synthetic PostgreSQL detail must stay private');
      error.code = code;
      throw error;
    } } });
    assert.equal(await probe.check(), false);
    assert.deepEqual(queries, [PING, SCHEMA]);
  }
});

test('readiness refuses invalid / unresponsive ping without probing customer tables', async () => {
  let calls = 0;
  const probe = createReadinessProbe({ pool: { async query(sql) {
    calls += 1;
    assert.equal(sql, PING);
    return { rows: [{ ok: 0 }] };
  } } });
  assert.equal(await probe.check(), false);
  assert.equal(calls, 1);
});

test('readiness hides PostgreSQL connection failures', async () => {
  const probe = createReadinessProbe({
    pool: { async query() { throw new Error('synthetic connection string detail'); } },
  });
  assert.equal(await probe.check(), false);
});

test('readiness probe requires a PostgreSQL-like pool', () => {
  assert.throws(() => createReadinessProbe(), /PostgreSQL pool/);
});

test('readiness in-flight PostgreSQL ping fails closed once draining starts', async () => {
  let resolveQuery;
  let calls = 0;
  const probe = createReadinessProbe({
    pool: { query(sql) {
      assert.equal(sql, PING);
      calls++;
      return new Promise(resolve => { resolveQuery = resolve; });
    } },
  });

  const inFlight = probe.check();
  assert.equal(calls, 1);
  assert.equal(typeof resolveQuery, 'function');
  probe.markDraining();
  resolveQuery({ rows: [{ ok: 1 }] });
  assert.equal(await inFlight, false, 'a late ping must not turn readiness green');
  assert.equal(await probe.check(), false);
  assert.equal(calls, 1, 'no schema query after draining');
});

test('readiness fails closed when SIGTERM arrives during the catalog schema check', async () => {
  let resolveSchema;
  const queries = [];
  const probe = createReadinessProbe({ pool: { query(sql) {
    queries.push(sql);
    if (sql === PING) return Promise.resolve({ rows: [{ ok: 1 }] });
    assert.equal(sql, SCHEMA);
    return new Promise(resolve => { resolveSchema = resolve; });
  } } });
  const inFlight = probe.check();
  // Await one event-loop microtask so the second async query begins.
  await Promise.resolve();
  assert.equal(typeof resolveSchema, 'function');
  probe.markDraining();
  resolveSchema({ rows: [] });
  assert.equal(await inFlight, false);
  assert.deepEqual(queries, [PING, SCHEMA]);
});

test('readiness in-flight failures remain false without leaking query errors', async () => {
  let rejectQuery;
  const probe = createReadinessProbe({
    pool: { query() {
      return new Promise((_resolve, reject) => { rejectQuery = reject; });
    } },
  });
  const inFlight = probe.check();
  probe.markDraining();
  rejectQuery(new Error('synthetic database credentials must not leak'));
  assert.equal(await inFlight, false);
});
