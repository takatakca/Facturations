'use strict';

// Reusable sales-tax rates and product/service catalog (OWNER writes, tenant-scoped).
// Append-only by version (db/047): a change inserts a new revision, never an UPDATE,
// so no row lock is taken on these tables (the runtime role has no UPDATE on them).
// Concurrent writers are serialised with a transaction-level advisory lock instead.
// Money is integer minor units, CAD only. Nothing here decides tax applicability:
// default tax codes on an item are a convenience that a human reviews per invoice.

const crypto = require('node:crypto');
const { hasLegalQuebecRate } = require('./quebec-sales-taxes');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const TAX_CODE = /^[A-Z0-9_]{1,24}$/;
const SKU = /^[A-Za-z0-9._-]{1,40}$/;
const CONTROL = /[\u0000-\u001f\u007f]/u;
const MAX_REVISION = 2147483647;
const MAX_PRICE_MINOR = 9999999999;

class CatalogError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'CatalogError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function text(value, code, min, max, { multiline = false } = {}) {
  if (typeof value !== 'string') throw new CatalogError(code);
  const trimmed = value.trim();
  const bad = multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u : CONTROL;
  if (trimmed.length < min || trimmed.length > max || bad.test(trimmed)) throw new CatalogError(code);
  return trimmed;
}

function validateTaxRate(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new CatalogError('INVALID_TAX_RATE');
  const taxCode = typeof fields.taxCode === 'string' ? fields.taxCode.trim().toUpperCase() : '';
  if (!TAX_CODE.test(taxCode)) throw new CatalogError('INVALID_TAX_CODE');
  const labelFr = text(fields.labelFr, 'INVALID_LABEL', 1, 80);
  const labelEn = text(fields.labelEn, 'INVALID_LABEL', 1, 80);
  const rate = fields.rateMilliPercent;
  if (!Number.isSafeInteger(rate) || rate < 0 || rate > 100000) throw new CatalogError('INVALID_RATE');
  if (typeof fields.active !== 'boolean') throw new CatalogError('INVALID_ACTIVE');
  // A tax named TPS/GST/TVQ/QST (code or label) must carry its legal rate.
  for (const candidate of [{ code: taxCode }, { label: labelFr }, { label: labelEn }]) {
    if (!hasLegalQuebecRate({ ...candidate, rateMilliPercent: rate })) throw new CatalogError('ILLEGAL_QUEBEC_RATE');
  }
  return Object.freeze({ taxCode, labelFr, labelEn, rateMilliPercent: rate, active: fields.active });
}

function validateItem(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new CatalogError('INVALID_ITEM');
  const nameFr = text(fields.nameFr, 'INVALID_NAME', 1, 160);
  const nameEn = text(fields.nameEn, 'INVALID_NAME', 1, 160);
  const description = fields.description === undefined ? ''
    : text(fields.description, 'INVALID_DESCRIPTION', 0, 1000, { multiline: true });
  if (!Number.isSafeInteger(fields.unitPriceMinor) || fields.unitPriceMinor < 0 || fields.unitPriceMinor > MAX_PRICE_MINOR) {
    throw new CatalogError('INVALID_PRICE');
  }
  if (fields.currency !== undefined && fields.currency !== 'CAD') throw new CatalogError('INVALID_CURRENCY');
  if (typeof fields.active !== 'boolean') throw new CatalogError('INVALID_ACTIVE');
  const codes = fields.defaultTaxCodes === undefined ? [] : fields.defaultTaxCodes;
  if (!Array.isArray(codes) || codes.length > 8) throw new CatalogError('INVALID_TAX_CODES');
  const defaultTaxCodes = codes.map(code => (typeof code === 'string' ? code.trim().toUpperCase() : ''));
  if (defaultTaxCodes.some(code => !TAX_CODE.test(code)) || new Set(defaultTaxCodes).size !== defaultTaxCodes.length) {
    throw new CatalogError('INVALID_TAX_CODES');
  }
  return Object.freeze({ nameFr, nameEn, description, unitPriceMinor: fields.unitPriceMinor,
    active: fields.active, defaultTaxCodes: Object.freeze(defaultTaxCodes) });
}

