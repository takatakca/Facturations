'use strict';

// Private encrypted receipt storage (issue #187). Local filesystem backend,
// AES-256-GCM with a fresh random nonce per object. The business id and the
// tenant fingerprint are authenticated (AAD), so ciphertext cannot be read
// under another business or renamed to another fingerprint. File names are an
// digest of the tenant fingerprint: they reveal neither business nor content.
// Keys come from the caller (private environment); this module never logs,
// returns or persists key material. No network call, no OCR, no email.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { MAX_RECEIPT_BYTES } = require('./receipt-evidence-preflight');

const MAGIC = Buffer.from('FRV1');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/u;
const FINGERPRINT_PATTERN = /^[a-f0-9]{64}$/u;

class ReceiptVaultError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ReceiptVaultError';
    this.code = code;
  }
}

function assertBusinessId(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 200 ||
      value.trim() !== value || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new ReceiptVaultError('INVALID_BUSINESS_SCOPE');
  }
  return value;
}

function assertFingerprint(value) {
  if (typeof value !== 'string' || !FINGERPRINT_PATTERN.test(value)) {
    throw new ReceiptVaultError('INVALID_RECEIPT_FINGERPRINT');
  }
  return value;
}

function createReceiptVault({ directory, keys, activeKeyId } = {}) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) {
    throw new ReceiptVaultError('INVALID_VAULT_DIRECTORY');
  }
  if (!keys || typeof keys !== 'object' || Array.isArray(keys) || !Object.keys(keys).length) {
    throw new ReceiptVaultError('INVALID_VAULT_KEYS');
  }
  const keyring = new Map();
  for (const [id, key] of Object.entries(keys)) {
    if (!KEY_ID_PATTERN.test(id) || !Buffer.isBuffer(key) || key.length !== 32) {
      throw new ReceiptVaultError('INVALID_VAULT_KEYS');
    }
    keyring.set(id, Buffer.from(key));
  }
  if (!keyring.has(activeKeyId)) throw new ReceiptVaultError('INVALID_ACTIVE_KEY');

  function objectKey(businessId, fingerprint) {
    // Stable and independent of key rotation: tenant-scoped digest only.
    return crypto.createHash('sha256')
      .update('receipt-object-key-v1\0').update(businessId, 'utf8')
      .update('\0').update(fingerprint, 'ascii').digest('hex');
  }

  function aad(businessId, fingerprint, keyId) {
    return Buffer.from(`facturations-receipt-v1\0${businessId}\0${fingerprint}\0${keyId}`, 'utf8');
  }

  function put({ businessId, fingerprint, bytes }) {
    assertBusinessId(businessId);
    assertFingerprint(fingerprint);
    if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_RECEIPT_BYTES) {
      throw new ReceiptVaultError('INVALID_RECEIPT_SIZE');
    }
    const key = objectKey(businessId, fingerprint);
    const target = path.join(directory, key);
    const nonce = crypto.randomBytes(NONCE_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyring.get(activeKeyId), nonce);
    cipher.setAAD(aad(businessId, fingerprint, activeKeyId));
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
    const keyIdBytes = Buffer.from(activeKeyId, 'ascii');
    const blob = Buffer.concat([MAGIC, Buffer.from([keyIdBytes.length]), keyIdBytes, nonce, cipher.getAuthTag(), ciphertext]);
    try {
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const directoryStat = fs.lstatSync(directory);
      if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || (directoryStat.mode & 0o077) !== 0) {
        throw new ReceiptVaultError('VAULT_DIRECTORY_INSECURE');
      }
    } catch (error) {
      if (error instanceof ReceiptVaultError) throw error;
      throw new ReceiptVaultError('VAULT_DIRECTORY_UNAVAILABLE');
    }
    const temp = `${target}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(temp, blob, { mode: 0o600, flag: 'wx' });
      // link() fails if the object exists: stored receipts are never overwritten.
      fs.linkSync(temp, target);
    } catch (error) {
      if (error.code !== 'EEXIST') throw new ReceiptVaultError('VAULT_WRITE_FAILED');
      // A prior process may have written the encrypted object before its DB
      // metadata transaction failed. Authenticate it and preserve its key ID.
      try {
        const existing = fs.readFileSync(target);
        const idLength = existing[4];
        const keyId = existing.subarray(5, 5 + idLength).toString('ascii');
        get({ businessId, fingerprint });
        return Object.freeze({ objectKey: key, keyId, created: false });
      } catch { throw new ReceiptVaultError('VAULT_WRITE_FAILED'); }
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return Object.freeze({ objectKey: key, keyId: activeKeyId, created: true });
  }

  function get({ businessId, fingerprint }) {
    assertBusinessId(businessId);
    assertFingerprint(fingerprint);
    let blob;
    const target = path.join(directory, objectKey(businessId, fingerprint));
    try {
      const stat = fs.lstatSync(target);
      if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0) throw new ReceiptVaultError('RECEIPT_CORRUPT');
      blob = fs.readFileSync(target);
    } catch (error) {
      if (error instanceof ReceiptVaultError) throw error;
      throw new ReceiptVaultError('RECEIPT_NOT_FOUND');
    }
    if (blob.length < MAGIC.length + 1 + NONCE_BYTES + TAG_BYTES || !blob.subarray(0, 4).equals(MAGIC)) {
      throw new ReceiptVaultError('RECEIPT_CORRUPT');
    }
    const idLength = blob[4];
    const keyId = blob.subarray(5, 5 + idLength).toString('ascii');
    const key = keyring.get(keyId);
    if (!key) throw new ReceiptVaultError('UNKNOWN_KEY_ID');
    let offset = 5 + idLength;
    const nonce = blob.subarray(offset, offset + NONCE_BYTES); offset += NONCE_BYTES;
    const tag = blob.subarray(offset, offset + TAG_BYTES); offset += TAG_BYTES;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAAD(aad(businessId, fingerprint, keyId));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(blob.subarray(offset)), decipher.final()]);
    } catch {
      throw new ReceiptVaultError('RECEIPT_AUTH_FAILED');
    }
  }

  return Object.freeze({ put, get });
}

module.exports = { ReceiptVaultError, createReceiptVault };
