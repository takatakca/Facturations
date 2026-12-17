'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { verifyAppliedMigrations } = require('../scripts/verify-applied-migrations');
const { loadLock } = require('../scripts/verify-migration-integrity');
const { DedicatedDbMigrationError, prepareDedicatedDatabase, RLS_CONFIRMATION } = require('../src/dedicated-db-migrator');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const CONFIRM = 'APPLY_FACTURATIONS_MIGRATIONS';
const code = expected => error => error instanceof DedicatedDbMigrationError && error.code === expected;

function urlFor(name) {
  const url = new URL(DATABASE);
  url.pathname = `/${name}`;
  return url.toString();
}

async function withScratchDatabase(run) {
  const name = `facturations_test_migrator_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: DATABASE });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const client = new Client({ connectionString: urlFor(name) });
  await client.connect();
  try {
    await run(client, name);
  } finally {
    await client.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  }
}

test('dedicated database preparation on disposable PostgreSQL', { skip: !DATABASE }, async (t) => {
  const url = new URL(DATABASE);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.equal(url.search, '');
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  const total = loadLock().migrations.length;
  const stagedTotal = total - 1;

  await t.test('fresh database refuses one-shot 063 authorization before staged 061-062', async () => {
    await withScratchDatabase(async (client) => {
      const role = `fact_gate_${crypto.randomBytes(4).toString('hex')}`;
      await assert.rejects(
        prepareDedicatedDatabase({
          client,
          confirmation: CONFIRM,
          runtimeRole: role,
          runtimePassword: crypto.randomBytes(24).toString('base64url'),
          rlsConfirmation: RLS_CONFIRMATION,
        }),
        code('RLS_STAGING_REQUIRED')
      );
      const ledger = await client.query(
        'SELECT count(*)::integer AS n FROM facturations_schema_migrations'
      );
      assert.equal(ledger.rows[0].n, 0);
      assert.equal((await client.query(
        "SELECT to_regclass('public.invoice_drafts') AS t"
      )).rows[0].t, null);
    });
  });

  await t.test('fresh database: applies every locked migration once, then is idempotent', async () => {
    await withScratchDatabase(async (client) => {
      const first = await prepareDedicatedDatabase({ client, confirmation: CONFIRM });
      assert.equal(first.schema, 'FRESH');
      assert.equal(first.applied.length, stagedTotal);
      assert.equal(first.totalApplied, stagedTotal);
      assert.deepEqual(first.deferred, ['063_enable_tenant_rls.sql']);
      assert.equal(first.runtimeRole, 'SKIPPED');
      const again = await prepareDedicatedDatabase({ client, confirmation: CONFIRM });
      assert.equal(again.schema, 'TRACKED');
      assert.deepEqual(again.applied, []);
      const ledger = await client.query('SELECT count(*)::integer AS n FROM facturations_schema_migrations WHERE state=$1', ['APPLIED']);
      assert.equal(ledger.rows[0].n, stagedTotal);
      const drafts = await client.query("SELECT to_regclass('public.invoice_drafts') AS t");
      assert.equal(drafts.rows[0].t, 'invoice_drafts');
    });
  });

  await t.test('read-only operator verification rejects false positives and never repairs them', async () => {
    await withScratchDatabase(async (client, name) => {
      const verify = () => verifyAppliedMigrations(client, name);
      const ledger = 'public.facturations_schema_migrations';
      await assert.rejects(verify(), { message: 'PUBLIC_INVENTORY_MISMATCH' });
      await prepareDedicatedDatabase({ client, confirmation: CONFIRM });
      await assert.rejects(verifyAppliedMigrations(client, name + '_other'), { message: 'TARGET_MISMATCH' });
      const original = await client.query('SELECT * FROM ' + ledger + ' ORDER BY sequence');
      await client.query('SET default_transaction_read_only = on');
      const proof = await verify();
      assert.equal(proof.applied, stagedTotal);
      assert.equal(proof.total, total);
      assert.equal(proof.rls, 'OFF_STAGED_063');
      assert.match(proof.proofSha256, /^[a-f0-9]{64}$/);
      await client.query('RESET default_transaction_read_only');
      assert.deepEqual((await client.query('SELECT * FROM ' + ledger + ' ORDER BY sequence')).rows, original.rows);

      await client.query('CREATE TABLE facturations_unexpected (id int)');
      await assert.rejects(verify(), { message: 'PUBLIC_INVENTORY_MISMATCH' });
      await client.query('DROP TABLE facturations_unexpected');
      await client.query('CREATE SCHEMA shadow');
      await client.query('ALTER TABLE ' + ledger + ' SET SCHEMA shadow');
      await client.query('CREATE VIEW ' + ledger + ' AS SELECT * FROM shadow.facturations_schema_migrations');
      await assert.rejects(verify(), { message: 'PUBLIC_INVENTORY_MISMATCH' });
      await client.query('DROP VIEW ' + ledger);
      await client.query('ALTER TABLE shadow.facturations_schema_migrations SET SCHEMA public');

      await client.query("UPDATE " + ledger + " SET state='STARTED' WHERE sequence=$1", [stagedTotal]);
      await assert.rejects(verify(), { message: 'INTERRUPTED_MIGRATION' });
      await client.query("UPDATE " + ledger + " SET state='APPLIED', applied_at=NULL WHERE sequence=$1", [stagedTotal]);
      await assert.rejects(verify(), { message: 'MIGRATION_DATE_MISSING' });
      await client.query("UPDATE " + ledger + " SET applied_at=now(), git_blob_sha1='wrong' WHERE sequence=$1", [stagedTotal]);
      await assert.rejects(verify(), { message: 'MIGRATION_CONTENT_DRIFT' });
      await client.query('DELETE FROM ' + ledger + ' WHERE sequence=$1', [stagedTotal]);
      await assert.rejects(verify(), { message: 'MIGRATIONS_PENDING' });
      assert.equal((await client.query('SELECT * FROM ' + ledger)).rowCount, stagedTotal - 1);
    });
  });

  await t.test('063 remains deferred until the second explicit confirmation and then applies once', async () => {
    await withScratchDatabase(async (client) => {
      const role=`fact_rls_${crypto.randomBytes(4).toString('hex')}`;
      try {
        const staged=await prepareDedicatedDatabase({client,confirmation:CONFIRM,runtimeRole:role,runtimePassword:crypto.randomBytes(24).toString('base64url')});
        assert.equal(staged.totalApplied,stagedTotal);assert.deepEqual(staged.deferred,['063_enable_tenant_rls.sql']);
        assert.equal((await client.query("SELECT count(*) FILTER (WHERE relrowsecurity)::integer AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='business_id' AND a.attnum>0 AND NOT a.attisdropped)")).rows[0].n,0);
        const activated=await prepareDedicatedDatabase({client,confirmation:CONFIRM,runtimeRole:role,runtimePassword:crypto.randomBytes(24).toString('base64url'),rlsConfirmation:RLS_CONFIRMATION});
        assert.equal(activated.totalApplied,total);assert.deepEqual(activated.deferred,[]);
        assert.equal((await client.query("SELECT count(*) FILTER (WHERE relrowsecurity AND NOT relforcerowsecurity)::integer AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='business_id' AND a.attnum>0 AND NOT a.attisdropped)")).rows[0].n,58);
      } finally { await client.query(`DROP ROLE IF EXISTS ${role}`); }
    });
  });
  await t.test('runtime role is created least-privileged and its password can be rotated', async () => {
    await withScratchDatabase(async (client) => {
      const role = `fact_rt_${crypto.randomBytes(4).toString('hex')}`;
      try {
        const created = await prepareDedicatedDatabase({ client, confirmation: CONFIRM,
          runtimeRole: role, runtimePassword: crypto.randomBytes(24).toString('base64url') });
        assert.equal(created.runtimeRole, 'CREATED');
        const attrs = await client.query(
          'SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1',
          [role]);
        assert.deepEqual(attrs.rows[0], { rolcanlogin: true, rolsuper: false, rolcreatedb: false,
          rolcreaterole: false, rolreplication: false, rolbypassrls: false });
        const updated = await prepareDedicatedDatabase({ client, confirmation: CONFIRM,
          runtimeRole: role, runtimePassword: crypto.randomBytes(24).toString('base64url') });
        assert.equal(updated.runtimeRole, 'UPDATED');
      } finally {
        await client.query(`DROP ROLE IF EXISTS ${role}`);
      }
    });
  });

  await t.test('refuses a foreign (TAKATAK-like) database without touching it', async () => {
    await withScratchDatabase(async (client) => {
      await client.query('CREATE TABLE profiles (id uuid PRIMARY KEY)');
      await assert.rejects(prepareDedicatedDatabase({ client, confirmation: CONFIRM }), code('FOREIGN_SCHEMA_DETECTED'));
      const ledger = await client.query("SELECT to_regclass('public.facturations_schema_migrations') AS t");
      assert.equal(ledger.rows[0].t, null);
    });
  });

  await t.test('refuses an interrupted run and a schema created outside the ledger', async () => {
    await withScratchDatabase(async (client) => {
      await prepareDedicatedDatabase({ client, confirmation: CONFIRM });
      await client.query("UPDATE facturations_schema_migrations SET state='STARTED' WHERE sequence=$1", [stagedTotal]);
      await assert.rejects(prepareDedicatedDatabase({ client, confirmation: CONFIRM }), code('INTERRUPTED_MIGRATION'));
    });
    const legacy = new Client({ connectionString: DATABASE });
    await legacy.connect();
    try {
      // The shared test database was built by setup-test-db.js, without a ledger.
      await assert.rejects(prepareDedicatedDatabase({ client: legacy, confirmation: CONFIRM }),
        code('UNTRACKED_FACTURATIONS_SCHEMA'));
    } finally {
      await legacy.end();
    }
  });
});
