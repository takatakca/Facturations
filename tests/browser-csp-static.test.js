'use strict';

// Static guard for the browser security headers: every Content-Security-Policy declared in the browser
// modules must be deny-by-default and must never allow script injection, framing or remote sources; every
// browser module that serves HTML must send a CSP and no-store caching (its own, or the shared set).
// Heuristic text scan; the rendered-page smoke tests in CI remain the behavioural proof.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(SRC).filter((f) => /^browser-.*\.js$/.test(f));
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const CSP_VALUE = /Content-Security-Policy['"]?\s*:\s*(["'])((?:(?!\1)[^\\]|\\.)*)\1/g;

function policies(source) {
  return [...source.matchAll(CSP_VALUE)].map((m) => m[2]);
}
function problems(policy) {
  const out = [];
  const directives = Object.fromEntries(policy.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const [k, ...v] = d.split(/\s+/); return [k, v]; }));
  if (JSON.stringify(directives['default-src']) !== '["\'none\'"]') out.push("default-src must be 'none'");
  if (JSON.stringify(directives['base-uri']) !== '["\'none\'"]') out.push("base-uri must be 'none'");
  if (JSON.stringify(directives['frame-ancestors']) !== '["\'none\'"]') out.push("frame-ancestors must be 'none'");
  if (/'unsafe-eval'|'wasm-unsafe-eval'/.test(policy)) out.push('unsafe-eval');
  for (const [name, values] of Object.entries(directives)) {
    if (values.some((v) => v === '*' || /^(?:https?:|wss?:|data:|blob:)/i.test(v))) out.push(`${name} allows a remote or data source`);
    if (values.includes("'unsafe-inline'") && name !== 'style-src') out.push(`${name} allows unsafe-inline`);
    if (name === 'script-src' && values.some((v) => v !== "'self'")) out.push('script-src must be only self');
    if (name === 'form-action' && values.some((v) => !["'self'", "'none'"].includes(v))) out.push('form-action must be self or none');
  }
  return out;
}

test('the checker flags unsafe policies and accepts the house policy (not vacuous)', () => {
  const house = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
  assert.deepEqual(problems(house), []);
  assert.ok(problems("default-src 'self'; base-uri 'none'; frame-ancestors 'none'").length);
  assert.ok(problems("default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'").length);
  assert.ok(problems("default-src 'none'; img-src https://cdn.example.test; base-uri 'none'; frame-ancestors 'none'").length);
  assert.ok(problems("default-src 'none'; script-src 'self' 'unsafe-eval'; base-uri 'none'; frame-ancestors 'none'").length);
  assert.ok(problems("default-src 'none'; base-uri 'none'").length);
  assert.deepEqual(policies("const H = { 'Content-Security-Policy': \"default-src 'none'\" };"), ["default-src 'none'"]);
});

test('every declared Content-Security-Policy is deny-by-default and script-safe', () => {
  let count = 0;
  for (const file of files) {
    for (const policy of policies(read(file))) {
      count += 1;
      assert.deepEqual(problems(policy), [], `${file}: ${policy}`);
    }
  }
  assert.ok(count >= 20, `only ${count} policies found`);
});

test('every browser module that serves HTML sends a CSP and no-store (own or shared headers)', () => {
  const offenders = [];
  for (const file of files) {
    const source = read(file);
    if (!/text\/html/.test(source)) continue;
    const own = policies(source).length > 0 && /no-store/.test(source);
    const shared = /shared\.HEADERS|\{\s*HEADERS\b[^}]*\}\s*=\s*(?:require|shared)|HEADERS\s*=\s*shared|const\s*\{[^}]*\bHEADERS\b[^}]*\}\s*=\s*shared/.test(source) || /\bshared\b/.test(source) && /HEADERS/.test(source);
    if (!own && !shared) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `HTML without CSP/no-store: ${offenders.join(', ')}`);
});
