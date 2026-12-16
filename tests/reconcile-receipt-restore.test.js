'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createReceiptVault } = require('../src/receipt-vault');
const { preflightReceiptEvidence } = require('../src/receipt-evidence-preflight');
const { reconcileReceiptRestore } = require('../scripts/reconcile-receipt-restore');

const incomplete = { complete: false, ok: false };
const clean = { complete: true, ok: true, verified: 2, retainedKey: 1, missing: 0, orphan: 0,
  corrupt: 0, unknownKey: 0, temporary: 0, unexpected: 0, verifiedKeyCount: 2 };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recovered-vault-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'isolated');
  fs.mkdirSync(directory, { mode: 0o700 });
  const keys = { oldKey: randomBytes(32), newKey: randomBytes(32) };
  const businessId = 'synthetic-test-business';
  function save(activeKeyId) {
    const bytes = Buffer.from('%PDF-1.4 synthetic receipt ' + randomBytes(8).toString('hex'));
    const evidence = preflightReceiptEvidence({ businessId, bytes, filename: 'receipt.pdf', mimeType: 'application/pdf' });
    const vault = createReceiptVault({ directory, keys, activeKeyId });
    const { objectKey } = vault.put({ businessId, bytes, fingerprint: evidence.fingerprint });
    return Object.freeze({ business_id: businessId, fingerprint: evidence.fingerprint, size_bytes: bytes.length,
      mime_type: evidence.mimeType, object_key: objectKey, encryption_key_id: activeKeyId });
  }
  const rows = [save('oldKey'), save('newKey')];
  const file = row => path.join(directory, row.object_key);
  const scan = options => reconcileReceiptRestore({
    businessId, directory, keys, rows, activeKeyId: 'newKey', expectedRows: 2,
    maxEntries: 20, maxBytes: 4096, ...options,
  });
  return { directory, file, keys, rows, save, scan };
}

test('a complete offline inventory verifies both keys, discloses only counts and never writes', async t => {
  const { rows, scan } = fixture(t);
  async function* shuffled() { yield rows[1]; yield rows[0]; }
  const hooks = ['writeFileSync', 'unlinkSync', 'renameSync', 'rmSync', 'linkSync', 'mkdirSync']
    .map(name => t.mock.method(fs, name, () => assert.fail('inventory must be read-only')));
  const report = await scan({ rows: shuffled() });
  for (const hook of hooks) {
    hook.mock.restore();
    assert.equal(hook.mock.callCount(), 0);
  }
  assert.deepEqual(report, clean);
  assert.ok(Object.isFrozen(report));
  assert.deepEqual(await scan(), clean);
});

test('missing, corrupted, unreferenced and temporary objects stay separate and intact', async t => {
  const { directory, file, rows, save, scan } = fixture(t);
  fs.unlinkSync(file(rows[0]));
  const damaged = fs.readFileSync(file(rows[1]));
  damaged[damaged.length - 1] ^= 1;
  fs.writeFileSync(file(rows[1]), damaged);
  const orphan = save('newKey');
  const tmp = file(orphan) + '.abcdef123456.tmp';
  fs.writeFileSync(tmp, 'synthetic unfinished write');
  fs.mkdirSync(path.join(directory, 'unexpected'));
  const expected = { ...clean, ok: false, verified: 0, verifiedKeyCount: 0, retainedKey: 0,
    missing: 1, corrupt: 1, orphan: 1, temporary: 1, unexpected: 1 };
  assert.deepEqual(await scan(), expected);
  assert.deepEqual(fs.readFileSync(file(rows[1])), damaged);
  assert.equal(fs.readFileSync(tmp, 'utf8'), 'synthetic unfinished write');
  assert.ok(fs.existsSync(file(orphan)));
  assert.deepEqual(await scan({ maxEntries: 2 }), incomplete);
});

test('old key unavailable and authentication failure are distinct, no guessing from key labels', async t => {
  const { keys, scan } = fixture(t);
  const common = { ...clean, ok: false, verified: 1, verifiedKeyCount: 1, retainedKey: 0 };
  assert.deepEqual(await scan({ keys: { newKey: keys.newKey } }), { ...common, unknownKey: 1 });
  assert.deepEqual(await scan({ keys: { ...keys, oldKey: randomBytes(32) } }), { ...common, corrupt: 1 });
});

test('bad metadata, swapped pointers and a symlink cannot certify restored objects', async t => {
  const { file, rows, scan } = fixture(t);
  const one = { ...clean, ok: false, verified: 1, verifiedKeyCount: 1, retainedKey: 0, corrupt: 1 };
  for (const change of [{ encryption_key_id: 'newKey' }, { mime_type: 'image/jpeg' }, { size_bytes: 9 }]) {
    assert.deepEqual(await scan({ rows: [{ ...rows[0], ...change }, rows[1]] }), one);
  }
  const swapped = rows.map((row, i) => ({ ...row, object_key: rows[1 - i].object_key }));
  assert.deepEqual(await scan({ rows: swapped }), { ...one, verified: 0, verifiedKeyCount: 0, corrupt: 2 });
  fs.unlinkSync(file(rows[0]));
  fs.symlinkSync(file(rows[1]), file(rows[0]));
  assert.deepEqual(await scan(), one);
});

test('truncation, mixed scopes, duplicate references, invalid input and reader errors cannot look complete', async t => {
  const { rows, directory, scan } = fixture(t);
  async function* partial() { yield rows[0]; throw new Error('private ' + directory); }
  const bad = [{ rows: partial() }, { rows: [rows[1]] }, { rows: [...rows, rows[0]] },
    { rows: [rows[0], { ...rows[1], business_id: 'other' }] }, { rows: [rows[1], rows[1]] },
    { rows: [rows[0], { ...rows[1], fingerprint: rows[0].fingerprint }] },
    { maxEntries: 1 }, { maxEntries: 100001 }, { maxBytes: 1 }, { maxBytes: Infinity },
    { expectedRows: undefined }, { directory: directory + '-missing' }];
  for (const options of bad) assert.deepEqual(await scan(options), incomplete);
  assert.deepEqual(await reconcileReceiptRestore(), incomplete);
});

test('no positive recovery evidence from an empty vault or an unstable snapshot', async t => {
  const { directory, file, scan, rows } = fixture(t);
  function* changed() {
    yield rows[0];
    fs.renameSync(directory, directory + '-old');
    fs.mkdirSync(directory, { mode: 0o700 });
    yield rows[1];
  }
  assert.deepEqual(await scan({ rows: changed() }), incomplete);
  assert.equal(fs.existsSync(file(rows[0])), false);
  assert.deepEqual(await scan({ rows: [], expectedRows: 0 }),
    { ...clean, verified: 0, verifiedKeyCount: 0, retainedKey: 0, ok: false });
});
