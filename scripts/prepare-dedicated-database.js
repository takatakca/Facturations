'use strict';

// Operator command (server console only):
//   node scripts/prepare-dedicated-database.js --confirm=APPLY_FACTURATIONS_MIGRATIONS
// 063 is deferred unless owner separately adds --confirm-rls=ENABLE_FACTURATIONS_TENANT_RLS
//
// Environment (never commit these values):
//   FACTURATIONS_MIGRATION_DATABASE_URL  owner/migrator URL of the DEDICATED database
//   FACTURATIONS_RUNTIME_DB_ROLE         optional runtime LOGIN role (e.g. facturations_app)
//   FACTURATIONS_RUNTIME_DB_PASSWORD     its password (>= 24 characters), required with the role
//
// Applies the locked migrations, then (when a runtime role is given) creates
// or updates that role and applies ops/runtime-db-grants.sql through psql.
// Prints no URL, host, role password or credential.

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { operatorTarget, psqlEnvironment } = require('./operator-database-target');
const { CONFIRMATION, RLS_CONFIRMATION, prepareDedicatedDatabase } = require('../src/dedicated-db-migrator');

function argument(name) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find(value => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

async function main() {
  const databaseUrl = (process.env.FACTURATIONS_MIGRATION_DATABASE_URL || '').trim();
  const runtimeRole = (process.env.FACTURATIONS_RUNTIME_DB_ROLE || '').trim() || null;
  const runtimePassword = process.env.FACTURATIONS_RUNTIME_DB_PASSWORD || null;

  const options = operatorTarget(databaseUrl, process.env.FACTURATIONS_DATABASE_URL, runtimeRole);
  if (argument('confirm') !== CONFIRMATION) throw new Error('CONFIRMATION_REQUIRED');
  // Prove the second client's trust chain before the first write, not after
  // migrations have already committed. Only the optional grant phase needs it.
  const grantEnv = runtimeRole ? psqlEnvironment(databaseUrl) : null;
  if (grantEnv) {
    const probe = spawnSync('psql', [
      '-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'database_name=' + options.database,
      '-v', 'operator_name=' + options.user,
    ], {
      env: grantEnv, encoding: 'utf8', timeout: 15000,
      input: "SELECT current_database() = :'database_name' AND current_user = :'operator_name';",
    });
    if (probe.status !== 0 || probe.stdout.trim() !== 't') throw new Error('PSQL_TARGET_UNVERIFIED');
  }
  const client = new Client({ ...options, connectionTimeoutMillis: 10000 });
  client.on('error', () => { /* Never print connection details. */ });
  await client.connect();
  let result;
  try {
    const target = await client.query(
      'SELECT current_database() = $1 AND current_user = $2 AS ok', [options.database, options.user]);
    if (target.rows[0]?.ok !== true) throw new Error('TARGET_MISMATCH');
    result = await prepareDedicatedDatabase({
      client,
      confirmation: argument('confirm'),
      runtimeRole,
      runtimePassword: runtimeRole ? runtimePassword : null,
      rlsConfirmation: argument('confirm-rls'),
      log: line => console.info(line),
    });
  } finally {
    await client.end();
  }

  if (runtimeRole) {
    const grants = spawnSync('psql', [
      '-X', '-w', '-q',
      '-v', 'ON_ERROR_STOP=1',
      '-v', `runtime_role=${runtimeRole}`,
      '-v', `database_name=${result.database}`,
      '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql'),
    ], { env: grantEnv, encoding: 'utf8' });
    if (grants.status !== 0) {
      throw new Error('RUNTIME_GRANTS_FAILED');
    }
  }

  console.info(`PASS: dedicated database ready — migrations ${result.totalApplied}/${result.lockedThrough} applied` +
    ` (${result.applied.length} new); runtime role ${result.runtimeRole}` +
    (runtimeRole ? '; least-privilege grants applied' : '') +
    (result.deferred.length ? '; RLS activation deferred=' + result.deferred.join(',') : ''));
  console.info('Next: start the app with FACTURATIONS_DATABASE_URL set to the RUNTIME role, then run `npm run check:runtime-db`.');
}

if (require.main === module) {
  main().catch((error) => {
    // Driver messages and schema details can contain private data.
    const safe = new Set(['CONFIRMATION_REQUIRED', 'RLS_CONFIRMATION_REQUIRED', 'RLS_RUNTIME_ROLE_REQUIRED',
      'RLS_STAGING_REQUIRED', 'UNSAFE_MIGRATION_TARGET', 'TARGET_MISMATCH',
      'PSQL_TARGET_UNVERIFIED', 'RUNTIME_GRANTS_FAILED', 'RUNTIME_ROLE_INVALID', 'RUNTIME_PASSWORD_INVALID',
      'RUNTIME_ROLE_EQUALS_MIGRATOR', 'FOREIGN_SCHEMA_DETECTED', 'UNTRACKED_FACTURATIONS_SCHEMA',
      'INTERRUPTED_MIGRATION', 'MIGRATION_LEDGER_DRIFT', 'MIGRATION_FAILED', 'MIGRATION_CONTENT_DRIFT',
      'MIGRATION_SET_DRIFT', 'MIGRATION_LOCK_INVALID', 'DATABASE_URL_REQUIRED', 'DATABASE_URL_INVALID']);
    console.error('FAIL: ' + (safe.has(error.message) ? error.message : 'PREPARATION_FAILED'));
    console.error(`Usage: node scripts/prepare-dedicated-database.js --confirm=${CONFIRMATION} [--confirm-rls=${RLS_CONFIRMATION}]`);
    process.exitCode = 1;
  });
}

module.exports = { psqlEnvironment };
