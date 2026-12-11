'use strict';

// Static guard over every cookie the application can set (text heuristics; no database, no network).
// Cookies must be __Host- prefixed (so Secure, Path=/ and no Domain are browser-enforced), Secure,
// HttpOnly and SameSite Lax/Strict. A new cookie is a deliberate, reviewed change to this guard.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function sourceFiles() {
  const out = ['app.js'];
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((n) => n.endsWith('.js'))) out.push(`src/${f}`);
  return out;
}

// Problems for one file's text.
function auditCookies(file, text) {
  const problems = [];
  // 1. Every cookie-building literal (anything carrying Max-Age=) has the full attribute set.
  for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\n])*Max-Age=(?:(?!\1)[^\n])*)\1/g)) {
    const lit = m[2];
    if (!/;\s*Path=\//.test(lit)) problems.push(`${file}: cookie without Path=/ (${lit.slice(0, 50)})`);
    if (!/;\s*Secure\b/.test(lit)) problems.push(`${file}: cookie without Secure (${lit.slice(0, 50)})`);
    if (!/;\s*HttpOnly\b/.test(lit)) problems.push(`${file}: cookie without HttpOnly (${lit.slice(0, 50)})`);
    if (!/;\s*SameSite=(Lax|Strict)\b/.test(lit)) problems.push(`${file}: cookie without SameSite=Lax|Strict (${lit.slice(0, 50)})`);
    if (/;\s*Domain=/i.test(lit)) problems.push(`${file}: cookie with a Domain attribute (${lit.slice(0, 50)})`);
    if (/SameSite=None/i.test(lit)) problems.push(`${file}: SameSite=None`);
  }
  // 2. Cookie name constants must carry the __Host- prefix.
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(?:COOKIE_NAME|COOKIE|NAME)\s*=\s*(['"`])([^'"`]+)\1/g)) {
    if (!m[2].startsWith('__Host-')) problems.push(`${file}: cookie name ${m[2]} lacks the __Host- prefix`);
  }
  // 3. Set-Cookie values must come from a helper call, never an inline literal.
  for (const m of text.matchAll(/['"]Set-Cookie['"]\s*:\s*([^,}\n]+)/gi)) {
    const value = m[1].trim();
    if (/^['"`]/.test(value)) problems.push(`${file}: inline Set-Cookie literal`);
  }
  return problems;
}

test('every cookie set by the application is __Host-, Secure, HttpOnly and SameSite Lax/Strict', () => {
  const problems = [];
  let literals = 0;
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    literals += (text.match(/Max-Age=/g) || []).length;
    problems.push(...auditCookies(file, text));
  }
  assert.ok(literals >= 6, `expected at least 6 cookie literals, found ${literals}`);
  assert.deepEqual(problems, []);
});

test('three session/consent cookie names are __Host- and distinct', () => {
  const names = [];
  for (const file of ['src/staff-session-cookie.js', 'src/client-session-cookie.js', 'src/privacy-consent.js']) {
    const m = fs.readFileSync(path.join(ROOT, file), 'utf8').match(/\b(?:COOKIE_NAME|COOKIE|NAME)\s*=\s*['"]([^'"]+)['"]/);
    assert.ok(m, `${file}: cookie name constant not found`);
    names.push(m[1]);
  }
  for (const n of names) assert.ok(n.startsWith('__Host-'), n);
  assert.equal(new Set(names).size, names.length, 'cookie names must be distinct');
});

test('detector is not vacuous', () => {
  assert.ok(auditCookies('x', "return 'a=b; Path=/; Max-Age=5';").length >= 3);
  assert.ok(auditCookies('x', "return 'a=b; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=5';").length >= 1);
  assert.ok(auditCookies('x', "return 'a=b; Domain=x.test; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=5';").length >= 1);
  assert.ok(auditCookies('x', "const COOKIE_NAME = 'session';").length >= 1);
  assert.ok(auditCookies('x', "headers = { 'Set-Cookie': 'a=b' };").length >= 1);
  assert.deepEqual(auditCookies('x', "const NAME = '__Host-a'; return NAME+'=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'; h={'Set-Cookie':make(x)}"), []);
});
