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

function privateVault(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-volume-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'vault');
  const keys = { k1: crypto.randomBytes(32), k2: crypto.randomBytes(32) };
  const open = (activeKeyId = 'k1') => createReceiptVault({ directory, keys, activeKeyId });
  return { directory, open, item: { businessId: 'biz-a', fingerprint: FP, bytes: PDF } };
}

test('startup requires an existing private, usable directory and refuses a symlink', t => {
  const { directory, open } = privateVault(t);
  assert.throws(() => open(), { code: 'VAULT_DIRECTORY_UNAVAILABLE' });
  assert.equal(fs.existsSync(directory), false);
  fs.mkdirSync(directory, { mode: 0o700 });
  for (const mode of [0o755, 0o500, 0o600]) {
    fs.chmodSync(directory, mode);
    assert.throws(() => open(), { code: 'VAULT_DIRECTORY_INSECURE' });
  }
  fs.chmodSync(directory, 0o700);
  fs.renameSync(directory, directory + '-original');
  fs.symlinkSync(directory + '-original', directory);
  assert.throws(() => open(), { code: 'VAULT_DIRECTORY_INSECURE' });
});

test('a missing or substituted volume never silently takes over, even with valid ciphertext', t => {
  const { directory, open, item } = privateVault(t);
  fs.mkdirSync(directory, { mode: 0o700 });
  const vault = open();
  const { objectKey } = vault.put(item);
  const original = directory + '-original';
  fs.renameSync(directory, original);
  for (const missing of [true, false]) {
    if (!missing) {
      fs.mkdirSync(directory, { mode: 0o700 });
      fs.copyFileSync(path.join(original, objectKey), path.join(directory, objectKey));
    }
    assert.throws(() => vault.put({ ...item, fingerprint: FP2 }), { code: 'VAULT_DIRECTORY_UNAVAILABLE' });
    assert.throws(() => vault.get(item), { code: 'VAULT_DIRECTORY_UNAVAILABLE' });
    if (missing) assert.equal(fs.existsSync(directory), false);
    else assert.deepEqual(fs.readdirSync(directory), [objectKey]);
  }
});

test('a mid-operation volume change prevents both publication acknowledgement and download', {
  skip: process.platform !== 'linux',
}, t => {
  const { directory, open, item } = privateVault(t);
  fs.mkdirSync(directory, { mode: 0o700 });
  const vault = open();
  const move = () => {
    fs.renameSync(directory, directory + '-original');
    fs.mkdirSync(directory, { mode: 0o700 });
  };
  const sync = fs.fsyncSync;
  const hook = t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd);
    if (fs.fstatSync(fd).isFile()) move();
  });
  assert.throws(() => vault.put(item), { code: 'VAULT_DIRECTORY_UNAVAILABLE' });
  hook.mock.restore();
  assert.deepEqual(fs.readdirSync(directory), []);
  fs.rmdirSync(directory);
  fs.renameSync(directory + '-original', directory);
  assert.deepEqual(vault.get(item), PDF);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', fd => {
    const bytes = read(fd);
    move();
    return bytes;
  });
  assert.throws(() => vault.get(item), { code: 'VAULT_DIRECTORY_UNAVAILABLE' });
});

test('a failed directory sync leaves a recoverable object, and retries sync the original key and directory', t => {
  const { directory, open, item } = privateVault(t);
  fs.mkdirSync(directory, { mode: 0o700 });
  const vault = open();
  const seen = [];
  let fail = true;
  const sync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', fd => {
    const stat = fs.fstatSync(fd);
    seen.push(stat.isDirectory() ? 'directory' : stat.ino);
    if (fail && stat.isDirectory()) throw new Error('simulated sync failure');
    sync(fd);
  });
  assert.throws(() => vault.put(item), { code: 'VAULT_WRITE_FAILED' });
  const [file] = fs.readdirSync(directory);
  const inode = fs.statSync(path.join(directory, file)).ino;
  assert.deepEqual(seen, [inode, 'directory']);
  const rotated = open('k2');
  assert.throws(() => rotated.put(item), { code: 'VAULT_WRITE_FAILED' });
  fail = false;
  seen.length = 0;
  assert.deepEqual(rotated.put(item), { created: false, keyId: 'k1', objectKey: file });
  assert.deepEqual(seen.slice(-2), [inode, 'directory']);
  assert.deepEqual(rotated.get(item), PDF);
  assert.deepEqual(fs.readdirSync(directory), [file]);
});

