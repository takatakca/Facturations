'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTaxRate, validateItem, CatalogError, createCatalogStore } = require('../src/catalog-store');

const rate = (extra = {}) => ({ taxCode: 'tps', labelFr: 'TPS', labelEn: 'GST', rateMilliPercent: 5000, active: true, ...extra });
const item = (extra = {}) => ({ nameFr: 'Service fictif', nameEn: 'Fictional service', unitPriceMinor: 12500, active: true, ...extra });
const code = fn => { try { fn(); } catch (e) { return e.code; } return null; };

test('tax rates: legal TPS 5 % and TVQ 9.975 % accepted, code normalised', () => {
  assert.equal(validateTaxRate(rate()).taxCode, 'TPS');
  assert.equal(validateTaxRate(rate({ taxCode: 'TVQ', labelFr: 'TVQ', labelEn: 'QST', rateMilliPercent: 9975 })).rateMilliPercent, 9975);
  assert.equal(validateTaxRate(rate({ taxCode: 'EXEMPT', labelFr: 'Exonéré', labelEn: 'Exempt', rateMilliPercent: 0 })).rateMilliPercent, 0);
});

test('tax rates: the Wave inversion (TPS 9.975 % / TVQ 5 %) is refused by code and by label', () => {
  assert.equal(code(() => validateTaxRate(rate({ rateMilliPercent: 9975 }))), 'ILLEGAL_QUEBEC_RATE');
  assert.equal(code(() => validateTaxRate(rate({ taxCode: 'TVQ', labelFr: 'TVQ', labelEn: 'QST', rateMilliPercent: 5000 }))), 'ILLEGAL_QUEBEC_RATE');
  assert.equal(code(() => validateTaxRate(rate({ taxCode: 'X1', labelFr: 'TVQ', labelEn: 'Sales', rateMilliPercent: 5000 }))), 'ILLEGAL_QUEBEC_RATE');
  assert.equal(code(() => validateTaxRate(rate({ taxCode: 'X2', labelFr: 'Taxe', labelEn: 'GST', rateMilliPercent: 9975 }))), 'ILLEGAL_QUEBEC_RATE');
});

test('tax rates: bounds, types and control characters', () => {
  for (const bad of [{ rateMilliPercent: -1 }, { rateMilliPercent: 100001 }, { rateMilliPercent: 5.5 }, { rateMilliPercent: '5000' }]) {
    assert.equal(code(() => validateTaxRate(rate({ taxCode: 'OTH', labelFr: 'Autre', labelEn: 'Other', ...bad }))), 'INVALID_RATE');
  }
  assert.equal(code(() => validateTaxRate(rate({ taxCode: 'bad code!' }))), 'INVALID_TAX_CODE');
  assert.equal(code(() => validateTaxRate(rate({ labelFr: 'TPS\u0000' }))), 'INVALID_LABEL');
  assert.equal(code(() => validateTaxRate(rate({ active: 'yes' }))), 'INVALID_ACTIVE');
  assert.equal(code(() => validateTaxRate(null)), 'INVALID_TAX_RATE');
});

test('catalog items: integer cents CAD only, bounded fields, unique tax codes', () => {
  assert.equal(validateItem(item()).unitPriceMinor, 12500);
  assert.deepEqual([...validateItem(item({ defaultTaxCodes: ['tps', 'tvq'] })).defaultTaxCodes], ['TPS', 'TVQ']);
  for (const bad of [-1, 1.5, '100', 10000000000, NaN]) {
    assert.equal(code(() => validateItem(item({ unitPriceMinor: bad }))), 'INVALID_PRICE');
  }
  assert.equal(code(() => validateItem(item({ currency: 'USD' }))), 'INVALID_CURRENCY');
  assert.equal(code(() => validateItem(item({ defaultTaxCodes: ['TPS', 'tps'] }))), 'INVALID_TAX_CODES');
  assert.equal(code(() => validateItem(item({ defaultTaxCodes: new Array(9).fill('A') }))), 'INVALID_TAX_CODES');
  assert.equal(code(() => validateItem(item({ nameFr: '' }))), 'INVALID_NAME');
  assert.equal(code(() => validateItem(item({ description: 'x'.repeat(1001) }))), 'INVALID_DESCRIPTION');
});

test('store: construction and non-owner credentials fail closed before any query', async () => {
  assert.throws(() => createCatalogStore({ pool: {}, businessId: 'b' }), TypeError);
  const pool = { query() { throw new Error('must not query'); }, connect() { throw new Error('must not connect'); } };
  const store = createCatalogStore({ pool, businessId: 'tenant' });
  await assert.rejects(store.saveTaxRate({ sessionToken: 'bad', ownerId: 'bad', ...rate() }),
    e => e instanceof CatalogError && e.code === 'OWNER_REQUIRED' && e.statusCode === 403);
  await assert.rejects(store.saveCatalogItem({ sessionToken: 'bad', ownerId: 'bad', kind: 'SERVICE', ...item() }),
    e => e.code === 'OWNER_REQUIRED');
  await assert.rejects(store.getCatalogItem('not-a-uuid'), e => e.code === 'INVALID_ID');
  await assert.rejects(store.listCatalogItems({ limit: 0 }), e => e.code === 'INVALID_LIMIT');
});
