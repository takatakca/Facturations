'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { withTenantTransaction } = require('../src/tenant-transaction');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

test('disposable PostgreSQL: transaction-local tenant context does not leak across A → B → A or rollback',
  { skip: !DATABASE }, async () => {
    const url = new URL(DATABASE);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    assert.equal(url.pathname, '/facturations_test');
    assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);

    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: DATABASE, max: 1, connectionTimeoutMillis: 1000 });
    const tenantA = 'context-a-' + crypto.randomUUID();
    const tenantB = 'context-b-' + crypto.randomUUID();

    async function contextAfterTransaction() {
      const result = await pool.query(
        "SELECT NULLIF(current_setting('app.business_id', true), '') AS business_id"
      );
      return result.rows[0].business_id;
    }

    try {
      for (const tenant of [tenantA, tenantB, tenantA]) {
        const seen = await withTenantTransaction(pool, tenant, async client => {
          const result = await client.query(
            "SELECT current_setting('app.business_id', true) AS business_id"
          );
          assert.equal(result.rows[0].business_id, tenant);
          return result.rows[0].business_id;
        });
        assert.equal(seen, tenant);
        assert.equal(await contextAfterTransaction(), null);
      }

      await assert.rejects(
        withTenantTransaction(pool, tenantA, async client => {
          const result = await client.query(
            "SELECT current_setting('app.business_id', true) AS business_id"
          );
          assert.equal(result.rows[0].business_id, tenantA);
          throw new Error('synthetic rollback after tenant context');
        }),
        /synthetic rollback after tenant context/
      );
      assert.equal(await contextAfterTransaction(), null);
    } finally {
      await pool.end();
    }
  });
