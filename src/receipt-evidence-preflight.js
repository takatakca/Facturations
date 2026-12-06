'use strict';

// Bounded, offline preflight for receipt evidence. This module does NOT
// upload files, OCR, store personal data, book an expense or authorize payment.
// Callers must separately authenticate and authorize a specific business.
const crypto = require('node:crypto');

const MAX_RECEIPT_BYTES = 15 * 1024 * 1024;
const FILE_EXTENSIONS = Object.freeze({
  'application/pdf': Object.freeze(['pdf']),
  'image/jpeg': Object.freeze(['jpg', 'jpeg']),
  'image/png': Object.freeze(['png']),
});

class ReceiptEvidenceError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ReceiptEvidenceError';
    this.code = code;
  }
}

function assertBusinessId(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 200 ||
      value.trim() !== value || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new ReceiptEvidenceError('INVALID_BUSINESS_SCOPE');
  }
  return value;
}

function assertFilename(value, mimeType) {
  if (typeof value !== 'string' || value.length < 5 || value.length > 180 ||
      value.trim() !== value || /[\/\\\u0000-\u001f\u007f\u202a-\u202e]/u.test(value)) {
    throw new ReceiptEvidenceError('INVALID_RECEIPT_FILENAME');
  }
  const extension = value.split('.').pop().toLowerCase();
  if (!FILE_EXTENSIONS[mimeType]?.includes(extension)) {
    throw new ReceiptEvidenceError('RECEIPT_EXTENSION_MISMATCH');
  }
}

function assertFileSignature(bytes, mimeType) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.length > MAX_RECEIPT_BYTES) {
    throw new ReceiptEvidenceError('INVALID_RECEIPT_SIZE');
  }
  let valid = false;
  if (mimeType === 'application/pdf') {
    valid = bytes.subarray(0, 5).equals(Buffer.from('%PDF-'));
  } else if (mimeType === 'image/jpeg') {
    valid = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  } else if (mimeType === 'image/png') {
    valid = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  }
  if (!valid) throw new ReceiptEvidenceError('RECEIPT_SIGNATURE_MISMATCH');
}

function preflightReceiptEvidence(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'businessId,bytes,filename,mimeType') {
    throw new ReceiptEvidenceError('INVALID_RECEIPT_INPUT');
  }
  const businessId = assertBusinessId(input.businessId);
  if (!Object.hasOwn(FILE_EXTENSIONS, input.mimeType)) {
    throw new ReceiptEvidenceError('UNSUPPORTED_RECEIPT_TYPE');
  }
  assertFilename(input.filename, input.mimeType);
  assertFileSignature(input.bytes, input.mimeType);
  const sha256 = crypto.createHash('sha256').update(input.bytes).digest('hex');
  // Domain separator and tenant scope: identical files across unrelated
  // businesses do not cause cross-tenant duplicate detection.
  const fingerprint = crypto.createHash('sha256')
    .update('facturations-receipt-evidence-v1\0')
    .update(businessId, 'utf8')
    .update('\0')
    .update(sha256, 'ascii')
    .digest('hex');
  return Object.freeze({
    sha256,
    fingerprint,
    mimeType: input.mimeType,
    sizeBytes: input.bytes.length,
    status: 'REVIEW_REQUIRED',
    accountingPosted: false,
    customerMessageSent: false,
    paymentTriggered: false,
  });
}

function sameBusinessDuplicate(first, second) {
  if (!first || !second ||
      !/^[a-f0-9]{64}$/u.test(first.fingerprint || '') ||
      !/^[a-f0-9]{64}$/u.test(second.fingerprint || '')) {
    throw new ReceiptEvidenceError('INVALID_RECEIPT_FINGERPRINT');
  }
  return crypto.timingSafeEqual(
    Buffer.from(first.fingerprint, 'hex'),
    Buffer.from(second.fingerprint, 'hex')
  );
}

module.exports = {
  MAX_RECEIPT_BYTES,
  ReceiptEvidenceError,
  preflightReceiptEvidence,
  sameBusinessDuplicate,
};
