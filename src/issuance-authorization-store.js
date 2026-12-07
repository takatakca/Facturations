'use strict';

const crypto = require('node:crypto');
const { createNativeInvoiceIssuance } = require('./native-invoice-issuance');
const { createIssuerProfileStore } = require('./issuer-profile-store');
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PROVIDERS = Object.freeze(['WAVE', 'FACTURATIONS']);
const CONFIRMATION = 'AUTHORIZE_ISSUANCE_PENDING_PROVIDER';
const NATIVE_CONFIRMATION = 'ISSUE_NATIVE_INVOICE';
const BINDING_CONFIRMATION = 'BIND_VERIFIED_ISSUER_TO_INVOICE';

class IssuanceAuthorizationError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'IssuanceAuthorizationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function validateWrite(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !==
        'confirmation,draftId,expectedCustomerEmail,expectedTotalCents,ownerId,provider,sessionToken') {
    throw new IssuanceAuthorizationError('INVALID_AUTHORIZATION');
  }
  const { confirmation, draftId, ownerId, sessionToken, expectedTotalCents,
    expectedCustomerEmail, provider } = input;
  if (confirmation !== CONFIRMATION) {
    throw new IssuanceAuthorizationError('CONFIRMATION_REQUIRED');
  }
  if (!PROVIDERS.includes(provider)) throw new IssuanceAuthorizationError('INVALID_PROVIDER');
  if (typeof draftId !== 'string' || !UUID.test(draftId)) {
    throw new IssuanceAuthorizationError('INVALID_DRAFT_ID');
  }
  if (typeof ownerId !== 'string' || !UUID.test(ownerId)) {
    throw new IssuanceAuthorizationError('INVALID_OWNER_ID');
  }
  if (typeof sessionToken !== 'string' || !TOKEN.test(sessionToken)) {
    throw new IssuanceAuthorizationError('INVALID_SESSION', 401);
  }
  if (!Number.isSafeInteger(expectedTotalCents) || expectedTotalCents < 0 ||
      expectedTotalCents > 1_000_000_000_000) {
    throw new IssuanceAuthorizationError('INVALID_EXPECTED_TOTAL');
  }
  if (typeof expectedCustomerEmail !== 'string' || expectedCustomerEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(expectedCustomerEmail) ||
      /[\u0000-\u001f\u007f]/u.test(expectedCustomerEmail)) {
    throw new IssuanceAuthorizationError('INVALID_EXPECTED_RECIPIENT');
  }
  return Object.freeze({ confirmation, draftId, ownerId, sessionToken, expectedTotalCents,
    expectedCustomerEmail: expectedCustomerEmail.toLowerCase(), provider });
}

function validateRead(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'draftId,ownerId,sessionToken') {
    throw new IssuanceAuthorizationError('INVALID_AUTHORIZATION_LOOKUP');
  }
  if (typeof input.draftId !== 'string' || !UUID.test(input.draftId) ||
      typeof input.ownerId !== 'string' || !UUID.test(input.ownerId) ||
      typeof input.sessionToken !== 'string' || !TOKEN.test(input.sessionToken)) {
    throw new IssuanceAuthorizationError('INVALID_AUTHORIZATION_LOOKUP');
  }
  return input;
}

function resultOf(row) {
  return Object.freeze({
    id: row.id,
    draftId: row.draft_id,
    status: 'AUTHORIZED_PENDING_PROVIDER',
    provider: row.provider,
    authorizedBy: row.authorized_by,
    authorizedAt: row.authorized_at instanceof Date ? row.authorized_at.toISOString() : row.authorized_at,
    issued: row.issued_invoice_id ? true : false,
    officialInvoiceNumber: row.official_invoice_number || null,
    waveSynced: false,
    emailed: false,
  });
}

function validateNative(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !==
        'confirmation,draftId,expectedCustomerEmail,expectedTotalCents,issuerProfileId,ownerId,provider,sessionToken') {
    throw new IssuanceAuthorizationError('INVALID_NATIVE_ISSUANCE');
  }
  if (input.confirmation !== NATIVE_CONFIRMATION) {
    throw new IssuanceAuthorizationError('NATIVE_CONFIRMATION_REQUIRED');
  }
  if (input.provider !== 'FACTURATIONS') throw new IssuanceAuthorizationError('INVALID_PROVIDER');
  if (typeof input.issuerProfileId !== 'string' || !UUID.test(input.issuerProfileId)) {
    throw new IssuanceAuthorizationError('INVALID_ISSUER_PROFILE_ID');
  }
  return input;
}

function validateQualifiedLookup(input) {
  return validateRead(input);
}

