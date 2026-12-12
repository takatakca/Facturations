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
const { MAX_RECEIPT_BYTES, preflightReceiptEvidence } = require('./receipt-evidence-preflight');

const MAGIC = Buffer.from('FRV1');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + NONCE_BYTES + TAG_BYTES;
const MAX_KEY_ID_BYTES = 64;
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

function sameObject(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

function checkDirectory(stat, expected) {
  if (!stat.isDirectory() || (stat.mode & 0o777n) !== 0o700n) {
    throw new ReceiptVaultError('VAULT_DIRECTORY_INSECURE');
  }
  if (expected && !sameObject(stat, expected)) throw new ReceiptVaultError('VAULT_DIRECTORY_UNAVAILABLE');
}

function withDirectory(directory, expected, work) {
  try {
    const before = fs.lstatSync(directory, { bigint: true });
    checkDirectory(before, expected);
    fs.accessSync(directory, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    const fd = fs.openSync(directory, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
    try {
      const identity = fs.fstatSync(fd, { bigint: true });
      checkDirectory(identity, before);
      // In the Linux container, keep object paths anchored to the opened volume
      // even if an operator replaces the mount in the middle of this operation.
      const root = process.platform === 'linux' ? '/proc/self/fd/' + fd : directory;
      checkDirectory(fs.statSync(root, { bigint: true }), identity);
      const result = work(root, fd, identity);
      checkDirectory(fs.lstatSync(directory, { bigint: true }), identity);
      return result;
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    if (error instanceof ReceiptVaultError) throw error;
    throw new ReceiptVaultError('VAULT_DIRECTORY_UNAVAILABLE');
  }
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
  directory = path.resolve(directory);
  const volume = withDirectory(directory, null, (_root, _fd, identity) => identity);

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
    const nonce = crypto.randomBytes(NONCE_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyring.get(activeKeyId), nonce);
    cipher.setAAD(aad(businessId, fingerprint, activeKeyId));
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
    const keyIdBytes = Buffer.from(activeKeyId, 'ascii');
    const blob = Buffer.concat([MAGIC, Buffer.from([keyIdBytes.length]), keyIdBytes, nonce, cipher.getAuthTag(), ciphertext]);
    return withDirectory(directory, volume, (root, directoryFd) => {
      const target = path.join(root, key);
      const temp = `${target}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      try {
        let created = true;
        const fd = fs.openSync(temp, 'wx', 0o600);
        try {
          fs.writeFileSync(fd, blob);
          fs.fsyncSync(fd);
          try {
            fs.linkSync(temp, target);
          } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            created = false;
          }
        } finally {
          // Only this writer's successful exclusive open grants cleanup rights.
          try { fs.closeSync(fd); } finally { fs.unlinkSync(temp); }
        }
        // A previous writer may have stopped after link(), before directory
        // sync or database insertion. Authenticate and sync that exact object.
        let keyId = activeKeyId;
        if (!created) {
          const existing = readObject(target, businessId, fingerprint, true);
          if (!existing.bytes.equals(bytes)) throw new ReceiptVaultError('RECEIPT_CORRUPT');
          keyId = existing.keyId;
        }
        fs.fsyncSync(directoryFd);
        return Object.freeze({ objectKey: key, keyId, created });
      } catch { throw new ReceiptVaultError('VAULT_WRITE_FAILED'); }
    });
  }

  function readEntry({ businessId, fingerprint }) {
    assertBusinessId(businessId);
    assertFingerprint(fingerprint);
    const key = objectKey(businessId, fingerprint);
    return withDirectory(directory, volume, root => ({
      ...readObject(path.join(root, key), businessId, fingerprint, false),
      objectKey: key,
    }));
  }

  function get(scope) {
    return readEntry(scope).bytes;
  }

  // Only the derived path is opened. A database pointer is evidence to
  // compare, never a filename to trust after restoring independent backups.
  function getForReceipt({ businessId, receipt }) {
    const { bytes, objectKey, keyId } = readEntry({ businessId, fingerprint: receipt.fingerprint });
    const mimeType = receipt.mime_type;
    const extension = mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : 'jpg';
    if (receipt.object_key !== objectKey || receipt.encryption_key_id !== keyId ||
        receipt.size_bytes !== bytes.length) throw new ReceiptVaultError('RECEIPT_CORRUPT');
    try {
      const evidence = preflightReceiptEvidence({ businessId, bytes, mimeType, filename: 'receipt.' + extension });
      if (evidence.fingerprint !== receipt.fingerprint) throw new ReceiptVaultError('RECEIPT_CORRUPT');
    } catch {
      throw new ReceiptVaultError('RECEIPT_CORRUPT');
    }
    return bytes;
  }

  function readObject(target, businessId, fingerprint, sync) {
    try {
      const fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || (stat.mode & 0o077) !== 0 ||
            stat.size > HEADER_BYTES + MAX_KEY_ID_BYTES + MAX_RECEIPT_BYTES) {
          throw new ReceiptVaultError('RECEIPT_CORRUPT');
        }
        const object = decrypt(fs.readFileSync(fd), businessId, fingerprint);
        if (sync) fs.fsyncSync(fd);
        return object;
      } finally {
        fs.closeSync(fd);
      }
    } catch (error) {
      if (error instanceof ReceiptVaultError) throw error;
      if (error.code === 'ELOOP') throw new ReceiptVaultError('RECEIPT_CORRUPT');
      throw new ReceiptVaultError('RECEIPT_NOT_FOUND');
    }
  }

  function decrypt(blob, businessId, fingerprint) {
    if (blob.length < HEADER_BYTES || !blob.subarray(0, 4).equals(MAGIC)) {
      throw new ReceiptVaultError('RECEIPT_CORRUPT');
    }
    const idLength = blob[4];
    const payloadSize = blob.length - HEADER_BYTES - idLength;
    const keyId = blob.subarray(5, 5 + idLength).toString('latin1');
    if (payloadSize < 1 || payloadSize > MAX_RECEIPT_BYTES || !KEY_ID_PATTERN.test(keyId)) {
      throw new ReceiptVaultError('RECEIPT_CORRUPT');
    }
    const key = keyring.get(keyId);
    if (!key) throw new ReceiptVaultError('UNKNOWN_KEY_ID');
    let offset = 5 + idLength;
    const nonce = blob.subarray(offset, offset + NONCE_BYTES); offset += NONCE_BYTES;
    const tag = blob.subarray(offset, offset + TAG_BYTES); offset += TAG_BYTES;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAAD(aad(businessId, fingerprint, keyId));
      decipher.setAuthTag(tag);
      return { keyId, bytes: Buffer.concat([decipher.update(blob.subarray(offset)), decipher.final()]) };
    } catch {
      throw new ReceiptVaultError('RECEIPT_AUTH_FAILED');
    }
  }

  return Object.freeze({ put, get, getForReceipt });
}

module.exports = { ReceiptVaultError, createReceiptVault };
