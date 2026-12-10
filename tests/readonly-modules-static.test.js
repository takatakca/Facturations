'use strict';

// Static guard for the "read-only, nothing leaves the system" invariant of the report/overview slice.
// These modules compute or display figures only: they must not write to the database, send mail, call
// a payment provider or reach the network, and must not import a module that could. The transitive
// check follows relative requires. Heuristic (text scan), complements the behavioural tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const READ_ONLY = ['sales-reports', 'reports-store', 'report-csv', 'browser-reports', 'overview', 'browser-overview', 'bank-ofx-import'];
const FORBIDDEN_CODE = [
  [/\b(INSERT\s+INTO|UPDATE\s+[a-z_.]+\s+SET|DELETE\s+FROM|TRUNCATE|DROP\s+TABLE|ALTER\s+TABLE)\b/i, 'database write'],
  [/\bsendMail\b|\bnodemailer\b|\bsmtp/i, 'mail sending'],
  [/\bstripe\b/i, 'payment provider'],
  [/\bfetch\s*\(|\bhttps?\.request\b|\bnode:https?\b|\bnode:net\b|\bnode:tls\b|\bchild_process\b/, 'network or process access'],
];
const FORBIDDEN_IMPORTS = /^(?:\.\/)?(?:.*smtp.*|.*mail.*|.*stripe.*|.*payment-reminder.*|.*quote-delivery.*|.*invoice-delivery.*|.*ledger.*)$/i;

function read(name) { return fs.readFileSync(path.join(SRC, `${name}.js`), 'utf8'); }
function relativeRequires(source) {
  return [...source.matchAll(/require\(\s*['"]\.\/([a-z0-9-]+)['"]\s*\)/g)].map((m) => m[1]);
}
function violations(source) {
  return FORBIDDEN_CODE.filter(([re]) => re.test(source)).map(([, label]) => label);
}

test('the scanner detects each forbidden pattern (not vacuous)', () => {
  assert.deepEqual(violations("pool.query('INSERT INTO t VALUES (1)')"), ['database write']);
  assert.deepEqual(violations("transport.sendMail(x)"), ['mail sending']);
  assert.deepEqual(violations("const s = require('stripe')"), ['payment provider']);
  assert.deepEqual(violations("await fetch(url)"), ['network or process access']);
  assert.deepEqual(violations("const total = a + b; // SELECT only"), []);
});

test('read-only report modules contain no database write, mail, payment or network code', () => {
  for (const name of READ_ONLY) assert.deepEqual(violations(read(name)), [], `${name}.js`);
});

test('read-only report modules import nothing that sends, pays or posts (transitively)', () => {
  const seen = new Set();
  const queue = [...READ_ONLY];
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    for (const dep of relativeRequires(read(name))) {
      assert.ok(!FORBIDDEN_IMPORTS.test(dep), `${name}.js imports ${dep}`);
      if (fs.existsSync(path.join(SRC, `${dep}.js`))) queue.push(dep);
    }
  }
  for (const name of seen) assert.deepEqual(violations(read(name)).filter((v) => v !== 'database write'), [], `${name}.js (transitive)`);
});
