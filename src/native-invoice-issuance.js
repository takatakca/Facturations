'use strict';

// First-party (FACTURATIONS) invoice issuance. Reuses the authorization, attempt ledger, issued
// invoice registry and official PDF chain. No network request, no email, no payment.
// Issuance happens only for an existing owner authorization whose provider is FACTURATIONS; this
// module never creates an authorization and is not wired to any route.

const crypto = require('node:crypto');
const { renderIssuedInvoicePdf } = require('./official-invoice-pdf');
const { verifyPersistedDraftSnapshot } = require('./draft-snapshot-integrity');
const { createInvoiceIssuerBindingStore } = require('./invoice-issuer-binding-store');
const { createQualifiedInvoiceDocumentStore } = require('./qualified-invoice-document-store');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const RENDER_VERSION = 'invoice-pdf-v1-winansi';

class NativeInvoiceIssuanceError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'NativeInvoiceIssuanceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function uuid(value, code) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new NativeInvoiceIssuanceError(code);
  return value.toLowerCase();
}

function operationKey(tenant, authorizationId, requestHash) {
  return 'native_' + crypto.createHash('sha256')
    .update('facturations-native-operation-v1\0')
    .update(tenant).update('\0')
    .update(authorizationId).update('\0')
    .update(requestHash)
    .digest('base64url');
}

