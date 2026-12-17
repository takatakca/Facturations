'use strict';

const { createHash } = require('node:crypto');
const { withTenantTransaction } = require('./tenant-transaction');
const nodemailer = require('nodemailer');
const { createDeliveryAuthorizationStore } = require('./delivery-authorization-store');
const { createDeliveryAttemptStore } = require('./delivery-attempt-store');
const { createDeliveryExecutor } = require('./delivery-executor');

const SMTP_CONFIRMATION = 'SEND_ARCHIVED_PDF_SMTP';
// Use a single mailbox in both the MIME header and SMTP envelope.
function mailbox(value) {
  if (typeof value !== 'string' || value.length > 254 || /[^!-~]/.test(value)) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  const labels = domain.split('.');
  return local.length <= 64 && local.split('.').every(atom => /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/.test(atom)) &&
    labels.length > 1 && labels.every(label => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
}

function smtpSettings(env) {
  const { FACTURATIONS_SMTP_HOST: host, FACTURATIONS_SMTP_PORT: rawPort,
    FACTURATIONS_SMTP_USER: user, FACTURATIONS_SMTP_PASSWORD: pass,
    FACTURATIONS_SMTP_FROM: from } = env;
  if ([host, rawPort, user, pass, from].every(value => !value)) return null;
  const port = Number(rawPort ?? '465');
  if (!host || !/^[a-z0-9.-]+$/i.test(host) || !user || !pass || !mailbox(from) ||
      !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('INVALID_SMTP_CONFIGURATION');
  return { host, port, user, pass, from };
}

function createSmtpTransport({ host, port, user, pass }, ca) {
  // Port 587 (Gmail de l'agence, décision G2 du propriétaire 2026-12-07) : STARTTLS —
  // connexion en clair puis montée TLS, refusée si le relais n'offre pas STARTTLS.
  // Tous les autres ports (dont 465 par défaut) gardent le TLS implicite.
  return nodemailer.createTransport({
    host, port, secure: port !== 587, ...(port === 587 ? { requireTLS: true } : {}),
    auth: { user, pass },
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
    disableFileAccess: true, disableUrlAccess: true,
  });
}

function conflict() { return Object.assign(new Error('SMTP_AUTHORIZATION_MISMATCH'), { statusCode: 409 }); }

function createSmtpDelivery({ pool, businessId, from, transport }) {
  if (!mailbox(from) || typeof transport?.sendMail !== 'function') throw new TypeError('SMTP transport required');
  const scope = { pool, businessId, provider: 'SMTP' };
  const consents = createDeliveryAuthorizationStore(scope);
  const attempts = createDeliveryAttemptStore(scope);

  async function sendDocument(attempt) {
    const found = await withTenantTransaction(pool, businessId, client => client.query(
      `SELECT q.pdf_bytes,q.content_sha256,a.qualified_document_sha256,a.expected_recipient_email,
              i.official_invoice_number
         FROM facturations_delivery_attempts t
         JOIN facturations_delivery_authorizations a ON a.business_id=t.business_id AND a.id=t.authorization_id
         JOIN facturations_qualified_invoice_documents q ON q.business_id=a.business_id AND q.id=a.qualified_document_id
         JOIN facturations_issued_invoices i ON i.business_id=a.business_id AND i.id=q.issued_invoice_id
        WHERE t.business_id=$1 AND t.id=$2 AND t.operation_key=$3 AND t.state='IN_PROGRESS'
          AND a.provider='SMTP' AND t.provider='SMTP' AND i.provider='FACTURATIONS'
          AND a.issued_invoice_id=i.id AND t.issued_invoice_id=i.id AND t.qualified_document_id=q.id
          AND a.expected_recipient_email=lower(i.issued_snapshot#>>'{customer,email}')`,
      [businessId, attempt.attemptId, attempt.operationKey]));
    const row = found.rows[0];
    if (!row || !Buffer.isBuffer(row.pdf_bytes) || row.content_sha256 !== row.qualified_document_sha256 ||
        createHash('sha256').update(row.pdf_bytes).digest('hex') !== row.qualified_document_sha256) {
      return { status: 'FAILED', reasonCode: 'ARCHIVE_MISMATCH' };
    }
    const to = row.expected_recipient_email;
    const number = row.official_invoice_number;
    if (!mailbox(to) || !/^FAC-[1-9][0-9]*$/.test(number)) return { status: 'FAILED', reasonCode: 'INVALID_SMTP_ENVELOPE' };
    const messageId = '<' + attempt.operationKey + '@' + from.split('@')[1] + '>';
    try {
      const result = await transport.sendMail({
        from: { address: from, name: '' }, to: { address: to, name: '' }, envelope: { from, to: [to] },
        messageId, subject: 'Facture / Invoice ' + number,
        text: `Bonjour,\n\nVotre facture ${number} est en pièce jointe.\n\nHello,\n\nYour invoice ${number} is attached.\n`,
        attachments: [{ filename: number + '.pdf', contentType: 'application/pdf', content: row.pdf_bytes }],
      });
      if (result.accepted?.length === 1 && result.accepted[0] === to &&
          /^250(?:[ -]|$)/.test(result.response) && result.messageId === messageId) {
        return { status: 'CONFIRMED', providerMessageId: messageId };
      }
      return { status: 'AMBIGUOUS', reasonCode: 'SMTP_RESULT_UNCONFIRMED' };
    } catch (error) {
      if (error.responseCode >= 400 && error.responseCode <= 599) {
        return { status: 'FAILED', reasonCode: error.responseCode < 500 ? 'SMTP_TEMPORARY_REJECTION' : 'SMTP_REJECTED' };
      }
      return { status: 'AMBIGUOUS', reasonCode: 'SMTP_ACCEPTANCE_UNKNOWN' };
    }
  }

  const executor = createDeliveryExecutor({ attemptStore: attempts, adapter: { sendDocument } });

  async function review(draftId) {
    const found = await withTenantTransaction(pool, businessId, client => client.query(
      `SELECT q.id,q.content_sha256,lower(i.issued_snapshot#>>'{customer,email}') AS recipient,
              t.state,t.operation_key,t.provider_message_id
         FROM facturations_issued_invoices i JOIN facturations_qualified_invoice_documents q
           ON q.business_id=i.business_id AND q.issued_invoice_id=i.id
         LEFT JOIN facturations_delivery_authorizations a
           ON a.business_id=q.business_id AND a.qualified_document_id=q.id AND a.provider='SMTP'
         LEFT JOIN facturations_delivery_attempts t
           ON t.business_id=a.business_id AND t.authorization_id=a.id AND t.provider='SMTP'
        WHERE i.business_id=$1 AND i.draft_id=$2 AND i.provider='FACTURATIONS'`, [businessId, draftId]));
    return found.rows[0] || null;
  }

  async function submit({ draftId, ownerId, sessionToken, documentId, digest, recipient, confirmation }) {
    const current = await review(draftId);
    if (confirmation !== SMTP_CONFIRMATION || !current || current.id !== documentId ||
        current.content_sha256 !== digest || !mailbox(recipient) || current.recipient !== recipient) {
      throw conflict();
    }
    const auth = await consents.authorize({ ownerId, sessionToken, confirmation,
      qualifiedDocumentId: documentId, expectedRecipientEmail: recipient });
    const attempt = await attempts.prepare({ authorizationId: auth.id });
    if (attempt.state !== 'PREPARED') return attempt;
    try { return await executor.execute({ attemptId: attempt.id }); }
    catch (error) {
      if (['INVALID_ATTEMPT_STATE','AMBIGUOUS_REQUIRES_RECONCILIATION'].includes(error.code)) {
        return attempts.get({ attemptId: attempt.id });
      }
      throw error;
    }
  }
  return Object.freeze({ review, submit });
}

module.exports = { createSmtpDelivery, createSmtpTransport, smtpSettings, SMTP_CONFIRMATION };
