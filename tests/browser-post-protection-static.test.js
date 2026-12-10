'use strict';

// Static guard: every browser-facing module that accepts a POST must carry a CSRF defence — a CSRF token
// check or a same-origin check on the Origin header (with Sec-Fetch-Site). Heuristic text scan; the
// behavioural tests of each route remain the proof. A module that legitimately needs neither must be
// listed with a written reason.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(SRC).filter((f) => /^browser-.*\.js$/.test(f));
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

const EXEMPT = Object.freeze({});
const ACCEPTS_POST = /['"]POST['"]/;
const HAS_DEFENCE = (s) => /csrf/i.test(s) || /headers\.origin\s*(?:===|!==)/.test(s) || /headers\[\s*['"]origin['"]\s*\]\s*(?:===|!==)/.test(s);

test('detectors work on synthetic samples (not vacuous)', () => {
  assert.ok(ACCEPTS_POST.test("if (req.method !== 'POST') return;"));
  assert.ok(HAS_DEFENCE("const ok = request.headers.origin === origin;"));
  assert.ok(HAS_DEFENCE("verifyCsrf(token)"));
  assert.ok(!HAS_DEFENCE("if (req.method === 'POST') save(req);"));
});

test('every browser module that accepts POST has a CSRF token or same-origin check', () => {
  const posting = files.filter((f) => ACCEPTS_POST.test(read(f)));
  assert.ok(posting.length >= 10, `found ${posting.length}`);
  const bad = posting.filter((f) => !HAS_DEFENCE(read(f)) && !Object.hasOwn(EXEMPT, f));
  assert.deepEqual(bad, [], `POST without CSRF/origin defence: ${bad.join(', ')}`);
});
