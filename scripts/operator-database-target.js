'use strict';

// Use the same strict target for ledger inspection, preparation and psql.
// Never pass a raw URL to a second parser after checking it here.
const { databaseTarget } = require('../src/postgres-runtime-security');

function rejectTarget() {
  throw new Error('UNSAFE_MIGRATION_TARGET');
}

function parseTarget(raw) {
  const target = databaseTarget(raw);
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  const user = decodeURIComponent(url.username);
  const port = Number(url.port || 5432);
  const modes = url.searchParams.getAll('sslmode');
  if (!host || !port || !user || !target.database ||
      [host, user, target.database].some(value => /[\x00-\x1f\x7f]/u.test(value)) ||
      /[%/,]/u.test(host) || target.database.includes('/') ||
      [...url.searchParams.keys()].some(key => key !== 'sslmode') ||
      modes.length > 1) rejectTarget();
  return { host, user, port, database: target.database, password: decodeURIComponent(url.password),
    loopback: target.loopback, mode: modes[0] };
}

function operatorTarget(raw, runtime, runtimeRole) {
  const { host, port, database, user, password, loopback, mode } = parseTarget(raw);
  if (mode !== undefined && mode !== 'verify-full' && !(loopback && mode === 'disable')) rejectTarget();
  if (runtimeRole && user === runtimeRole) rejectTarget();
  if (runtime) {
    // Only compare identities. Never use the runtime URL for an operator connection.
    const app = parseTarget(runtime);
    if (app.user === user || app.host !== host || app.port !== port || app.database !== database ||
        (runtimeRole && runtimeRole !== app.user)) rejectTarget();
  }
  return { host, port, database, user, password,
    ssl: loopback && mode !== 'verify-full' ? false : { rejectUnauthorized: true } };
}

function psqlEnvironment(databaseUrl) {
  const target = operatorTarget(databaseUrl);
  const env = {
    PATH: process.env.PATH,
    PGHOST: target.host,
    PGPORT: String(target.port),
    PGUSER: target.user,
    PGPASSWORD: target.password,
    PGDATABASE: target.database,
    PGCONNECT_TIMEOUT: '10',
    PGSSLMODE: target.ssl ? 'verify-full' : 'disable',
  };
  if (target.ssl && process.env.PGSSLROOTCERT) env.PGSSLROOTCERT = process.env.PGSSLROOTCERT;
  return env;
}

module.exports = { operatorTarget, psqlEnvironment };
