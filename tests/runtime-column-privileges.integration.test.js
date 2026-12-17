'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { Client } = require('pg');
const { prepareDedicatedDatabase, CONFIRMATION } = require('../src/dedicated-db-migrator');
const { psqlEnvironment } = require('../scripts/prepare-dedicated-database');
const { verifyRuntimePrivileges } = require('../scripts/verify-runtime-db-privileges');
const { verifyAppliedMigrations } = require('../scripts/verify-applied-migrations');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

test('runtime matrix rejects extra column grants and sequence drift on disposable PostgreSQL', {
  skip: !DATABASE, timeout: 120000,
}, async t => {
  const url = new URL(DATABASE);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  assert.equal(url.search, '');
  const db = 'facturations_test_columns_' + randomBytes(6).toString('hex');
  const role = 'fact_columns_' + randomBytes(6).toString('hex');
  const password = randomBytes(24).toString('hex');
  const admin = new Client({ connectionString: DATABASE });
  await admin.connect();
  url.pathname = '/' + db;
  const owner = new Client({ connectionString: url.href });
  let runtime;
  let created = false;
  try {
    await admin.query('CREATE DATABASE ' + db);
    created = true;
    await owner.connect();
    await prepareDedicatedDatabase({
      client: owner, confirmation: CONFIRMATION, runtimeRole: role, runtimePassword: password,
    });
    const grants = spawnSync('psql', [
      '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'runtime_role=' + role, '-v', 'database_name=' + db,
      '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql'),
    ], { env: psqlEnvironment(url.href) });
    assert.equal(grants.status, 0, 'apply runtime grants using psql');
    url.username = role;
    url.password = password;
    runtime = new Client({ connectionString: url.href });
    await runtime.connect();
    const verify = () => verifyRuntimePrivileges({ pool: runtime });
    assert.equal((await verify()).passed, true);
    // Keep all privileges valid so that only a real inventory check catches drift.
    for (const [label, change, undo] of [
      ['extra sequence with ordinary grants',
        'CREATE SEQUENCE public.unrelated_seq; GRANT USAGE, SELECT ON SEQUENCE public.unrelated_seq TO ' + role,
        'DROP SEQUENCE public.unrelated_seq'],
      ['renamed sequence with unchanged permissions and count',
        'ALTER SEQUENCE public.invoice_audit_events_id_seq RENAME TO unrelated_seq',
        'ALTER SEQUENCE public.unrelated_seq RENAME TO invoice_audit_events_id_seq'],
      ['replaced identity sequence with the same name',
        'ALTER TABLE public.invoice_audit_events ALTER COLUMN id DROP IDENTITY; ' +
        'CREATE SEQUENCE public.invoice_audit_events_id_seq; ' +
        'GRANT USAGE, SELECT ON SEQUENCE public.invoice_audit_events_id_seq TO ' + role,
        'DROP SEQUENCE public.invoice_audit_events_id_seq; ' +
        'ALTER TABLE public.invoice_audit_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY; ' +
        'GRANT USAGE, SELECT ON SEQUENCE public.invoice_audit_events_id_seq TO ' + role],
    ]) {
      await t.test(label, async () => {
        await owner.query(change);
        try {
          await assert.rejects(verify(), { code: 'RUNTIME_SEQUENCE_INVENTORY_CHANGED' });
          await assert.rejects(verifyAppliedMigrations(owner, db), { message: 'PUBLIC_INVENTORY_MISMATCH' });
        } finally {
          await owner.query(undo);
        }
      });
    }
    assert.equal((await verify()).sequences, 10);
    const ledger = await verifyAppliedMigrations(owner, db);
    assert.equal(ledger.total, 63);
    assert.equal(ledger.applied, ledger.total - 1);
    assert.equal(ledger.rls, 'OFF_STAGED_063');
    await owner.query('ALTER TABLE facturations_staff_totp ADD COLUMN future_field text');
    for (const [grant, relation, grantee = role] of [
      ['SELECT(filename)', 'facturations_schema_migrations'],
      ['SELECT(token_hash)', 'facturations_mfa_recovery_authorizations', 'PUBLIC'],
      ['INSERT(event_type)', 'facturations_mfa_recovery_events'],
      ['UPDATE(business_id)', 'facturations_issued_invoices'],
      ['REFERENCES(id)', 'invoice_customers'],
      ['UPDATE(paid_cents)', 'facturations_payment_evidence_summary'],
      ['INSERT(active)', 'facturations_staff_totp'],
      ['UPDATE(future_field)', 'facturations_staff_totp'],
    ]) {
      await t.test(grant + ' on ' + relation, async () => {
        const target = grant + ' ON public.' + relation;
        await owner.query('GRANT ' + target + ' TO ' + grantee);
        try {
          await assert.rejects(verify(), { code: 'RUNTIME_UNEXPECTED_COLUMN_PRIVILEGE_' + relation });
        } finally {
          await owner.query('REVOKE ' + target + ' FROM ' + grantee);
        }
      });
    }
    await owner.query('REVOKE UPDATE(active) ON facturations_staff_totp FROM ' + role);
    await assert.rejects(verify(), { code: 'RUNTIME_TOTP_COLUMN_UPDATE_REQUIRED_active' });
    await owner.query('GRANT UPDATE(active) ON facturations_staff_totp TO ' + role);
    assert.equal((await verify()).passed, true);
  } finally {
    await runtime?.end();
    await owner.end();
    try {
      if (created) {
        await admin.query('DROP DATABASE IF EXISTS ' + db + ' WITH (FORCE)');
        await admin.query('DROP ROLE IF EXISTS ' + role);
      }
    } finally {
      await admin.end();
    }
  }
});