function createCatalogStore({ pool, businessId }) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function' ||
      typeof businessId !== 'string' || !businessId.trim() || businessId.trim().length > 200) {
    throw new TypeError('Dedicated PostgreSQL and business ID required');
  }
  const tenant = businessId.trim();

  async function inOwnerTransaction({ sessionToken, ownerId }, work) {
    if (!TOKEN.test(sessionToken || '') || !UUID.test(ownerId || '')) throw new CatalogError('OWNER_REQUIRED', 403);
    const digest = crypto.createHash('sha256').update(sessionToken, 'utf8').digest();
    const client = await pool.connect();
    let transaction = false;
    try {
      await client.query('BEGIN'); transaction = true;
      const owner = await client.query(
        `SELECT u.id FROM facturations_staff_sessions AS s
           JOIN facturations_staff_users AS u ON u.business_id=s.business_id AND u.id=s.user_id
          WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
            AND s.revoked_at IS NULL AND s.expires_at > now()
            AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'
          FOR SHARE OF s,u`, [tenant, ownerId, digest]
      );
      if (!owner.rows.length) throw new CatalogError('OWNER_REQUIRED', 403);
      const result = await work(client);
      await client.query('COMMIT'); transaction = false;
      return result;
    } catch (error) {
      if (transaction) { try { await client.query('ROLLBACK'); } catch { /* Preserve original error. */ } }
      if (error?.code === '23505') throw new CatalogError('CONFLICT', 409);
      if (error?.code === '23514') throw new CatalogError('REJECTED_BY_DATABASE', 422);
      throw error;
    } finally { client.release(); }
  }

  const advisory = (client, key) =>
    client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${tenant}:${key}`]);

  const taxRow = row => Object.freeze({ taxCode: row.tax_code, revision: row.revision, labelFr: row.label_fr,
    labelEn: row.label_en, rateMilliPercent: row.rate_milli_percent, active: row.active });

  async function saveTaxRate({ sessionToken, ownerId, expectedRevision = null, ...fields }) {
    if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
      throw new CatalogError('INVALID_REVISION');
    }
    const rate = validateTaxRate(fields);
    return inOwnerTransaction({ sessionToken, ownerId }, async client => {
      await advisory(client, `tax:${rate.taxCode}`);
      const head = await client.query(
        `SELECT coalesce(max(revision),0) AS revision FROM facturations_tax_rate_versions
          WHERE business_id=$1 AND tax_code=$2`, [tenant, rate.taxCode]
      );
      const current = head.rows[0].revision;
      if (current === 0 && expectedRevision !== null) throw new CatalogError('NOT_FOUND', 404);
      if (current > 0 && expectedRevision !== current) throw new CatalogError('REVISION_CONFLICT', 409);
      if (current >= MAX_REVISION) throw new CatalogError('REVISION_CONFLICT', 409);
      const revision = current + 1;
      await client.query(
        `INSERT INTO facturations_tax_rate_versions
         (business_id,tax_code,revision,label_fr,label_en,rate_milli_percent,active,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [tenant, rate.taxCode, revision, rate.labelFr, rate.labelEn, rate.rateMilliPercent, rate.active, ownerId]
      );
      return Object.freeze({ taxCode: rate.taxCode, revision, action: current === 0 ? 'CREATED' : 'UPDATED' });
    });
  }

  async function getTaxRate(taxCode) {
    const code = typeof taxCode === 'string' ? taxCode.trim().toUpperCase() : '';
    if (!TAX_CODE.test(code)) throw new CatalogError('INVALID_TAX_CODE');
    const found = await pool.query(
      `SELECT * FROM facturations_tax_rate_versions WHERE business_id=$1 AND tax_code=$2
        ORDER BY revision DESC LIMIT 1`, [tenant, code]
    );
    if (!found.rows.length) throw new CatalogError('NOT_FOUND', 404);
    return taxRow(found.rows[0]);
  }

  async function listTaxRates({ includeInactive = false } = {}) {
    const found = await pool.query(
      `SELECT * FROM (
         SELECT DISTINCT ON (tax_code) * FROM facturations_tax_rate_versions
          WHERE business_id=$1 ORDER BY tax_code, revision DESC) AS current
        WHERE $2::boolean OR active ORDER BY tax_code`, [tenant, includeInactive === true]
    );
    return Object.freeze(found.rows.map(taxRow));
  }

  const itemRow = row => Object.freeze({ id: row.id, sku: row.sku, kind: row.kind, revision: row.revision,
    nameFr: row.name_fr, nameEn: row.name_en, description: row.description,
    unitPriceMinor: Number(row.unit_price_minor), currency: row.currency,
    defaultTaxCodes: Object.freeze([...row.default_tax_codes]), active: row.active });

  const CURRENT_ITEMS = `
    SELECT i.id,i.sku,i.kind,v.revision,v.name_fr,v.name_en,v.description,v.unit_price_minor,
           v.currency,v.default_tax_codes,v.active
      FROM facturations_catalog_items i
      JOIN LATERAL (SELECT * FROM facturations_catalog_item_versions
                     WHERE business_id=i.business_id AND item_id=i.id
                     ORDER BY revision DESC LIMIT 1) v ON true
     WHERE i.business_id=$1`;

  async function assertTaxCodesUsable(client, codes) {
    for (const code of codes) {
      const found = await client.query(
        `SELECT active FROM facturations_tax_rate_versions WHERE business_id=$1 AND tax_code=$2
          ORDER BY revision DESC LIMIT 1`, [tenant, code]
      );
      if (!found.rows.length || found.rows[0].active !== true) throw new CatalogError('UNKNOWN_TAX_CODE');
    }
  }

  async function saveCatalogItem({ sessionToken, ownerId, id = null, expectedRevision = null, sku = null,
    kind, ...fields }) {
    if (id !== null && (!UUID.test(id) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
      throw new CatalogError('INVALID_REVISION');
    }
    if (id === null && expectedRevision !== null) throw new CatalogError('INVALID_REVISION');
    const item = validateItem(fields);
    let skuValue = null;
    if (id === null) {
      if (kind !== 'PRODUCT' && kind !== 'SERVICE') throw new CatalogError('INVALID_KIND');
      if (sku !== null) {
        if (typeof sku !== 'string' || !SKU.test(sku.trim())) throw new CatalogError('INVALID_SKU');
        skuValue = sku.trim();
      }
    } else if (sku !== null || kind !== undefined) {
      throw new CatalogError('IMMUTABLE_IDENTITY'); // SKU and kind are fixed at creation
    }
    return inOwnerTransaction({ sessionToken, ownerId }, async client => {
      await assertTaxCodesUsable(client, item.defaultTaxCodes);
      let itemId = id;
      let revision = 1;
      if (id === null) {
        let created;
        try {
          created = await client.query(
            `INSERT INTO facturations_catalog_items (business_id,sku,kind,created_by)
             VALUES ($1,$2,$3,$4) RETURNING id`, [tenant, skuValue, kind, ownerId]
          );
        } catch (error) {
          if (error?.code === '23505') throw new CatalogError('SKU_EXISTS', 409);
          throw error;
        }
        itemId = created.rows[0].id;
      } else {
        await advisory(client, `item:${id}`);
        const head = await client.query(
          `SELECT coalesce(max(v.revision),0) AS revision, count(i.id) AS known
             FROM facturations_catalog_items i
             LEFT JOIN facturations_catalog_item_versions v
               ON v.business_id=i.business_id AND v.item_id=i.id
            WHERE i.business_id=$1 AND i.id=$2`, [tenant, id]
        );
        if (Number(head.rows[0].known) === 0) throw new CatalogError('NOT_FOUND', 404);
        const current = head.rows[0].revision;
        if (current !== expectedRevision || current >= MAX_REVISION) throw new CatalogError('REVISION_CONFLICT', 409);
        revision = current + 1;
      }
      await client.query(
        `INSERT INTO facturations_catalog_item_versions
         (business_id,item_id,revision,name_fr,name_en,description,unit_price_minor,currency,
          default_tax_codes,active,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'CAD',$8,$9,$10)`,
        [tenant, itemId, revision, item.nameFr, item.nameEn, item.description, item.unitPriceMinor,
          item.defaultTaxCodes, item.active, ownerId]
      );
      return Object.freeze({ id: itemId, revision, action: id === null ? 'CREATED' : 'UPDATED' });
    });
  }

  async function getCatalogItem(id) {
    if (!UUID.test(id || '')) throw new CatalogError('INVALID_ID');
    const found = await pool.query(`${CURRENT_ITEMS} AND i.id=$2`, [tenant, id]);
    if (!found.rows.length) throw new CatalogError('NOT_FOUND', 404);
    return itemRow(found.rows[0]);
  }

  async function listCatalogItems({ includeInactive = false, query = '', limit = 50 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new CatalogError('INVALID_LIMIT');
    if (typeof query !== 'string' || query.length > 80 || CONTROL.test(query)) throw new CatalogError('INVALID_QUERY');
    const needle = `%${query.trim().replace(/[\\%_]/g, '\\$&').toLowerCase()}%`;
    const found = await pool.query(
      `SELECT * FROM (${CURRENT_ITEMS}) AS current
        WHERE ($2::boolean OR active)
          AND (lower(name_fr) LIKE $3 OR lower(name_en) LIKE $3 OR lower(coalesce(sku,'')) LIKE $3)
        ORDER BY lower(name_fr), id LIMIT $4`, [tenant, includeInactive === true, needle, limit]
    );
    return Object.freeze(found.rows.map(itemRow));
  }

  /** Current price + tax rates for an item, as a line suggestion for a draft (not a tax decision). */
  async function resolveLineDefaults(id) {
    const item = await getCatalogItem(id);
    if (!item.active) throw new CatalogError('ITEM_INACTIVE', 409);
    const taxes = [];
    for (const code of item.defaultTaxCodes) {
      const rate = await getTaxRate(code);
      if (!rate.active) throw new CatalogError('UNKNOWN_TAX_CODE', 409);
      taxes.push(rate);
    }
    return Object.freeze({ item, taxes: Object.freeze(taxes) });
  }

  return Object.freeze({ saveTaxRate, getTaxRate, listTaxRates, saveCatalogItem, getCatalogItem,
    listCatalogItems, resolveLineDefaults });
}

module.exports = { createCatalogStore, CatalogError, validateTaxRate, validateItem };
