'use strict';

// Production-preparation guard: every FACTURATIONS_* environment variable that the application or its
// operator scripts reference must be documented (in .env.example or the docs), and every variable listed in
// .env.example must still be referenced by the code. This keeps the operator checklist from drifting away
// from the code. Names only; values are never read. Text scan, so dynamically built names are not covered.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const NAME = /\bFACTURATIONS_[A-Z0-9_]+\b/g;

function files(dir, ext) {
  return fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith(ext)).map((f) => path.join(ROOT, dir, f));
}
function names(paths) {
  const found = new Set();
  for (const file of paths) for (const m of fs.readFileSync(file, 'utf8').matchAll(NAME)) found.add(m[0]);
  return found;
}

const codeFiles = [path.join(ROOT, 'app.js'), ...files('src', '.js'), ...files('scripts', '.js')];
const used = names(codeFiles);
const example = names([path.join(ROOT, '.env.example')]);
const documented = names([path.join(ROOT, '.env.example'), path.join(ROOT, 'README.md'), ...files('docs', '.md')]);
// Error codes that merely end in _REQUIRED / _INVALID are messages, not variables.
const isMessage = (n) => /_(REQUIRED|INVALID|MISSING)$/.test(n) && used.has(n.replace(/_(REQUIRED|INVALID|MISSING)$/, ''));

test('the scan sees the application variables (not vacuous)', () => {
  assert.ok(used.size >= 20, `found ${used.size}`);
  for (const n of ['FACTURATIONS_DATABASE_URL', 'FACTURATIONS_BUSINESS_ID', 'FACTURATIONS_PUBLIC_ORIGIN']) assert.ok(used.has(n), n);
  assert.ok(example.size >= 15, `found ${example.size}`);
});

test('every FACTURATIONS_* variable used by the code or operator scripts is documented', () => {
  const missing = [...used].filter((n) => !documented.has(n) && !isMessage(n));
  assert.deepEqual(missing, [], `undocumented: ${missing.join(', ')}`);
});

test('every variable listed in .env.example is still referenced by the code', () => {
  const stale = [...example].filter((n) => !used.has(n));
  assert.deepEqual(stale, [], `stale in .env.example: ${stale.join(', ')}`);
});

test('.env.example carries no value that looks like a secret', () => {
  const text = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  for (const line of text.split('\n')) {
    const m = /^([A-Z][A-Z0-9_]+)=(.+)$/.exec(line);
    if (m) assert.match(m[2].trim(), /^(?:|<[^>]*>|[a-z0-9_./:-]{0,30}|production|1|0|true|false|\d+)$/i, `${m[1]} has a non-placeholder value`);
  }
});
