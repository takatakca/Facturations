'use strict';
// Enregistrements financiers immuables, vus du rôle d'exécution (PostgreSQL jetable, psql) : après migrations et
// droits minimaux, (1) seules les tables de la liste écrite peuvent être MODIFIÉES (UPDATE, même par colonne) ;
// (2) une seule table peut être SUPPRIMÉE (compteur de tentatives de connexion) ; (3) les factures émises,
// approbations, numéros natifs, preuves de paiement, écritures comptables, devis et reçus de livraison ne sont ni
// modifiables ni supprimables ni vidables. Toute nouvelle table modifiable doit être ajoutée ici sciemment.
// Ne prouve ni la production ni les droits du rôle propriétaire.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('pg');
const { prepareDedicatedDatabase } = require('../src/dedicated-db-migrator');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const UPDATABLE = [ // modifiables par conception (état de session, brouillon, fiche client, machine à états)
  'facturations_catalog_products', 'facturations_client_access_links', 'facturations_client_portal_users', 'facturations_client_sessions',
  'facturations_delivery_attempts', 'facturations_draft_workspaces', 'facturations_provider_issuance_attempts', 'facturations_staff_invitations',
  'facturations_staff_sessions', 'facturations_staff_totp', 'facturations_staff_users', 'facturations_login_attempt_limits', 'invoice_customers',
];
const DELETABLE = ['facturations_login_attempt_limits'];
const IMMUTABLE = [
  'facturations_issued_invoices', 'facturations_issued_invoice_documents', 'facturations_qualified_invoice_documents', 'facturations_draft_approvals',
  'facturations_native_invoice_numbers', 'facturations_payment_evidence', 'facturations_journal_entries', 'facturations_journal_lines',
  'facturations_journal_postings', 'facturations_quotes', 'facturations_delivery_receipts', 'facturations_issuance_authorizations',
  'facturations_draft_workspace_revisions', 'invoice_drafts',
];

test('droits d\'exécution : enregistrements financiers immuables, UPDATE et DELETE bornés à une liste écrite', { skip: !DATABASE, timeout: 60000 }, async () => {
  const base = new URL(DATABASE);
  assert.ok(['localhost', '127.0.0.1'].includes(base.hostname));
  const name = `facturations_test_immut_${crypto.randomBytes(6).toString('hex')}`;
  const role = `fact_immut_${crypto.randomBytes(4).toString('hex')}`;
  const admin = new Client({ connectionString: DATABASE });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const u = new URL(DATABASE); u.pathname = `/${name}`;
  const owner = new Client({ connectionString: u.toString() });
  await owner.connect();
  try {
    await prepareDedicatedDatabase({ client: owner, confirmation: 'APPLY_FACTURATIONS_MIGRATIONS', runtimeRole: role, runtimePassword: crypto.randomBytes(24).toString('base64url') });
    const grants = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', `runtime_role=${role}`, '-v', `database_name=${name}`,
      '-h', base.hostname, '-p', base.port || '5432', '-U', decodeURIComponent(base.username), '-d', name,
      '-f', path.join(__dirname, '..', 'ops', 'runtime-db-grants.sql')], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(base.password) } });
    assert.equal(grants.status, 0, 'psql grants');

    const rows = (await owner.query(
      `SELECT t.tablename AS t,
              has_any_column_privilege($1, 'public.' || t.tablename, 'UPDATE') AS upd,
              has_table_privilege($1, 'public.' || t.tablename, 'DELETE') AS del,
              has_table_privilege($1, 'public.' || t.tablename, 'TRUNCATE') AS trunc,
              has_table_privilege($1, 'public.' || t.tablename, 'INSERT') AS ins
         FROM pg_tables t WHERE t.schemaname = 'public' ORDER BY 1`, [role])).rows;
    assert.ok(rows.length >= 58, `tables: ${rows.length}`);
    const names = new Set(rows.map((r) => r.t));
    for (const t of [...UPDATABLE, ...DELETABLE, ...IMMUTABLE]) assert.ok(names.has(t), `table attendue absente: ${t}`);

    assert.deepEqual(rows.filter((r) => r.upd).map((r) => r.t).sort(), [...UPDATABLE].sort(), 'UPDATE: liste écrite');
    assert.deepEqual(rows.filter((r) => r.del).map((r) => r.t).sort(), [...DELETABLE].sort(), 'DELETE: liste écrite');
    assert.deepEqual(rows.filter((r) => r.trunc).map((r) => r.t), [], 'TRUNCATE: aucune');
    for (const t of IMMUTABLE) {
      const r = rows.find((x) => x.t === t);
      assert.equal(r.ins, true, `${t}: insertion possible (garde non vacueuse)`);
      assert.deepEqual([r.upd, r.del, r.trunc], [false, false, false], `${t}: immuable`);
    }
  } finally {
    await owner.end();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  }
});