function iso(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function invoiceOf(row) {
  return Object.freeze({
    id: row.id,
    authorizationId: row.authorization_id,
    draftId: row.draft_id,
    attemptId: row.attempt_id,
    provider: row.provider,
    providerInvoiceId: row.provider_invoice_id,
    officialInvoiceNumber: row.official_invoice_number,
    status: row.status,
    deliveryState: row.delivery_state,
    snapshot: row.issued_snapshot,
    providerConfirmedAt: iso(row.provider_confirmed_at),
    materializedAt: iso(row.materialized_at),
  });
}

function resultOf(invoice, document, replayed) {
  return Object.freeze({
    issuedInvoiceId: invoice.id,
    attemptId: invoice.attempt_id,
    officialInvoiceNumber: invoice.official_invoice_number,
    documentId: document.id,
    documentSha256: document.content_sha256,
    documentByteLength: Number(document.byte_length),
    replayed,
    issued: true,
    deliveryAuthorized: false,
    emailed: false,
    paymentTaken: false,
  });
}

function validatePdf(pdf) {
  if (!Buffer.isBuffer(pdf) || pdf.length < 100 || pdf.length > 2_097_152 ||
      pdf.subarray(0, 5).toString('ascii') !== '%PDF-' ||
      !pdf.subarray(Math.max(0, pdf.length - 32)).toString('ascii').includes('%%EOF')) {
    throw new NativeInvoiceIssuanceError('INVALID_PDF_BYTES', 500);
  }
  return pdf;
}

function createNativeInvoiceIssuance({ pool, businessId, renderer = renderIssuedInvoicePdf }) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function') {
    throw new TypeError('Dedicated PostgreSQL pool required');
  }
  if (typeof businessId !== 'string' || !businessId.trim() || businessId.trim().length > 200) {
    throw new TypeError('Dedicated business ID required');
  }
  if (typeof renderer !== 'function') throw new TypeError('PDF renderer required');
  const tenant = businessId.trim();
  const bindings = createInvoiceIssuerBindingStore({ pool, businessId: tenant });
  const qualified = createQualifiedInvoiceDocumentStore({ pool, businessId: tenant });

  async function loadDocument(client, issuedInvoiceId) {
    const found = await client.query(
      `SELECT * FROM facturations_issued_invoice_documents
        WHERE business_id=$1 AND issued_invoice_id=$2`,
      [tenant, issuedInvoiceId]
    );
    return found.rows[0] || null;
  }

  async function insertDocument(client, issuedRow) {
    let pdf;
    try {
      pdf = validatePdf(await renderer(invoiceOf(issuedRow)));
    } catch (error) {
      if (error instanceof NativeInvoiceIssuanceError) throw error;
      if (error && typeof error.code === 'string') {
        throw new NativeInvoiceIssuanceError(error.code, error.statusCode || 422);
      }
      throw new NativeInvoiceIssuanceError('PDF_RENDER_FAILED', 500);
    }
    const hash = crypto.createHash('sha256').update(pdf).digest('hex');
    const inserted = await client.query(
      `INSERT INTO facturations_issued_invoice_documents
         (business_id,issued_invoice_id,render_version,content_sha256,byte_length,pdf_bytes)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [tenant, issuedRow.id, RENDER_VERSION, hash, pdf.length, pdf]
    );
    return inserted.rows[0];
  }

  async function inTransaction(work) {
    const client = await pool.connect();
    let open = false;
    try {
      await client.query('BEGIN');
      open = true;
      const value = await work(client);
      await client.query('COMMIT');
      open = false;
      return value;
    } catch (error) {
      if (open) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error. */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async function loadChain(client, authorizationId) {
    const chain = await client.query(
      `SELECT a.id,a.draft_id,a.request_hash,a.expected_total_cents,a.expected_customer_email,
              a.provider,a.state,d.request_hash AS draft_request_hash,d.snapshot,d.status
         FROM facturations_issuance_authorizations AS a
         JOIN invoice_drafts AS d
           ON d.business_id=a.business_id AND d.id=a.draft_id
        WHERE a.business_id=$1 AND a.id=$2`,
      [tenant, authorizationId]
    );
    if (!chain.rows.length) throw new NativeInvoiceIssuanceError('AUTHORIZATION_NOT_FOUND', 404);
    const auth = chain.rows[0];
    if (auth.provider !== 'FACTURATIONS') throw new NativeInvoiceIssuanceError('PROVIDER_MISMATCH', 409);
    if (auth.state !== 'AUTHORIZED_PENDING_PROVIDER' || auth.status !== 'DRAFT' ||
        auth.request_hash !== auth.draft_request_hash) {
      throw new NativeInvoiceIssuanceError('ISSUANCE_CHAIN_MISMATCH', 409);
    }
    if (!verifyPersistedDraftSnapshot(auth.snapshot, auth.draft_request_hash)) {
      throw new NativeInvoiceIssuanceError('ISSUANCE_SNAPSHOT_INTEGRITY_MISMATCH', 409);
    }
    if (Number(auth.expected_total_cents) !== auth.snapshot?.totalCents ||
        typeof auth.snapshot?.customer?.email !== 'string' ||
        auth.expected_customer_email !== auth.snapshot.customer.email.toLowerCase()) {
      throw new NativeInvoiceIssuanceError('ISSUANCE_DETAILS_MISMATCH', 409);
    }
    return auth;
  }

  async function replayOf(client, auth) {
    const prior = await client.query(
      `SELECT * FROM facturations_issued_invoices
        WHERE business_id=$1 AND (authorization_id=$2 OR draft_id=$3)`,
      [tenant, auth.id, auth.draft_id]
    );
    if (!prior.rows.length) return null;
    const row = prior.rows[0];
    if (prior.rows.length !== 1 || row.authorization_id !== auth.id ||
        row.provider !== 'FACTURATIONS' || row.request_hash !== auth.draft_request_hash ||
        row.status !== 'ISSUED_CONFIRMED' || row.delivery_state !== 'NOT_AUTHORIZED') {
      throw new NativeInvoiceIssuanceError('ISSUED_INVOICE_CONFLICT', 409);
    }
    const document = await loadDocument(client, row.id) || await insertDocument(client, row);
    return resultOf(row, document, true);
  }

  // Three short steps (the attempt ledger allows one state change per transaction):
  // A) PREPARED, B) IN_PROGRESS, C) number allocation + CONFIRMED + registry + official PDF,
  // atomically. A failure leaves the attempt resumable and never burns an invoice number;
  // repeating the call resumes and, once issued, returns the same invoice.
  async function issue(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).join(',') !== 'authorizationId') {
      throw new NativeInvoiceIssuanceError('INVALID_NATIVE_ISSUANCE_REQUEST');
    }
    const authorizationId = uuid(input.authorizationId, 'INVALID_AUTHORIZATION_ID');

    const auth = await loadChain(pool, authorizationId).catch(async (error) => {
      // After issuance the draft leaves DRAFT; a replay must still succeed.
      if (error.code === 'ISSUANCE_CHAIN_MISMATCH') {
        const replay = await inTransaction(async (client) => {
          const found = await client.query(
            `SELECT a.id,a.draft_id,d.request_hash AS draft_request_hash
               FROM facturations_issuance_authorizations AS a
               JOIN invoice_drafts AS d ON d.business_id=a.business_id AND d.id=a.draft_id
              WHERE a.business_id=$1 AND a.id=$2 AND a.provider='FACTURATIONS'`,
            [tenant, authorizationId]
          );
          return found.rows.length ? replayOf(client, found.rows[0]) : null;
        });
        if (replay) return { replay };
      }
      throw error;
    });
    if (auth.replay) return auth.replay;

    const early = await inTransaction((client) => replayOf(client, auth));
    if (early) return early;

    const key = operationKey(tenant, auth.id, auth.request_hash);
    await inTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO facturations_provider_issuance_attempts
           (business_id,authorization_id,draft_id,provider,operation_key,state)
         VALUES ($1,$2,$3,'FACTURATIONS',$4,'PREPARED')
         ON CONFLICT (business_id,authorization_id) DO NOTHING
         RETURNING id`,
        [tenant, auth.id, auth.draft_id, key]
      );
      if (inserted.rows.length) {
        await client.query(
          `INSERT INTO facturations_provider_issuance_events
             (business_id,attempt_id,from_state,to_state,reason_code)
           VALUES ($1,$2,NULL,'PREPARED','OWNER_AUTHORIZATION_READY')`,
          [tenant, inserted.rows[0].id]
        );
      }
    });
    const existing = await pool.query(
      `SELECT id,provider,operation_key,state FROM facturations_provider_issuance_attempts
        WHERE business_id=$1 AND authorization_id=$2`,
      [tenant, auth.id]
    );
    const attempt = existing.rows[0];
    if (!attempt || attempt.provider !== 'FACTURATIONS' || attempt.operation_key !== key) {
      throw new NativeInvoiceIssuanceError('ATTEMPT_CONFLICT', 409);
    }
    const attemptId = attempt.id;

    await inTransaction(async (client) => {
      const started = await client.query(
        `UPDATE facturations_provider_issuance_attempts
            SET state='IN_PROGRESS',started_at=now()
          WHERE business_id=$1 AND id=$2 AND state='PREPARED'
          RETURNING id`,
        [tenant, attemptId]
      );
      if (started.rows.length) {
        await client.query(
          `INSERT INTO facturations_provider_issuance_events
             (business_id,attempt_id,from_state,to_state,reason_code)
           VALUES ($1,$2,'PREPARED','IN_PROGRESS','ADAPTER_STARTED')`,
          [tenant, attemptId]
        );
      }
    });

    return inTransaction(async (client) => {
      const locked = await client.query(
        `SELECT state FROM facturations_provider_issuance_attempts
          WHERE business_id=$1 AND id=$2 FOR UPDATE`,
        [tenant, attemptId]
      );
      const state = locked.rows[0]?.state;
      if (state === 'CONFIRMED') {
        const replay = await replayOf(client, auth);
        if (replay) return replay;
        throw new NativeInvoiceIssuanceError('ISSUED_INVOICE_CONFLICT', 409);
      }
      if (state !== 'IN_PROGRESS') throw new NativeInvoiceIssuanceError('ATTEMPT_STATE_CONFLICT', 409);

      const allocated = await client.query(
        `INSERT INTO facturations_native_invoice_numbers (business_id,attempt_id)
         VALUES ($1,$2) RETURNING invoice_number`,
        [tenant, attemptId]
      );
      const number = allocated.rows[0].invoice_number;
      const confirmed = await client.query(
        `UPDATE facturations_provider_issuance_attempts
            SET state='CONFIRMED',provider_invoice_id=$3,provider_invoice_number=$4,
                finished_at=now()
          WHERE business_id=$1 AND id=$2
          RETURNING finished_at`,
        [tenant, attemptId, 'facturations-' + attemptId, number]
      );
      await client.query(
        `INSERT INTO facturations_provider_issuance_events
           (business_id,attempt_id,from_state,to_state,reason_code)
         VALUES ($1,$2,'IN_PROGRESS','CONFIRMED','PROVIDER_CONFIRMED')`,
        [tenant, attemptId]
      );
      const inserted = await client.query(
        `INSERT INTO facturations_issued_invoices
           (business_id,authorization_id,draft_id,attempt_id,provider,provider_invoice_id,
            official_invoice_number,request_hash,issued_snapshot,provider_confirmed_at)
         VALUES ($1,$2,$3,$4,'FACTURATIONS',$5,$6,$7,$8::jsonb,$9)
         RETURNING *`,
        [tenant, auth.id, auth.draft_id, attemptId, 'facturations-' + attemptId, number,
          auth.draft_request_hash, JSON.stringify(auth.snapshot), confirmed.rows[0].finished_at]
      );
      const issued = inserted.rows[0];
      const document = await insertDocument(client, issued);
      return resultOf(issued, document, false);
    });
  }

  // Issue, then bind the verified issuer profile and archive the issuer-qualified PDF.
  // Each step is atomic and idempotent, so a failure after issue() is resumed by repeating
  // the same call; the number is never allocated twice.
  async function issueAndArchive(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).sort().join(',') !==
          'authorizationId,confirmation,issuerProfileId,ownerId,sessionToken') {
      throw new NativeInvoiceIssuanceError('INVALID_NATIVE_ISSUANCE_REQUEST');
    }
    const issued = await issue({ authorizationId: input.authorizationId });
    const binding = await bindings.bind({
      confirmation: input.confirmation,
      issuedInvoiceId: issued.issuedInvoiceId,
      issuerProfileId: input.issuerProfileId,
      ownerId: input.ownerId,
      sessionToken: input.sessionToken,
    });
    const archive = await qualified.materialize({ bindingId: binding.id });
    return Object.freeze({
      ...issued,
      bindingId: binding.id,
      qualifiedDocumentId: archive.id,
      qualifiedDocumentSha256: archive.contentSha256,
    });
  }

  return Object.freeze({ issue, issueAndArchive });
}

module.exports = { createNativeInvoiceIssuance, NativeInvoiceIssuanceError };
