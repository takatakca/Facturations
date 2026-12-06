'use strict';

const crypto = require('node:crypto');
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CODE = /^[A-Za-z0-9._-]{1,64}$/;
const LEGAL_TAX_CODES = Object.freeze(['TPS', 'TVQ']);

class CatalogError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'CatalogError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function validateCatalogProduct(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'active,name,sku,taxCodes,unitPriceCents') {
    throw new CatalogError('INVALID_PRODUCT');
  }
  const { name, sku, unitPriceCents, taxCodes, active } = input;
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 160 ||
      /[\u0000-\u001f\u007f]/u.test(name)) throw new CatalogError('INVALID_NAME');
  if (sku !== null && (typeof sku !== 'string' || !CODE.test(sku))) {
    throw new CatalogError('INVALID_SKU');
  }
  if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents < 0 ||
      unitPriceCents > 999999999999) throw new CatalogError('INVALID_PRICE');
  if (!Array.isArray(taxCodes) || taxCodes.length > 2 ||
      taxCodes.some(code => !LEGAL_TAX_CODES.includes(code)) ||
      new Set(taxCodes).size !== taxCodes.length) throw new CatalogError('INVALID_TAX_CODES');
  if (typeof active !== 'boolean') throw new CatalogError('INVALID_ACTIVE');
  return Object.freeze({
    name: name.trim(), sku, unitPriceCents,
    taxCodes: Object.freeze([...taxCodes].sort()), active,
    currency: 'CAD',
  });
}

function createCatalogStore({ pool, businessId }) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function' ||
      typeof businessId !== 'string' || !businessId.trim() ||
      businessId.trim().length > 200) throw new TypeError('Dedicated catalog pool and business required');
  const tenant = businessId.trim();

  function checkArgs(sessionToken, ownerId) {
    if (!TOKEN.test(sessionToken || '') || !UUID.test(ownerId || '')) {
      throw new CatalogError('OWNER_REQUIRED', 403);
    }
    return crypto.createHash('sha256').update(sessionToken).digest();
  }

  async function verifyOwner(client, sessionToken, ownerId) {
    const digest = checkArgs(sessionToken, ownerId);
    const result = await client.query(
      `SELECT 1 FROM facturations_staff_sessions AS s
         JOIN facturations_staff_users AS u ON u.business_id=s.business_id AND u.id=s.user_id
        WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
          AND s.revoked_at IS NULL AND s.expires_at > now()
          AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'`,
      [tenant, ownerId, digest]
    );
    if (!result.rows.length) throw new CatalogError('OWNER_REQUIRED', 403);
  }

  function rowProduct(row) {
    return Object.freeze({
      id: row.id,
      name: row.name,
      sku: row.sku,
      unitPriceCents: Number(row.unit_price_cents),
      taxCodes: Object.freeze([...(row.tax_codes || [])]),
      active: row.active,
      revision: row.revision,
      currency: row.currency,
    });
  }

  async function listProducts({ sessionToken, ownerId }) {
    const client = await pool.connect();
    try {
      await verifyOwner(client, sessionToken, ownerId);
      const result = await client.query(
        `SELECT id,name,sku,unit_price_cents,tax_codes,active,revision,currency
           FROM facturations_catalog_products WHERE business_id=$1
          ORDER BY name ASC,id ASC LIMIT 100`, [tenant]
      );
      return Object.freeze(result.rows.map(rowProduct));
    } finally { client.release(); }
  }

  async function getProduct({ sessionToken, ownerId, id }) {
    if (!UUID.test(id || '')) throw new CatalogError('INVALID_ID');
    const client = await pool.connect();
    try {
      await verifyOwner(client, sessionToken, ownerId);
      const found = await client.query(
        `SELECT id,name,sku,unit_price_cents,tax_codes,active,revision,currency
           FROM facturations_catalog_products WHERE business_id=$1 AND id=$2`, [tenant,id]
      );
      if (!found.rows.length) throw new CatalogError('NOT_FOUND', 404);
      return rowProduct(found.rows[0]);
    } finally { client.release(); }
  }

  async function saveProduct({ sessionToken, ownerId, id = null, expectedRevision = null, input }) {
    if (id !== null && (!UUID.test(id) || !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 1 || expectedRevision >= 2147483647)) throw new CatalogError('INVALID_REVISION');
    if (id === null && expectedRevision !== null) throw new CatalogError('INVALID_REVISION');
    const product = validateCatalogProduct(input);
    const client = await pool.connect();
    let transaction = false;
    try {
      await client.query('BEGIN');
      transaction = true;
      await verifyOwner(client, sessionToken, ownerId);
      let result;
      if (id === null) {
        result = await client.query(
          `INSERT INTO facturations_catalog_products
             (business_id,sku,name,unit_price_cents,tax_codes,active)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,revision`,
          [tenant, product.sku, product.name, product.unitPriceCents, product.taxCodes, product.active]
        );
      } else {
        result = await client.query(
          `UPDATE facturations_catalog_products SET
              sku=$4,name=$5,unit_price_cents=$6,tax_codes=$7,active=$8,
              revision=revision+1,updated_at=now()
            WHERE business_id=$1 AND id=$2 AND revision=$3
            RETURNING id,revision`,
          [tenant,id,expectedRevision,product.sku,product.name,
            product.unitPriceCents,product.taxCodes,product.active]
        );
        if (!result.rows.length) {
          const found = await client.query(
            'SELECT 1 FROM facturations_catalog_products WHERE business_id=$1 AND id=$2',
            [tenant,id]
          );
          throw new CatalogError(found.rows.length ? 'REVISION_CONFLICT' : 'NOT_FOUND',
            found.rows.length ? 409 : 404);
        }
      }
      const row = result.rows[0];
      await client.query(
        `INSERT INTO facturations_catalog_product_events
          (business_id,product_id,changed_by,action,revision)
          VALUES ($1,$2,$3,$4,$5)`,
        [tenant,row.id,ownerId,id === null ? 'CREATED' : 'UPDATED',row.revision]
      );
      await client.query('COMMIT');
      transaction = false;
      return Object.freeze({ id: row.id, revision: row.revision });
    } catch (error) {
      if (transaction) { try { await client.query('ROLLBACK'); } catch { /* Preserve error. */ } }
      if (error?.code === '23505') throw new CatalogError('SKU_ALREADY_EXISTS',409);
      throw error;
    } finally { client.release(); }
  }

  return Object.freeze({ listProducts,getProduct,saveProduct });
}

module.exports = { createCatalogStore, CatalogError, validateCatalogProduct, LEGAL_TAX_CODES };
