'use strict';

// Static guard for the invariant "no shared X-Admin-Key in the browser/portal": every browser-facing module
// that reads the staff session cookie must also refuse requests carrying an Authorization or X-Admin-Key
// header, and no browser module may use the admin key as a credential (read it and compare/accept it).
// Heuristic text scan; behavioural tests in each module's own test file remain the proof.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(SRC).filter((f) => /^browser-.*\.js$/.test(f));
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

const REJECTS = /headers\.authorization\s*(?:!==|===)\s*undefined[\s\S]{0,120}headers\[\s*['"]x-admin-key['"]\s*\]\s*(?:!==|===)\s*undefined/;
// Using the key as a credential: comparing it, passing it to a verifier, or reading config for it.
const USES_AS_CREDENTIAL = /ADMIN_API_KEY|adminKey|timingSafeEqual\([^)]*x-admin-key|headers\[\s*['"]x-admin-key['"]\s*\]\s*(?:===|!==)(?!\s*undefined)/i;

test('the detectors work on synthetic samples (not vacuous)', () => {
  assert.ok(REJECTS.test("if (req.headers.authorization !== undefined || req.headers['x-admin-key'] !== undefined) return deny(res, 401);"));
  assert.ok(!REJECTS.test("const cookie = readStaffSessionCookie(req);"));
  assert.ok(USES_AS_CREDENTIAL.test("if (req.headers['x-admin-key'] === process.env.K) ok();"));
  assert.ok(!USES_AS_CREDENTIAL.test("if (req.headers['x-admin-key'] !== undefined) return deny(res, 401);"));
});

test('there are browser modules to check', () => {
  assert.ok(files.length >= 20, `found ${files.length}`);
  assert.ok(files.some((f) => /readStaffSessionCookie/.test(read(f))));
});

test('every browser module that reads the staff session cookie refuses Authorization / X-Admin-Key', () => {
  const missing = files.filter((f) => /readStaffSessionCookie\s*\(/.test(read(f)) && !REJECTS.test(read(f)));
  assert.deepEqual(missing, [], `no header refusal in: ${missing.join(', ')}`);
});

test('no browser module uses the admin key as a credential', () => {
  const offenders = files.filter((f) => USES_AS_CREDENTIAL.test(read(f)));
  assert.deepEqual(offenders, []);
});
