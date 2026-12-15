'use strict';
// Piste d'audit à ajout seul, vue du rôle d'exécution (PostgreSQL jetable, psql) : après migrations + droits
// minimaux, le rôle ne peut ni UPDATE ni DELETE aucune table d'événements/d'audit. Complète les déclencheurs
// d'immuabilité des migrations (testés ailleurs) : même un bogue applicatif ne pourrait pas réécrire l'historique.
// Ne prouve ni la base de production ni les droits du rôle propriétaire (migrations).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { prepareDedicatedDatabase } = require('../src/dedicated-db-migrator');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

test('aucune table d\'événements/d\'audit n\'est modifiable ou supprimable par le rôle d\'exécution', { skip: !DATABASE, timeout: 60000 }, async () => {
  const base = new URL(DATABASE);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
  const name = `facturations_test_audit_${crypto.randomBytes(6).toString('hex')}`;
  const role = `fact_audit_${crypto.randomBytes(4).toString('hex')}`;
  const password = crypto.randomBytes(24).toString('base64url');
  const urlFor = (user, pw) => { const u = new URL(DATABASE); u.pathname = `/${name}`; if (user) { u.username = user; u.password = pw; } return u.toString(); };
  const admin = new Client({ connectionString: DATABASE });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const owner = new Client({ connectionString: urlFor() });
  await owner.connect();
  let runtime = null;
  try {
    await prepareDedicatedDatabase({ client: owner, confirmation: 'APPLY_FACTURATIONS_MIGRATIONS', runtimeRole: role, runtimePassword: password });
    const grants = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', `runtime_role=${role}`, '-v', `database_name=${name}`,
      '-h', base.hostname, '-p', base.port || '5432', '-U', decodeURIComponent(base.username), '-d', name,
      '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql')], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(base.password) } });
    assert.equal(grants.status, 0, 'psql grants');

    const tables = (await owner.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' AND (tablename LIKE '%\\_events' OR tablename='invoice_audit_events') ORDER BY 1")).rows.map((r) => r.tablename);
    assert.ok(tables.length >= 9, `tables d'événements détectées: ${tables.length}`);

    runtime = new Client({ connectionString: urlFor(role, password) });
    await runtime.connect();
    // Exception écrite : la récupération MFA est une cérémonie d'opérateur ; le rôle d'exécution n'a AUCUN droit
    // sur ses événements (ni lecture ni écriture). Toutes les autres tables d'événements sont lisibles : garde non vacueuse.
    const OPERATOR_ONLY = ['facturations_mfa_recovery_events'];
    for (const t of tables) {
      const any = (await owner.query(
        `SELECT bool_or(has_table_privilege($1, 'public.' || $2, p)) AS any FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS p`, [role, t])).rows[0].any;
      if (OPERATOR_ONLY.includes(t)) assert.equal(any, false, `${t}: réservé à l'opérateur`);
      else assert.equal((await owner.query(`SELECT has_table_privilege($1, 'public.' || $2, 'SELECT') AS s`, [role, t])).rows[0].s, true, `SELECT ${t}`);
    }
    for (const t of tables) {
      await assert.rejects(runtime.query(`UPDATE ${t} SET business_id = business_id`), /permission denied/, `UPDATE ${t}`);
      await assert.rejects(runtime.query(`DELETE FROM ${t}`), /permission denied/, `DELETE ${t}`);
      await assert.rejects(runtime.query(`TRUNCATE ${t}`), /permission denied/, `TRUNCATE ${t}`);
    }
  } finally {
    if (runtime) await runtime.end();
    await owner.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  }
});
