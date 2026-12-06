'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {
  MAX_RECEIPT_BYTES, ReceiptEvidenceError,
  preflightReceiptEvidence, sameBusinessDuplicate,
} = require('../src/receipt-evidence-preflight');

const pdf = () => Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const example = (changes = {}) => ({
  businessId: 'business-A',
  bytes: pdf(),
  filename: 'facture-source.pdf',
  mimeType: 'application/pdf',
  ...changes,
});

test('receipt preflight hashes exact bytes without posting accounting or sending externally', () => {
  const source = example();
  const result = preflightReceiptEvidence(source);
  assert.equal(result.sha256, crypto.createHash('sha256').update(source.bytes).digest('hex'));
  assert.match(result.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.accountingPosted, false);
  assert.equal(result.customerMessageSent, false);
  assert.equal(result.paymentTriggered, false);
  assert.ok(Object.isFrozen(result));
  assert.ok(!Object.hasOwn(result, 'businessId'));
  assert.ok(!Object.hasOwn(result, 'filename'));
  assert.ok(!Object.hasOwn(result, 'bytes'));
});

test('exact identical receipt is detected only inside the same business', () => {
  const original = preflightReceiptEvidence(example());
  const exactCopy = preflightReceiptEvidence(example({ filename: 'copie.pdf' }));
  const secondTenant = preflightReceiptEvidence(example({ businessId: 'business-B' }));
  const changedContent = preflightReceiptEvidence(example({ bytes: Buffer.from('%PDF-1.7\nDifferent') }));
  assert.ok(sameBusinessDuplicate(original, exactCopy));
  assert.equal(sameBusinessDuplicate(original, secondTenant), false);
  assert.equal(sameBusinessDuplicate(original, changedContent), false);
  assert.equal(secondTenant.sha256, original.sha256);
  assert.notEqual(secondTenant.fingerprint, original.fingerprint);
});

test('valid JPEG and PNG signatures accepted without OCR or content interpretation', () => {
  const jpeg = Buffer.concat([Buffer.from('ffd8ffe000112233', 'hex'), Buffer.from('DATA')]);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('DATA')]);
  assert.equal(preflightReceiptEvidence(example({
    bytes: jpeg, filename: 'reçu.jpeg', mimeType: 'image/jpeg',
  })).mimeType, 'image/jpeg');
  assert.equal(preflightReceiptEvidence(example({
    bytes: png, filename: 'facture.png', mimeType: 'image/png',
  })).mimeType, 'image/png');
});

test('rejects malformed and unbounded input, unsupported formats and fake signatures', () => {
  const bad = [
    null, {}, [], { ...example(), extra: 'injection' },
    example({ businessId: '' }),
    example({ businessId: ' business-A' }),
    example({ businessId: 'x\ny' }),
    example({ filename: '../facture.pdf' }),
    example({ filename: 'facture.pdf.exe' }),
    example({ filename: 'a\\facture.pdf' }),
    example({ filename: 'invoice\u202e.pdf' }),
    example({ mimeType: 'image/svg+xml', filename: 'evil.svg' }),
    example({ mimeType: 'image/jpeg', filename: 'photo.jpg' }),
    example({ bytes: Buffer.from('plain text') }),
    example({ bytes: 'not binary' }),
    example({ bytes: Buffer.alloc(7) }),
    example({ bytes: Buffer.alloc(MAX_RECEIPT_BYTES + 1) }),
  ];
  for (const input of bad) {
    assert.throws(() => preflightReceiptEvidence(input), ReceiptEvidenceError);
  }
});

test('spoofed hashes cannot bypass duplicate input validation', () => {
  const valid = preflightReceiptEvidence(example());
  for (const spoof of [null, {}, { fingerprint: '' }, { fingerprint: 'z'.repeat(64) }]) {
    assert.throws(() => sameBusinessDuplicate(valid, spoof), ReceiptEvidenceError);
  }
});
