'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createCatalogStore } = require('../src/catalog-store');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

async function identity(auth, invitations, role) {
  const password = 'fictional-catalog-password-2026';
  const user = await auth.createPendingStaff({ email: `${crypto.randomUUID()}@example.test`, password, role });
  const invite = await invitations.issueInvitation({ staffId: user.id });
  await invitations.redeemInvitation({ token: invite.token, password });
  const session = await auth.authenticate({ email: user.email, password });
  return { id: user.id, token: session.token };
}

test('catalog: isolated PostgreSQL versions, optimistic concurrency, tenant isolation, append-only, legal rates',
  { skip: !DATABASE }, async () => {
    const target = new URL(DATABASE);
    assert.ok(['localhost', '127.0.0.1'].includes(target.hostname));
    assert.equal(target.pathname, '/facturations_test');
    assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: DATABASE });
    const tenant = `catalog-${crypto.randomUUID()}`;
    const foreign = `catalog-${crypto.randomUUID()}`;
    try {
      const auth = createStaffAuthStore({ pool, businessId: tenant });
      const invites = createStaffInvitationStore({ pool, businessId: tenant });
      const owner = await identity(auth, invites, 'OWNER');
      const staff = await identity(auth, invites, 'STAFF');
      const store = createCatalogStore({ pool, businessId: tenant });
      const other = createCatalogStore({ pool, businessId: foreign });
      const as = (who, rest) => ({ sessionToken: who.token, ownerId: who.id, ...rest });

      // Taxes: legal pair created, inverted pair refused by app AND by the database.
      const tps = await store.saveTaxRate(as(owner, { taxCode: 'TPS', labelFr: 'TPS', labelEn: 'GST', rateMilliPercent: 5000, active: true }));
      await store.saveTaxRate(as(owner, { taxCode: 'TVQ', labelFr: 'TVQ', labelEn: 'QST', rateMilliPercent: 9975, active: true }));
      assert.deepEqual([tps.revision, tps.action], [1, 'CREATED']);
      await assert.rejects(store.saveTaxRate(as(owner, { taxCode: 'TPS', expectedRevision: 1, labelFr: 'TPS', labelEn: 'GST', rateMilliPercent: 9975, active: true })),
        e => e.code === 'ILLEGAL_QUEBEC_RATE');
      await assert.rejects(pool.query(
        `INSERT INTO facturations_tax_rate_versions (business_id,tax_code,revision,label_fr,label_en,rate_milli_percent,active,created_by)
         VALUES ($1,'ZZ','1','TVQ','x',5000,true,$2)`, [tenant, owner.id]), e => e.code === '23514');
      await assert.rejects(store.saveTaxRate(as(staff, { taxCode: 'OTH', labelFr: 'Autre', labelEn: 'Other', rateMilliPercent: 1000, active: true })),
        e => e.code === 'OWNER_REQUIRED' && e.statusCode === 403);
      await assert.rejects(store.saveTaxRate(as(owner, { taxCode: 'TPS', labelFr: 'TPS', labelEn: 'GST', rateMilliPercent: 5000, active: true })),
        e => e.code === 'REVISION_CONFLICT');
      assert.deepEqual((await store.listTaxRates()).map(r => [r.taxCode, r.rateMilliPercent]), [['TPS', 5000], ['TVQ', 9975]]);
      await assert.rejects(other.getTaxRate('TPS'), e => e.statusCode === 404);

      // Catalog: create, version, deactivate, conflicts, isolation.
      const sku = `SKU-${crypto.randomUUID().slice(0, 8)}`;
      const created = await store.saveCatalogItem(as(owner, { kind: 'SERVICE', sku, nameFr: 'Consultation fictive',
        nameEn: 'Fictional consulting', unitPriceMinor: 15000, defaultTaxCodes: ['TPS', 'TVQ'], active: true }));
      assert.deepEqual([created.revision, created.action], [1, 'CREATED']);
      await assert.rejects(store.saveCatalogItem(as(owner, { kind: 'PRODUCT', sku: sku.toLowerCase(), nameFr: 'Doublon', nameEn: 'Dup',
        unitPriceMinor: 1, active: true })), e => e.code === 'SKU_EXISTS' && e.statusCode === 409);
      await assert.rejects(store.saveCatalogItem(as(owner, { kind: 'SERVICE', nameFr: 'Taxe inconnue', nameEn: 'Unknown tax',
        unitPriceMinor: 1, defaultTaxCodes: ['NOPE'], active: true })), e => e.code === 'UNKNOWN_TAX_CODE');
      await assert.rejects(store.saveCatalogItem(as(staff, { kind: 'SERVICE', nameFr: 'x', nameEn: 'x', unitPriceMinor: 1, active: true })),
        e => e.code === 'OWNER_REQUIRED');
      const v2 = await store.saveCatalogItem(as(owner, { id: created.id, expectedRevision: 1, nameFr: 'Consultation fictive',
        nameEn: 'Fictional consulting', unitPriceMinor: 17500, defaultTaxCodes: ['TPS', 'TVQ'], active: true }));
      assert.deepEqual([v2.revision, v2.action], [2, 'UPDATED']);
      await assert.rejects(store.saveCatalogItem(as(owner, { id: created.id, expectedRevision: 1, nameFr: 'x', nameEn: 'x',
        unitPriceMinor: 1, active: true })), e => e.code === 'REVISION_CONFLICT' && e.statusCode === 409);
      await assert.rejects(store.saveCatalogItem(as(owner, { id: created.id, expectedRevision: 2, sku: 'CHANGED', nameFr: 'x', nameEn: 'x',
        unitPriceMinor: 1, active: true })), e => e.code === 'IMMUTABLE_IDENTITY');
      const current = await store.getCatalogItem(created.id);
      assert.equal(current.unitPriceMinor, 17500);
      assert.equal(current.revision, 2);
      const defaults = await store.resolveLineDefaults(created.id);
      assert.deepEqual(defaults.taxes.map(t => t.rateMilliPercent), [5000, 9975]);
      await assert.rejects(other.getCatalogItem(created.id), e => e.statusCode === 404);
      await assert.rejects(other.saveCatalogItem({ sessionToken: owner.token, ownerId: owner.id, id: created.id, expectedRevision: 2,
        nameFr: 'x', nameEn: 'x', unitPriceMinor: 1, active: true }), e => e.code === 'OWNER_REQUIRED');

      // Concurrent edits from the same revision: exactly one wins.
      const racers = await Promise.allSettled([3, 4].map(price => store.saveCatalogItem(as(owner, { id: created.id, expectedRevision: 2,
        nameFr: 'Course', nameEn: 'Race', unitPriceMinor: price, active: true }))));
      assert.equal(racers.filter(r => r.status === 'fulfilled').length, 1);
      assert.ok(racers.find(r => r.status === 'rejected').reason.code === 'REVISION_CONFLICT');

      // Deactivation hides it from the default list, keeps history, blocks line defaults.
      await store.saveCatalogItem(as(owner, { id: created.id, expectedRevision: 3, nameFr: 'Course', nameEn: 'Race',
        unitPriceMinor: 3, active: false }));
      assert.equal((await store.listCatalogItems()).some(i => i.id === created.id), false);
      assert.equal((await store.listCatalogItems({ includeInactive: true, query: sku.slice(0, 6) })).length, 1);
      await assert.rejects(store.resolveLineDefaults(created.id), e => e.code === 'ITEM_INACTIVE');
      const history = await pool.query('SELECT count(*)::int AS n FROM facturations_catalog_item_versions WHERE business_id=$1 AND item_id=$2', [tenant, created.id]);
      assert.equal(history.rows[0].n, 4);

      // Append-only: no UPDATE / DELETE, even as table owner.
      for (const sql of ['UPDATE facturations_catalog_item_versions SET unit_price_minor=1 WHERE business_id=$1',
        'DELETE FROM facturations_tax_rate_versions WHERE business_id=$1', 'DELETE FROM facturations_catalog_items WHERE business_id=$1']) {
        await assert.rejects(pool.query(sql, [tenant]), e => e.code === '23514');
      }
    } finally {
      await pool.end();
    }
  });
