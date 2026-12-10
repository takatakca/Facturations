'use strict';
// Chaîne opérateur sur PostgreSQL jetable : base vide → /ready refuse ; ops:prepare-db (migrations verrouillées
// + rôle d'exécution à privilèges minimaux) → la sonde /ready, connectée COMME ce rôle, accepte ; le rôle ne peut
// pas faire de DDL. Prouve l'enchaînement migration → rôle → sonde, jamais la production.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { Client, Pool } = require('pg');
const { prepareDedicatedDatabase } = require('../src/dedicated-db-migrator');
const { createReadinessProbe } = require('../src/readiness-probe');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const CONFIRM = 'APPLY_FACTURATIONS_MIGRATIONS';
const urlFor = (name, user, password) => {
  const u = new URL(DATABASE);
  u.pathname = `/${name}`;
  if (user) { u.username = user; u.password = password; }
  return u.toString();
};

test('base vide → 503 ; après ops:prepare-db → /ready accepte avec le rôle d\'exécution ; aucun DDL', { skip: !DATABASE, timeout: 60000 }, async () => {
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(DATABASE).hostname));
  const name = `facturations_test_chain_${crypto.randomBytes(6).toString('hex')}`;
  const role = `fact_chain_${crypto.randomBytes(4).toString('hex')}`;
  const password = crypto.randomBytes(24).toString('base64url');
  const admin = new Client({ connectionString: DATABASE });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const owner = new Client({ connectionString: urlFor(name) });
  await owner.connect();
  let pool = null;
  try {
    // 1. Base vide : la sonde propriétaire refuse (tables absentes).
    const emptyPool = new Pool({ connectionString: urlFor(name), max: 1 });
    try { assert.equal(await createReadinessProbe({ pool: emptyPool }).check(), false); } finally { await emptyPool.end(); }

    // 2. ops:prepare-db avec rôle d'exécution.
    const done = await prepareDedicatedDatabase({ client: owner, confirmation: CONFIRM, runtimeRole: role, runtimePassword: password });
    assert.equal(done.schema, 'FRESH');
    assert.equal(done.runtimeRole, 'CREATED');

    // 2b. Avant les droits : le rôle d'exécution NE passe PAS la sonde (le test n'est pas vacueux).
    pool = new Pool({ connectionString: urlFor(name, role, password), max: 1 });
    const probe = createReadinessProbe({ pool });
    assert.equal(await probe.check(), false);

    // 2c. Droits minimaux : appliqués à part par psql, exactement comme scripts/prepare-dedicated-database.js.
    const target = new URL(urlFor(name));
    const grants = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', `runtime_role=${role}`, '-v', `database_name=${name}`,
      '-h', target.hostname, '-p', target.port || '5432', '-U', decodeURIComponent(target.username), '-d', name,
      '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql')], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(target.password) } });
    assert.equal(grants.status, 0, 'psql grants');

    // 3. Sonde connectée comme le rôle d'exécution : 200 côté application.
    assert.equal(await probe.check(), true);

    // 4. Le rôle d'exécution ne crée ni ne supprime rien.
    await assert.rejects(pool.query('CREATE TABLE chain_probe_should_fail (id int)'), /permission denied/);
    await assert.rejects(pool.query('DROP TABLE public.invoice_customers'), /must be owner|permission denied/);

    // 5. Drainage : la sonde refuse de nouveau.
    probe.markDraining();
    assert.equal(await probe.check(), false);
  } finally {
    if (pool) await pool.end();
    await owner.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  }
});