test('file sync failure prevents publication and does not remove another writer’s temporary object', t => {
  const { directory, open, item } = privateVault(t);
  fs.mkdirSync(directory, { mode: 0o700 });
  const vault = open();
  const other = 'other.tmp';
  fs.writeFileSync(path.join(directory, other), 'in progress');
  t.mock.method(fs, 'fsyncSync', () => { throw new Error('simulated file sync failure'); });
  assert.throws(() => vault.put(item), { code: 'VAULT_WRITE_FAILED' });
  assert.deepEqual(fs.readdirSync(directory), [other]);
});

test('a colliding temporary filename is never removed or mistaken for a duplicate receipt', t => {
  const { directory, open, item } = privateVault(t);
  fs.mkdirSync(directory, { mode: 0o700 });
  const vault = open();
  const { objectKey } = vault.put(item);
  const collision = path.join(directory, objectKey + '.000000000000.tmp');
  fs.writeFileSync(collision, 'active writer');
  const randomBytes = crypto.randomBytes;
  t.mock.method(crypto, 'randomBytes', size => size === 6 ? Buffer.alloc(size) : randomBytes(size));
  assert.throws(() => vault.put(item), { code: 'VAULT_WRITE_FAILED' });
  assert.equal(fs.readFileSync(collision, 'utf8'), 'active writer');
});

test('invalid key identifiers, truncated or oversized restored objects fail closed', t => {
  const { directory, open, item } = privateVault(t);
  fs.mkdirSync(directory, { mode: 0o700 });
  const vault = open();
  const target = path.join(directory, vault.put(item).objectKey);
  const original = fs.readFileSync(target);
  const invalid = Buffer.from(original);
  invalid[5] |= 0x80;
  for (const bytes of [invalid, original.subarray(0, original.length - PDF.length)]) {
    fs.writeFileSync(target, bytes);
    assert.throws(() => vault.get(item), { code: 'RECEIPT_CORRUPT' });
  }
  fs.truncateSync(target, 16 * 1024 * 1024);
  const read = t.mock.method(fs, 'readFileSync');
  assert.throws(() => vault.get(item), { code: 'RECEIPT_CORRUPT' });
  assert.equal(read.mock.callCount(), 0);
});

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
  assert.throws(() => vault.put({ businessId: 'biz-a', fingerprint: FP, bytes: Buffer.from('%PDF-evil') }),
    { code: 'VAULT_WRITE_FAILED' });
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

test('restored PDF, JPEG and PNG records remain readable with the retained key after rotation', t => {
  const { preflightReceiptEvidence } = require('../src/receipt-evidence-preflight');
  const { directory, keys, vault } = setup();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const recovered = createReceiptVault({ directory, keys: { ...keys, k2: crypto.randomBytes(32) }, activeKeyId: 'k2' });
  const businessId = 'receipt-recovery';
  for (const [mimeType, filename, bytes] of [
    ['application/pdf', 'receipt.pdf', PDF],
    ['image/jpeg', 'receipt.jpeg', Buffer.from('ffd8ff0102030405', 'hex')],
    ['image/png', 'receipt.png', Buffer.from('89504e470d0a1a0a', 'hex')],
  ]) {
    const { fingerprint } = preflightReceiptEvidence({ businessId, mimeType, filename, bytes });
    const { objectKey, keyId } = vault.put({ businessId, fingerprint, bytes });
    const receipt = { fingerprint, mime_type: mimeType, size_bytes: bytes.length,
      object_key: objectKey, encryption_key_id: keyId };
    assert.deepEqual(recovered.getForReceipt({ businessId, receipt }), bytes);
    assert.throws(() => recovered.getForReceipt({ businessId, receipt: { ...receipt, encryption_key_id: 'k2' } }),
      { code: 'RECEIPT_CORRUPT' });
    assert.throws(() => recovered.getForReceipt({ businessId: 'other', receipt }), { code: 'RECEIPT_NOT_FOUND' });
  }
});
