'use strict';

// Static guard for "redacted logs": the application writes to the console in exactly two reviewed places
// (the startup line with the port, and the operational-telemetry default logger, which logs only a
// structured line of method, route group, status and request id). Any new console / stdout / stderr
// write in app.js or src/ fails this test and must be reviewed (and added with a reason) before merge.
// Heuristic text scan: it cannot see logging done through a third-party library or an injected logger.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const WRITE = /\bconsole\s*\.\s*(?:log|info|warn|error|debug|trace|dir)\s*\(|\bprocess\s*\.\s*(?:stdout|stderr)\s*\.\s*write\s*\(/g;
// file -> exact number of reviewed console writes, with the reason.
const ALLOWED = Object.freeze({
  'app.js': { count: 1, reason: 'startup line: fixed text and the listening port only' },
  'src/operational-telemetry.js': { count: 1, reason: 'default logger for the structured, redacted request line' },
});
const SECRETISH = /(?:password|passwd|secret|token|cookie|authorization|api[_-]?key|encryption|private|totp|dsn|DATABASE_URL|process\.env)/i;

function sources() {
  return ['app.js', ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`)];
}
function writes(source) {
  const lines = source.split('\n');
  const out = [];
  lines.forEach((line, i) => { if ((line.match(WRITE) || []).length) out.push({ line: i + 1, text: line.trim() }); });
  return out;
}

test('the detector finds console and stream writes (not vacuous)', () => {
  assert.equal(writes("console.log('x');\nprocess.stderr.write('y');\nconst a = 1;").length, 2);
  assert.equal(writes("const consoleLike = 1; // no call").length, 0);
});

test('console output happens only in the reviewed places, with the reviewed count', () => {
  const found = {};
  for (const file of sources()) {
    const hits = writes(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    if (hits.length) found[file] = hits;
  }
  const unexpected = Object.keys(found).filter((f) => !Object.hasOwn(ALLOWED, f));
  assert.deepEqual(unexpected, [], `new console/stdout writes in: ${unexpected.join(', ')}`);
  for (const [file, { count }] of Object.entries(ALLOWED)) assert.equal((found[file] || []).length, count, `${file}: expected ${count} reviewed write(s)`);
});

test('reviewed console writes never mention a secret-bearing name', () => {
  for (const file of Object.keys(ALLOWED)) {
    for (const hit of writes(fs.readFileSync(path.join(ROOT, file), 'utf8'))) {
      assert.doesNotMatch(hit.text, SECRETISH, `${file}:${hit.line} ${hit.text}`);
    }
  }
});
