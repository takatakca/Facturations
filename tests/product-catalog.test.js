'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateCatalogProduct, CatalogError } = require('../src/product-catalog-store');
const { parsePrice, renderCatalog, csrfFor } = require('../src/browser-product-catalog');

const draft = (changes = {}) => ({
  active: true, name: 'Consultation', sku: 'CONSULT-01',
  unitPriceCents: 12500, taxCodes: ['TPS','TVQ'], ...changes,
});

test('product validation preserves CAD cents and explicitly selected Quebec taxes', () => {
  const product = validateCatalogProduct(draft({ taxCodes: ['TVQ','TPS'] }));
  assert.deepEqual(product.taxCodes,['TPS','TVQ']);
  assert.equal(product.unitPriceCents,12500);
  assert.equal(product.currency,'CAD');
  assert.ok(Object.isFrozen(product));
  assert.equal(parsePrice('12.00'),1200);
  assert.equal(parsePrice('0.05'),5);
  assert.equal(parsePrice('9999999999.99'),999999999999);
  for (const price of ['-1','1.999','1e5','Infinity','1,20','','99999999999.00','01.00\n']) {
    assert.throws(() => parsePrice(price), CatalogError, 'bad price '+price);
  }
});

test('tax code duplication, unknown tax, invalid product and unsafe names fail closed', () => {
  for (const fields of [
    { taxCodes:['TPS','TPS'] },{taxCodes:['GST']},
    {taxCodes:['TPS','TVQ','GST']},{taxCodes:'TPS'},
    {name:'\nInjected'},{name:' '},{sku:'bad space'},
    {sku:''},{unitPriceCents:-1},{unitPriceCents:1.2},
    {active:'true'},
  ]) {
    assert.throws(() => validateCatalogProduct(draft(fields)), CatalogError);
  }
  assert.throws(() => validateCatalogProduct({ ...draft(), currency:'USD' }), CatalogError);
});

test('bilingual catalog display escapes stored product data and never exposes session tokens', () => {
  const id='11111111-1111-4111-8111-111111111111';
  const product={...draft({name:'<script>Q & A',sku:'SKU-01'}),id,revision:1,currency:'CAD'};
  const csrf=csrfFor(Buffer.alloc(32,1),'A'.repeat(43),id);
  const fr=renderCatalog({products:[product],product,lang:'fr',csrf});
  assert.match(fr,/Produits et services/);
  assert.match(fr,/TPS 5 %/);
  assert.match(fr,/TVQ 9,975 %/);
  assert.match(fr,/&lt;script&gt;Q &amp; A/);
  assert.doesNotMatch(fr,/<script>Q/);
  assert.match(fr,/name="csrf"/);
  assert.match(fr,/SAVE_PRODUCT_ONLY/);
  assert.doesNotMatch(fr,/'A'\.repeat\(43\)/);
  assert.match(renderCatalog({products:[],lang:'en',csrf}),/Products and services/);
  assert.throws(()=>renderCatalog({products:[],lang:'de',csrf}),TypeError);
});

test('ES catalog renders Spanish copy, keeps the product id in the language selector and fixed tax labels', () => {
  const csrf = 'A'.repeat(43);
  const id = '11111111-1111-4111-8111-111111111111';
  const html = renderCatalog({ products: [], product: { id, name: 'Servicio <b>', sku: null, unitPriceCents: 1000,
    taxCodes: ['GST'], active: true }, lang: 'es', csrf });
  assert.match(html, /<html lang="es"/);
  assert.match(html, /Productos y servicios/);
  assert.match(html, /TPS 5 %/);
  assert.match(html, /TVQ 9,975 %/);
  assert.match(html, /aria-current="true">Español/);
  assert.match(html, new RegExp(`products\\?lang=fr&amp;id=${id}`));
  assert.ok(!html.includes('<b>'));
});
