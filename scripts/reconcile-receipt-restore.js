'use strict';

// Local recovery exercise only. The caller supplies a complete snapshot of
// one business and its dedicated offline volume. No connection or CLI.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createReceiptVault, ReceiptVaultError } = require('../src/receipt-vault');
const { MAX_RECEIPT_BYTES } = require('../src/receipt-evidence-preflight');

const DIGEST = /^[a-f0-9]{64}$/;
const TEMPORARY = /^[a-f0-9]{64}\.[a-f0-9]{12}\.tmp$/;
const INCOMPLETE = Object.freeze({ complete: false, ok: false });

function snapshot(directory) {
  const stat = fs.lstatSync(directory, { bigint: true });
  if (!stat.isDirectory() || (stat.mode & 0o777n) !== 0o700n) return null;
  return [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs].join('/');
}

async function reconcileReceiptRestore(input) {
  try {
    const { directory, keys, activeKeyId, businessId, rows, expectedRows, maxEntries, maxBytes } = input;
    if (typeof businessId !== 'string' || !businessId || businessId.length > 200 ||
        businessId.trim() !== businessId || /[\u0000-\u001f\u007f]/u.test(businessId) ||
        !path.isAbsolute(directory) || !Number.isSafeInteger(expectedRows) || expectedRows < 0 ||
        !Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 100000 ||
        expectedRows > maxEntries || !Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
        Object.keys(keys).length > 8) return INCOMPLETE;

    const root = path.resolve(directory);
    const before = snapshot(root);
    if (!before) return INCOMPLETE;
    const vault = createReceiptVault({ directory: root, keys, activeKeyId });
    const pending = new Map();
    const fingerprints = new Set();
    for await (const row of rows) {
      const { business_id, object_key, fingerprint, size_bytes, mime_type, encryption_key_id } = row;
      if (pending.size >= expectedRows || business_id !== businessId ||
          typeof object_key !== 'string' || !DIGEST.test(object_key) || pending.has(object_key) ||
          typeof fingerprint !== 'string' || !DIGEST.test(fingerprint) || fingerprints.has(fingerprint) ||
          !Number.isInteger(size_bytes) || size_bytes < 8 || size_bytes > MAX_RECEIPT_BYTES ||
          !['application/pdf', 'image/jpeg', 'image/png'].includes(mime_type) ||
          typeof encryption_key_id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(encryption_key_id)) {
        return INCOMPLETE;
      }
      pending.set(object_key, { object_key, fingerprint, size_bytes, mime_type, encryption_key_id });
      fingerprints.add(fingerprint);
    }
    if (pending.size !== expectedRows || snapshot(root) !== before) return INCOMPLETE;

    const counts = { verified: 0, retainedKey: 0, missing: 0, orphan: 0, corrupt: 0,
      unknownKey: 0, temporary: 0, unexpected: 0 };
    const verifiedKeys = new Set();
    let entries = 0;
    let remaining = maxBytes;
    const inventory = fs.opendirSync(root);
    try {
      for (let entry; (entry = inventory.readSync());) {
        if (++entries > maxEntries) return INCOMPLETE;
        const receipt = pending.get(entry.name);
        if (!entry.isFile()) {
          if (receipt) {
            pending.delete(entry.name);
            counts.corrupt++;
          } else counts.unexpected++;
          continue;
        }
        if (!receipt) {
          if (DIGEST.test(entry.name)) counts.orphan++;
          else if (TEMPORARY.test(entry.name)) counts.temporary++;
          else counts.unexpected++;
          continue;
        }
        pending.delete(entry.name);
        // Check the v1 address before charging the I/O budget. A mismatched
        // pointer must never cause a second, potentially larger object read.
        const expectedName = createHash('sha256').update('receipt-object-key-v1\0')
          .update(businessId).update('\0').update(receipt.fingerprint).digest('hex');
        if (entry.name !== expectedName) {
          counts.corrupt++;
          continue;
        }
        const stat = fs.lstatSync(path.join(root, entry.name));
        if (!stat.isFile() || stat.nlink !== 1) {
          counts.corrupt++;
          continue;
        }
        if (stat.size > remaining) return INCOMPLETE;
        remaining -= stat.size;
        try {
          // getForReceipt derives the path itself and verifies tenant, key,
          // ciphertext, file signature, byte count and scoped fingerprint.
          const bytes = vault.getForReceipt({ businessId, receipt });
          bytes.fill(0);
          counts.verified++;
          verifiedKeys.add(receipt.encryption_key_id);
          if (receipt.encryption_key_id !== activeKeyId) counts.retainedKey++;
        } catch (error) {
          if (!(error instanceof ReceiptVaultError)) return INCOMPLETE;
          if (error.code === 'UNKNOWN_KEY_ID') counts.unknownKey++;
          else if (['RECEIPT_CORRUPT', 'RECEIPT_AUTH_FAILED'].includes(error.code)) counts.corrupt++;
          else return INCOMPLETE;
        }
      }
    } finally {
      inventory.closeSync();
    }
    if (snapshot(root) !== before) return INCOMPLETE;
    counts.missing = pending.size;
    const ok = expectedRows > 0 && counts.verified === expectedRows && entries === expectedRows;
    return Object.freeze({ complete: true, ok, ...counts, verifiedKeyCount: verifiedKeys.size });
  } catch {
    // Never expose filesystem details, row values or upstream diagnostics.
    return INCOMPLETE;
  }
}

module.exports = { reconcileReceiptRestore };
