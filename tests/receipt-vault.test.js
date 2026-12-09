'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createReceiptVault } = require('../src/receipt-vault');

const FP = 'b'.repeat(64);
const FP2 = 'c'.repeat(64);
const PDF = Buffer.from('%PDF-1.4 synthetic receipt example.test');

function setup(extra = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'));
  const keys = { k1: crypto.randomBytes(32), ...extra };
  return { directory, keys, vault: createReceiptVault({ directory, keys, activeKeyId: 'k1' }) };
}

test('round trip, ciphertext hides content, names hide business', () => {
  const { directory, vault } = setup();
  const put = vault.put({ businessId: 'biz-a', fingerprint: FP, bytes: PDF });
  assert.equal(put.created, true);
  assert.deepEqual(vault.get({ businessId: 'biz-a', fingerprint: FP }), PDF);
  const files = fs.readdirSync(directory);
  assert.equal(files.length, 1);
  assert.ok(!files[0].includes('biz-a'));
  const raw = fs.readFileSync(path.join(directory, files[0]));
  assert.ok(!raw.includes(Buffer.from('synthetic receipt')));
  assert.equal(fs.statSync(path.join(directory, files[0])).mode & 0o077, 0);
});

test('another business cannot read, and a renamed object fails authentication', () => {
  const { directory, vault } = setup();
  vault.put({ businessId: 'biz-a', fingerprint: FP, bytes: PDF });
  assert.throws(() => vault.get({ businessId: 'biz-b', fingerprint: FP }), { code: 'RECEIPT_NOT_FOUND' });
  const [file] = fs.readdirSync(directory);
  const stolen = vault.put({ businessId: 'biz-b', fingerprint: FP2, bytes: Buffer.from('%PDF-1.4 other') });
  fs.copyFileSync(path.join(directory, file), path.join(directory, stolen.objectKey) + '.x');
  fs.renameSync(path.join(directory, stolen.objectKey) + '.x', path.join(directory, stolen.objectKey + 'z'));
  fs.rmSync(path.join(directory, stolen.objectKey));
  fs.renameSync(path.join(directory, stolen.objectKey + 'z'), path.join(directory, stolen.objectKey));
  assert.throws(() => vault.get({ businessId: 'biz-b', fingerprint: FP2 }), { code: 'RECEIPT_AUTH_FAILED' });
});

test('tampering is detected and existing objects are never overwritten', () => {
  const { directory, vault } = setup();
  vault.put({ businessId: 'biz-a', fingerprint: FP, bytes: PDF });
  assert.equal(vault.put({ businessId: 'biz-a', fingerprint: FP, bytes: Buffer.from('%PDF-evil') }).created, false);
  assert.deepEqual(vault.get({ businessId: 'biz-a', fingerprint: FP }), PDF);
  const file = path.join(directory, fs.readdirSync(directory)[0]);
  const blob = fs.readFileSync(file);
  blob[blob.length - 1] ^= 1;
  fs.writeFileSync(file, blob);
  assert.throws(() => vault.get({ businessId: 'biz-a', fingerprint: FP }), { code: 'RECEIPT_AUTH_FAILED' });
});

test('key rotation: old objects stay readable, unknown key id is refused', () => {
  const { directory, keys, vault } = setup();
  vault.put({ businessId: 'biz-a', fingerprint: FP, bytes: PDF });
  const k2 = crypto.randomBytes(32);
  const rotated = createReceiptVault({ directory, keys: { ...keys, k2 }, activeKeyId: 'k2' });
  assert.deepEqual(rotated.get({ businessId: 'biz-a', fingerprint: FP }), PDF);
  assert.equal(rotated.put({ businessId: 'biz-a', fingerprint: FP2, bytes: PDF }).keyId, 'k2');
  const missing = createReceiptVault({ directory, keys: { k2 }, activeKeyId: 'k2' });
  assert.throws(() => missing.get({ businessId: 'biz-a', fingerprint: FP }), { code: 'UNKNOWN_KEY_ID' });
  assert.deepEqual(missing.get({ businessId: 'biz-a', fingerprint: FP2 }), PDF);
});

test('invalid input is refused', () => {
  const { vault } = setup();
  assert.throws(() => vault.put({ businessId: ' ', fingerprint: FP, bytes: PDF }), { code: 'INVALID_BUSINESS_SCOPE' });
  assert.throws(() => vault.put({ businessId: 'a', fingerprint: 'zz', bytes: PDF }), { code: 'INVALID_RECEIPT_FINGERPRINT' });
  assert.throws(() => vault.put({ businessId: 'a', fingerprint: FP, bytes: Buffer.alloc(0) }), { code: 'INVALID_RECEIPT_SIZE' });
  assert.throws(() => createReceiptVault({ directory: 'rel', keys: { k1: Buffer.alloc(32) }, activeKeyId: 'k1' }), { code: 'INVALID_VAULT_DIRECTORY' });
  assert.throws(() => createReceiptVault({ directory: '/tmp/x', keys: { k1: Buffer.alloc(5) }, activeKeyId: 'k1' }), { code: 'INVALID_VAULT_KEYS' });
});

test('vault refuses a directory with group or world permissions',()=>{
  const {directory,vault}=setup();
  fs.chmodSync(directory,0o755);
  assert.throws(()=>vault.put({businessId:'biz-a',fingerprint:FP,bytes:PDF}),{code:'VAULT_DIRECTORY_INSECURE'});
});

test('vault refuses symlinked receipt objects',()=>{
  const {directory,vault}=setup();
  vault.put({businessId:'biz-a',fingerprint:FP,bytes:PDF});
  const [file]=fs.readdirSync(directory);
  const target=path.join(directory,file);
  const copy=path.join(directory,'copy');
  fs.copyFileSync(target,copy);
  fs.rmSync(target);
  fs.symlinkSync(copy,target);
  assert.throws(()=>vault.get({businessId:'biz-a',fingerprint:FP}),{code:'RECEIPT_CORRUPT'});
});
