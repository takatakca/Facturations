'use strict';

// OWNER-only persistence for quotes (devis), tables from migration 058.
// A quote is an immutable validated snapshot plus an append-only event history.
// This module never issues an invoice, never contacts the customer, never emails,
// and never takes a payment. Only DRAFT and INTERNALLY_APPROVED are reachable here:
// customer delivery/acceptance need features that do not exist yet (only a never-sent delivery DRAFT is recorded).
const crypto = require('node:crypto');
const { previewDraft } = require('./draft-preview');
const { computeDraftPreviewHash, verifyPersistedDraftSnapshot } = require('./draft-snapshot-integrity');
const { assertTransition } = require('./quote-lifecycle');
const { makePayload } = require('./recurring-invoice-store');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

class QuoteError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'QuoteError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function realDay(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function createQuoteStore({ pool, businessId, draftStore = null, now = () => new Date() } = {}) {
  if (!pool?.connect || typeof businessId !== 'string' || !businessId.trim()) {
    throw new TypeError('Dedicated PostgreSQL and tenant required');
  }
  const tenant = businessId.trim();

  async function tx(fn) {
    const client = await pool.connect();
    let begun = false;
    try {
      await client.query('BEGIN');
      begun = true;
      const value = await fn(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      if (begun) { try { await client.query('ROLLBACK'); } catch { /* keep original error */ } }
      throw error;
    } finally { client.release(); }
  }

  async function requireOwner(client, access) {
    if (!access || !TOKEN.test(access.sessionToken || '') || !UUID.test(access.ownerId || '')) {
      throw new QuoteError('OWNER_SESSION_REQUIRED', 401);
    }
    const hash = crypto.createHash('sha256').update(access.sessionToken).digest();
    const result = await client.query(
      `SELECT u.id FROM facturations_staff_sessions s
         JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id
        WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL
          AND s.expires_at>now() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'`,
      [tenant, access.ownerId, hash]);
    if (result.rows.length !== 1) throw new QuoteError('OWNER_AUTH_REQUIRED', 403);
  }

  async function createQuote({ sessionToken, ownerId, customerId, expiresOn, payload } = {}) {
    if (!UUID.test(customerId || '') || !realDay(expiresOn)) throw new QuoteError('INVALID_QUOTE');
    let snapshot;
    try { snapshot = previewDraft(payload); } catch (error) { throw new QuoteError(error.code || 'INVALID_QUOTE'); }
    if (expiresOn < snapshot.invoiceDate) throw new QuoteError('EXPIRY_BEFORE_QUOTE_DATE');
    const hash = computeDraftPreviewHash(snapshot);
    return tx(async (client) => {
      await requireOwner(client, { sessionToken, ownerId });
      const customer = await client.query(
        'SELECT email_normalized FROM invoice_customers WHERE business_id=$1 AND id=$2', [tenant, customerId.toLowerCase()]);
      if (!customer.rows.length) throw new QuoteError('CUSTOMER_NOT_FOUND', 404);
      if (customer.rows[0].email_normalized !== snapshot.customer.email.toLowerCase()) {
        throw new QuoteError('CUSTOMER_SNAPSHOT_MISMATCH', 409);
      }
      const row = (await client.query(
        `INSERT INTO facturations_quotes(business_id,customer_id,expires_on,snapshot,snapshot_hash,created_by)
         VALUES($1,$2,$3,$4::jsonb,$5,$6) RETURNING id,expires_on::text AS expires_on`,
        [tenant, customerId.toLowerCase(), expiresOn, JSON.stringify(snapshot), hash, ownerId.toLowerCase()])).rows[0];
      await client.query(
        "INSERT INTO facturations_quote_events(business_id,quote_id,state,actor_id) VALUES($1,$2,'DRAFT',$3)",
        [tenant, row.id, ownerId.toLowerCase()]);
      return { id: row.id, expiresOn: row.expires_on, state: 'DRAFT', delivered: false, accepted: false, converted: false };
    });
  }

  async function approveInternally({ sessionToken, ownerId, quoteId } = {}) {
    if (!UUID.test(quoteId || '')) throw new QuoteError('INVALID_QUOTE');
    return tx(async (client) => {
      await requireOwner(client, { sessionToken, ownerId });
      const quote = (await client.query(
        `SELECT q.snapshot,q.snapshot_hash,q.expires_on::text AS expires_on,
                (SELECT state FROM facturations_quote_events e WHERE e.business_id=q.business_id AND e.quote_id=q.id
                  ORDER BY e.created_at DESC,e.id DESC LIMIT 1) AS state
           FROM facturations_quotes q WHERE q.business_id=$1 AND q.id=$2`, [tenant, quoteId.toLowerCase()])).rows[0];
      if (!quote) throw new QuoteError('QUOTE_NOT_FOUND', 404);
      try { assertTransition(quote.state, 'INTERNALLY_APPROVED'); } catch { throw new QuoteError('INVALID_TRANSITION', 409); }
      if (quote.expires_on < now().toISOString().slice(0, 10)) throw new QuoteError('QUOTE_EXPIRED', 409);
      const stored = { ...quote.snapshot, status: 'DRAFT', persisted: true };
      if (quote.snapshot?.status !== 'PREVIEW_ONLY' || !verifyPersistedDraftSnapshot(stored, quote.snapshot_hash)) {
        throw new QuoteError('SNAPSHOT_INTEGRITY', 503);
      }
      try {
        await client.query(
          "INSERT INTO facturations_quote_events(business_id,quote_id,state,actor_id) VALUES($1,$2,'INTERNALLY_APPROVED',$3)",
          [tenant, quoteId.toLowerCase(), ownerId.toLowerCase()]);
      } catch (error) {
        if (error.code === '23505') throw new QuoteError('INVALID_TRANSITION', 409);
        throw error;
      }
      return { id: quoteId.toLowerCase(), state: 'INTERNALLY_APPROVED', delivered: false };
    });
  }


  // Converts an INTERNALLY_APPROVED quote into a DRAFT invoice (invoice_drafts). It does not
  // fake a customer acceptance, change the quote state, issue, deliver, email or charge anything.
  // One conversion per quote; repeating returns the same draft.
  async function convertToDraft({ sessionToken, ownerId, quoteId } = {}) {
    if (typeof draftStore?.createLinkedDraft !== 'function') throw new TypeError('Transactional draft store required');
    if (!UUID.test(quoteId || '')) throw new QuoteError('INVALID_QUOTE');
    const id = quoteId.toLowerCase();
    const key = crypto.createHash('sha256').update(`${tenant}:quote:${id}:rev:1`).digest('hex');
    const draftKey = `quote_${key.slice(0, 56)}`;

    async function readConversion(client) {
      await requireOwner(client, { sessionToken, ownerId });
      const quote = (await client.query(
        `SELECT q.snapshot,q.snapshot_hash,q.customer_id,q.expires_on::text AS expires_on,
                (SELECT state FROM facturations_quote_events e WHERE e.business_id=q.business_id AND e.quote_id=q.id
                  ORDER BY e.created_at DESC,e.id DESC LIMIT 1) AS state,
                v.invoice_draft_id AS linked_id,d.id AS draft_id,d.customer_id AS draft_customer,
                d.snapshot AS draft_snapshot,d.request_hash AS draft_hash
           FROM facturations_quotes q
           LEFT JOIN facturations_quote_conversions v ON v.business_id=q.business_id AND v.quote_id=q.id
           LEFT JOIN invoice_drafts d ON d.business_id=q.business_id AND d.idempotency_key=$3
          WHERE q.business_id=$1 AND q.id=$2`, [tenant, id, draftKey])).rows[0];
      if (!quote) throw new QuoteError('QUOTE_NOT_FOUND', 404);
      if (quote.snapshot?.status !== 'PREVIEW_ONLY' || quote.snapshot.persisted !== false ||
          !verifyPersistedDraftSnapshot({ ...quote.snapshot, status: 'DRAFT', persisted: true }, quote.snapshot_hash)) {
        throw new QuoteError('SNAPSHOT_INTEGRITY', 503);
      }
      if (quote.linked_id && quote.linked_id !== quote.draft_id) throw new QuoteError('QUOTE_DRAFT_MISMATCH', 409);
      const today = now().toISOString().slice(0, 10);
      if (!quote.linked_id) {
        if (quote.state !== 'INTERNALLY_APPROVED') throw new QuoteError('QUOTE_NOT_APPROVED', 409);
        if (quote.expires_on < today) throw new QuoteError('QUOTE_EXPIRED', 409);
      }
      // A previous version could commit the draft before the link. Preserve that draft's
      // original business date on retry, after checking the customer and complete snapshot.
      const date = quote.draft_id ? quote.draft_snapshot?.invoiceDate : today;
      if (!realDay(date) || date > quote.expires_on || (!quote.linked_id && date > today)) {
        throw new QuoteError('QUOTE_DRAFT_MISMATCH', 409);
      }
      const payload = makePayload(quote.snapshot, date);
      if (quote.draft_id) {
        const expectedHash = computeDraftPreviewHash(previewDraft(payload));
        if (quote.draft_customer !== quote.customer_id || quote.draft_hash !== expectedHash ||
            !verifyPersistedDraftSnapshot(quote.draft_snapshot, expectedHash)) {
          throw new QuoteError('QUOTE_DRAFT_MISMATCH', 409);
        }
      }
      return { linkedId: quote.linked_id, draftId: quote.draft_id, payload };
    }

    const result = (draftId, alreadyConverted) => ({
      quoteId: id, draftId, status: 'DRAFT', alreadyConverted, issued: false, emailed: false,
    });
    const initial = await tx(readConversion);
    if (initial.linkedId) return result(initial.linkedId, true);
    let createdLink = false;
    try {
      const draft = await draftStore.createLinkedDraft(initial.payload, draftKey, async (client, row) => {
        const current = await readConversion(client);
        if (current.draftId !== row.id) throw new QuoteError('QUOTE_DRAFT_MISMATCH', 409);
        if (current.linkedId) return;
        const inserted = await client.query(
          `INSERT INTO facturations_quote_conversions(business_id,quote_id,invoice_draft_id,idempotency_key,converted_by)
           VALUES($1,$2,$3,$4,$5) ON CONFLICT (business_id,quote_id) DO NOTHING RETURNING invoice_draft_id`,
          [tenant, id, row.id, key, ownerId.toLowerCase()]);
        createdLink = inserted.rowCount === 1;
        if (!createdLink && (await readConversion(client)).linkedId !== row.id) {
          throw new QuoteError('QUOTE_DRAFT_MISMATCH', 409);
        }
      });
      return result(draft.id, !createdLink);
    } catch (error) {
      // Concurrent requests on opposite sides of midnight can calculate different dates.
      if (error.code !== 'IDEMPOTENCY_CONFLICT') throw error;
      const winner = await tx(readConversion);
      if (!winner.linkedId) throw error;
      return result(winner.linkedId, true);
    }
  }

  // Prepares (records) the customer delivery of an INTERNALLY_APPROVED quote as a DRAFT.
  // It stores recipient + snapshot fingerprint only. It does not send, e-mail, expose a portal
  // page, change the quote state or simulate an acceptance. Repeating returns the same record.
  async function prepareDelivery({ sessionToken, ownerId, quoteId } = {}) {
    if (!UUID.test(quoteId || '')) throw new QuoteError('INVALID_QUOTE');
    const id = quoteId.toLowerCase();
    return tx(async (client) => {
      await requireOwner(client, { sessionToken, ownerId });
      const quote = (await client.query(
        `SELECT q.snapshot,q.snapshot_hash,q.expires_on::text AS expires_on,c.email_normalized,
                (SELECT state FROM facturations_quote_events e WHERE e.business_id=q.business_id AND e.quote_id=q.id
                  ORDER BY e.created_at DESC,e.id DESC LIMIT 1) AS state
           FROM facturations_quotes q JOIN invoice_customers c ON c.business_id=q.business_id AND c.id=q.customer_id
          WHERE q.business_id=$1 AND q.id=$2`, [tenant, id])).rows[0];
      if (!quote) throw new QuoteError('QUOTE_NOT_FOUND', 404);
      const existing = (await client.query(
        'SELECT created_at FROM facturations_quote_delivery_drafts WHERE business_id=$1 AND quote_id=$2', [tenant, id])).rows[0];
      if (existing) return { quoteId: id, prepared: true, alreadyPrepared: true, sent: false, quoteState: quote.state };
      if (quote.state !== 'INTERNALLY_APPROVED') throw new QuoteError('QUOTE_NOT_APPROVED', 409);
      if (quote.expires_on < now().toISOString().slice(0, 10)) throw new QuoteError('QUOTE_EXPIRED', 409);
      if (quote.snapshot?.status !== 'PREVIEW_ONLY' ||
          !verifyPersistedDraftSnapshot({ ...quote.snapshot, status: 'DRAFT', persisted: true }, quote.snapshot_hash)) {
        throw new QuoteError('SNAPSHOT_INTEGRITY', 503);
      }
      await client.query(
        `INSERT INTO facturations_quote_delivery_drafts(business_id,quote_id,recipient_email_normalized,snapshot_hash,prepared_by)
         VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [tenant, id, quote.email_normalized, quote.snapshot_hash, ownerId.toLowerCase()]);
      return { quoteId: id, prepared: true, alreadyPrepared: false, sent: false, quoteState: quote.state };
    });
  }

  async function listQuotes({ sessionToken, ownerId } = {}) {
    return tx(async (client) => {
      await requireOwner(client, { sessionToken, ownerId });
      const rows = (await client.query(
        `SELECT q.id,q.expires_on::text AS expires_on,q.snapshot,c.name AS customer_name,
                (SELECT state FROM facturations_quote_events e WHERE e.business_id=q.business_id AND e.quote_id=q.id
                  ORDER BY e.created_at DESC,e.id DESC LIMIT 1) AS state,
                (SELECT invoice_draft_id FROM facturations_quote_conversions v WHERE v.business_id=q.business_id AND v.quote_id=q.id) AS draft_id,
                EXISTS(SELECT 1 FROM facturations_quote_delivery_drafts d WHERE d.business_id=q.business_id AND d.quote_id=q.id) AS delivery_prepared
           FROM facturations_quotes q JOIN invoice_customers c ON c.business_id=q.business_id AND c.id=q.customer_id
          WHERE q.business_id=$1 ORDER BY q.created_at DESC,q.id DESC LIMIT 100`, [tenant])).rows;
      return rows.map(row => ({
        id: row.id, state: row.state, converted: row.draft_id !== null, deliveryPrepared: row.delivery_prepared === true, expiresOn: row.expires_on, customerName: row.customer_name,
        totalCents: row.snapshot?.totalCents ?? null,
        description: Array.isArray(row.snapshot?.lines) && row.snapshot.lines[0] ? row.snapshot.lines[0].description : '',
      }));
    });
  }

  return Object.freeze({ createQuote, approveInternally, convertToDraft, prepareDelivery, listQuotes });
}

module.exports = { createQuoteStore, QuoteError };
