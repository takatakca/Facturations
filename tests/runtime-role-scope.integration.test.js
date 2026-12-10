'use strict';
// Périmètre du rôle d'exécution (PostgreSQL jetable, psql) après migrations + droits : aucun attribut dangereux,
// aucune appartenance à un autre rôle, pas de CREATE ni de tables temporaires, pas de SET ROLE, pas de COPY PROGRAM,
// séquences en lecture/usage seulement, aucun accès au catalogue des mots de passe. Complète les tests de droits par
// table. Ne prouve ni la production ni le rôle propriétaire.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { prepareDedicatedDatabase } = require('../src/dedicated-db-migrator');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

test('rôle d\'exécution : périmètre minimal (attributs, appartenances, CREATE/TEMP, SET ROLE, séquences, catalogue)', { skip: !DATABASE, timeout: 60000 }, async () => {
  const base = new URL(DATABASE);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
  const name = `facturations_test_scope_${crypto.randomBytes(6).toString('hex')}`;
  const role = `fact_scope_${crypto.randomBytes(4).toString('hex')}`;
  const password = crypto.randomBytes(24).toString('base64url');
  const urlFor = (user, pw) => { const u = new URL(DATABASE); u.pathname = `/${name}`; if (user) { u.username = user; u.password = pw; } return u.toString(); };
  const admin = new Client({ connectionString: DATABASE });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const owner = new Client({ connectionString: urlFor() });
  await owner.connect();
  let rt = null;
  try {
    await prepareDedicatedDatabase({ client: owner, confirmation: 'APPLY_FACTURATIONS_MIGRATIONS', runtimeRole: role, runtimePassword: password });
    const grants = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', `runtime_role=${role}`, '-v', `database_name=${name}`,
      '-h', base.hostname, '-p', base.port || '5432', '-U', decodeURIComponent(base.username), '-d', name,
      '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql')], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(base.password) } });
    assert.equal(grants.status, 0, 'psql grants');

    const attrs = (await owner.query('SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit FROM pg_roles WHERE rolname=$1', [role])).rows[0];
    assert.deepEqual({ ...attrs, rolinherit: undefined }, { rolcanlogin: true, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolinherit: undefined });
    const memberships = (await owner.query('SELECT count(*)::int AS n FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member WHERE r.rolname = $1', [role])).rows[0].n;
    assert.equal(memberships, 0, 'aucune appartenance (pg_execute_server_program, pg_read_server_files… exclus)');

    assert.deepEqual((await owner.query(
      `SELECT has_database_privilege($1, $2, 'CONNECT') AS connect, has_database_privilege($1, $2, 'CREATE') AS dbcreate,
              has_database_privilege($1, $2, 'TEMPORARY') AS temp, has_schema_privilege($1, 'public', 'USAGE') AS usage,
              has_schema_privilege($1, 'public', 'CREATE') AS screate`, [role, name])).rows[0],
      { connect: true, dbcreate: false, temp: false, usage: true, screate: false });

    // Séquences : usage/lecture seulement, jamais UPDATE (setval). Exception écrite : la séquence des événements de
    // récupération MFA (cérémonie d'opérateur) n'est pas utilisable par le rôle d'exécution.
    const OPERATOR_ONLY = ['facturations_mfa_recovery_events_id_seq'];
    const seqs = (await owner.query(
      `SELECT c.relname AS name, has_sequence_privilege($1, c.oid, 'UPDATE') AS upd, has_sequence_privilege($1, c.oid, 'USAGE') AS usage
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'S' AND n.nspname = 'public' ORDER BY 1`, [role])).rows;
    assert.ok(seqs.length >= 5, `séquences: ${seqs.length}`);
    assert.deepEqual(seqs.filter((x) => x.upd).map((x) => x.name), [], 'aucune séquence modifiable par setval');
    assert.deepEqual(seqs.filter((x) => !x.usage).map((x) => x.name), OPERATOR_ONLY, 'seules les séquences réservées à l\'opérateur sont inutilisables');

    rt = new Client({ connectionString: urlFor(role, password) });
    await rt.connect();
    await assert.rejects(rt.query('CREATE TEMP TABLE scope_probe (id int)'), /permission denied/);
    await assert.rejects(rt.query('CREATE SCHEMA scope_probe'), /permission denied/);
    await assert.rejects(rt.query('SET ROLE postgres'), /permission denied/);
    await assert.rejects(rt.query("COPY (SELECT 1) TO PROGRAM 'true'"), /permission denied|must be superuser/);
    await assert.rejects(rt.query('SELECT rolpassword FROM pg_authid'), /permission denied/);
    await assert.rejects(rt.query('CREATE ROLE scope_probe_role'), /permission denied/);
    // Lecture normale encore possible : le test n'est pas vacueux.
    assert.equal((await rt.query('SELECT 1 FROM public.invoice_customers LIMIT 0')).rowCount, 0);
  } finally {
    if (rt) await rt.end();
    await owner.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  }
});