function createIssuanceAuthorizationStore({ pool, businessId, renderer }) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function') {
    throw new TypeError('Dedicated PostgreSQL pool required');
  }
  if (typeof businessId !== 'string' || !businessId.trim() || businessId.trim().length > 200) {
    throw new TypeError('Dedicated business ID required');
  }
  const tenant = businessId.trim();

  async function getAuthorization(input) {
    const fields = validateRead(input);
    const digest = crypto.createHash('sha256').update(fields.sessionToken, 'utf8').digest();
    let found;
    try {
      found = await pool.query(
        `SELECT a.id,a.draft_id,a.authorized_by,a.provider,a.authorized_at,
                ii.id AS issued_invoice_id,ii.official_invoice_number
           FROM facturations_staff_sessions AS s
           JOIN facturations_staff_users AS u
             ON u.business_id=s.business_id AND u.id=s.user_id
           JOIN invoice_drafts AS d
             ON d.business_id=s.business_id AND d.id=$4 AND d.status='DRAFT'
           LEFT JOIN facturations_issuance_authorizations AS a
             ON a.business_id=d.business_id AND a.draft_id=d.id
           LEFT JOIN facturations_issued_invoices AS ii
             ON ii.business_id=a.business_id AND ii.authorization_id=a.id
          WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
            AND s.revoked_at IS NULL AND s.expires_at > now()
            AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'`,
        [tenant, fields.ownerId, digest, fields.draftId]
      );
    } catch {
      throw new IssuanceAuthorizationError('STORAGE_UNAVAILABLE', 503);
    }
    if (found.rows.length !== 1) throw new IssuanceAuthorizationError('OWNER_AUTH_REQUIRED', 403);
    return found.rows[0].id ? resultOf(found.rows[0]) : null;
  }

  async function authorize(input) {
    const fields = validateWrite(input);
    const digest = crypto.createHash('sha256').update(fields.sessionToken, 'utf8').digest();
    const client = await pool.connect();
    let transaction = false;
    try {
      await client.query('BEGIN');
      transaction = true;
      const owner = await client.query(
        `SELECT u.id FROM facturations_staff_sessions AS s
           JOIN facturations_staff_users AS u
             ON u.business_id=s.business_id AND u.id=s.user_id
          WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
            AND s.revoked_at IS NULL AND s.expires_at > now()
            AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'
          FOR SHARE OF s,u`,
        [tenant, fields.ownerId, digest]
      );
      if (!owner.rows.length) throw new IssuanceAuthorizationError('OWNER_AUTH_REQUIRED', 403);

      const draftResult = await client.query(
        `SELECT d.id,d.request_hash,d.snapshot,
                (a.id IS NOT NULL) AS internally_approved
           FROM invoice_drafts AS d
           LEFT JOIN facturations_draft_approvals AS a
             ON a.business_id=d.business_id AND a.draft_id=d.id
          WHERE d.business_id=$1 AND d.id=$2 AND d.status='DRAFT'`,
        [tenant, fields.draftId]
      );
      if (!draftResult.rows.length) throw new IssuanceAuthorizationError('DRAFT_NOT_FOUND', 404);
      const draft = draftResult.rows[0];
      if (!draft.internally_approved) {
        throw new IssuanceAuthorizationError('INTERNAL_APPROVAL_REQUIRED', 409);
      }
      if (draft.snapshot?.totalCents !== fields.expectedTotalCents ||
          typeof draft.snapshot?.customer?.email !== 'string' ||
          draft.snapshot.customer.email.toLowerCase() !== fields.expectedCustomerEmail) {
        throw new IssuanceAuthorizationError('AUTHORIZATION_DETAILS_CHANGED', 409);
      }

      const inserted = await client.query(
        `INSERT INTO facturations_issuance_authorizations
          (business_id,draft_id,authorized_by,request_hash,expected_total_cents,
           expected_customer_email,provider)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (business_id,draft_id) DO NOTHING
         RETURNING id,draft_id,authorized_by,request_hash,expected_total_cents,
                   expected_customer_email,provider,authorized_at`,
        [tenant, fields.draftId, fields.ownerId, draft.request_hash, fields.expectedTotalCents,
          fields.expectedCustomerEmail, fields.provider]
      );
      let row = inserted.rows[0];
      if (!row) {
        const prior = await client.query(
          `SELECT id,draft_id,authorized_by,request_hash,expected_total_cents,
                  expected_customer_email,provider,authorized_at
             FROM facturations_issuance_authorizations
            WHERE business_id=$1 AND draft_id=$2`,
          [tenant, fields.draftId]
        );
        row = prior.rows[0];
        if (!row || row.authorized_by !== fields.ownerId ||
            row.request_hash !== draft.request_hash ||
            Number(row.expected_total_cents) !== fields.expectedTotalCents ||
            row.expected_customer_email !== fields.expectedCustomerEmail ||
            row.provider !== fields.provider) {
          throw new IssuanceAuthorizationError('ALREADY_AUTHORIZED', 409);
        }
      }
      await client.query('COMMIT');
      transaction = false;
      return resultOf(row);
    } catch (error) {
      if (transaction) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error. */ }
      }
      throw error;
    } finally {
      client.release();
    }
  }

  const profiles = createIssuerProfileStore({ pool, businessId: tenant });
  const nativeIssuance = createNativeInvoiceIssuance({ pool, businessId: tenant, renderer });

  // Owner-confirmed first-party issuance: records (or replays) the FACTURATIONS authorization, then
  // issues, binds the verified issuer profile and archives the qualified PDF. Idempotent.
  async function issueNative(input) {
    const fields = validateNative(input);
    const authorization = await authorize({
      confirmation: CONFIRMATION, draftId: fields.draftId, ownerId: fields.ownerId,
      sessionToken: fields.sessionToken, expectedTotalCents: fields.expectedTotalCents,
      expectedCustomerEmail: fields.expectedCustomerEmail, provider: 'FACTURATIONS',
    });
    try {
      const done = await nativeIssuance.issueAndArchive({
        authorizationId: authorization.id, confirmation: BINDING_CONFIRMATION,
        issuerProfileId: fields.issuerProfileId, ownerId: fields.ownerId,
        sessionToken: fields.sessionToken,
      });
      return Object.freeze({ ...authorization, issued: true,
        officialInvoiceNumber: done.officialInvoiceNumber,
        qualifiedDocumentId: done.qualifiedDocumentId,
        qualifiedDocumentSha256: done.qualifiedDocumentSha256 });
    } catch (error) {
      if (error instanceof IssuanceAuthorizationError) throw error;
      if (error && typeof error.code === 'string' && Number.isInteger(error.statusCode)) {
        throw new IssuanceAuthorizationError(error.code, error.statusCode);
      }
      throw new IssuanceAuthorizationError('STORAGE_UNAVAILABLE', 503);
    }
  }

  // Owner-only read of the archived issuer-qualified PDF for a FACTURATIONS invoice of this draft.
  async function getQualifiedPdf(input) {
    const fields = validateQualifiedLookup(input);
    const digest = crypto.createHash('sha256').update(fields.sessionToken, 'utf8').digest();
    let found;
    try {
      found = await pool.query(
        `SELECT q.id,q.content_sha256,q.byte_length,q.pdf_bytes,
                i.id AS issued_invoice_id,i.official_invoice_number
           FROM facturations_staff_sessions AS s
           JOIN facturations_staff_users AS u
             ON u.business_id=s.business_id AND u.id=s.user_id
           JOIN facturations_issued_invoices AS i
             ON i.business_id=s.business_id AND i.draft_id=$4 AND i.provider='FACTURATIONS'
           JOIN facturations_qualified_invoice_documents AS q
             ON q.business_id=i.business_id AND q.issued_invoice_id=i.id
          WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
            AND s.revoked_at IS NULL AND s.expires_at > now()
            AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'`,
        [tenant, fields.ownerId, digest, fields.draftId]
      );
    } catch {
      throw new IssuanceAuthorizationError('STORAGE_UNAVAILABLE', 503);
    }
    if (found.rows.length !== 1) throw new IssuanceAuthorizationError('QUALIFIED_DOCUMENT_NOT_FOUND', 404);
    const row = found.rows[0];
    return Object.freeze({
      id: row.id,
      issuedInvoiceId: row.issued_invoice_id,
      officialInvoiceNumber: row.official_invoice_number,
      contentSha256: row.content_sha256,
      byteLength: Number(row.byte_length),
      pdfBytes: Buffer.from(row.pdf_bytes),
    });
  }

  // Latest verified issuer profile for the review screen, or null when none exists yet.
  async function getIssuerForReview() {
    try {
      const profile = await profiles.getLatest();
      return Object.freeze({ id: profile.id, legalName: profile.legalName, version: profile.version });
    } catch (error) {
      if (error && error.statusCode === 404) return null;
      throw new IssuanceAuthorizationError('STORAGE_UNAVAILABLE', 503);
    }
  }

  return Object.freeze({ authorize, getAuthorization, issueNative, getQualifiedPdf, getIssuerForReview });
}

module.exports = {
  createIssuanceAuthorizationStore,
  IssuanceAuthorizationError,
  validateIssuanceAuthorization: validateWrite,
};
