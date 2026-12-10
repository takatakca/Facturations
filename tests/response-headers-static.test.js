'use strict';

// Static guard over every HTTP response the application writes (text heuristics; no database, no
// network): each writeHead() call uses a reviewed header set that forbids content sniffing, framing and
// caching of private data. A new response path must reuse such a set or declare its own.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function files() {
  const out = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((n) => n.endsWith('.js'))) {
    out.push({ name: f, text: fs.readFileSync(path.join(ROOT, 'src', f), 'utf8') });
  }
  return out;
}

// Text of the balanced {...} object literal starting at the first "{" at or after `from`.
function balancedObject(text, from) {
  const start = text.indexOf('{', from);
  if (start === -1) return '';
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') { depth -= 1; if (depth === 0) return text.slice(start, i + 1); }
  }
  return text.slice(start);
}

function weakHeaderSet(label, block) {
  const problems = [];
  if (!/X-Content-Type-Options['"]?\s*:\s*['"]nosniff['"]/i.test(block)) problems.push(`${label}: missing X-Content-Type-Options: nosniff`);
  if (!/Cache-Control['"]?\s*:\s*['"][^'"]*no-store/i.test(block)) problems.push(`${label}: missing Cache-Control no-store`);
  return problems;
}

function hasHtmlFramingDefence(block) {
  return /X-Frame-Options['"]?\s*:\s*['"]DENY['"]/i.test(block) || /frame-ancestors\s+'none'/.test(block);
}

// Problems for one file's text.
function auditResponses(name, text) {
  const problems = [];
  const constants = [];
  for (const m of text.matchAll(/\bconst\s+(HEADERS|headers)\s*=/g)) {
    const block = balancedObject(text, m.index);
    constants.push({ id: m[1], block });
    problems.push(...weakHeaderSet(`${name} ${m[1]}`, block));
    if (/text\/html|Content-Security-Policy/i.test(text) && !hasHtmlFramingDefence(block)) problems.push(`${name} ${m[1]}: no X-Frame-Options DENY or frame-ancestors 'none'`);
  }
  const usesShared = /\bshared\b/.test(text);
  for (const m of text.matchAll(/\bwriteHead\(/g)) {
    const call = text.slice(m.index, m.index + 900);
    const argsEnd = call.indexOf(');');
    const args = argsEnd === -1 ? call : call.slice(0, argsEnd);
    const usesConstant = /\.\.\.\s*(HEADERS|headers)\b|,\s*(HEADERS|headers)\s*$/.test(args) || /,\s*(HEADERS|headers)\s*\)?\s*$/.test(args);
    if (usesConstant) {
      if (!constants.length && !usesShared) problems.push(`${name}: writeHead uses a header constant that is not defined or shared`);
      continue;
    }
    // Inline header object: must itself forbid sniffing and caching.
    if (!/X-Content-Type-Options/i.test(args)) problems.push(`${name}: writeHead without nosniff (${args.slice(0, 60).replace(/\s+/g, ' ')})`);
    if (!/Cache-Control/i.test(args)) problems.push(`${name}: writeHead without Cache-Control (${args.slice(0, 60).replace(/\s+/g, ' ')})`);
  }
  return problems;
}

test('every response path uses a header set with nosniff, no-store and framing defence', () => {
  const problems = [];
  let calls = 0;
  for (const f of files()) {
    calls += (f.text.match(/\bwriteHead\(/g) || []).length;
    problems.push(...auditResponses(f.name, f.text));
  }
  assert.ok(calls >= 30, `expected at least 30 writeHead calls, found ${calls}`);
  assert.deepEqual(problems, []);
});

test('modules without their own header set reuse the reviewed shared one', () => {
  const shared = fs.readFileSync(path.join(ROOT, 'src', 'browser-recurring-invoices.js'), 'utf8');
  assert.deepEqual(weakHeaderSet('recurring shared HEADERS', balancedObject(shared, shared.search(/\bconst HEADERS\s*=/))), []);
  for (const name of ['browser-overview.js', 'browser-quotes.js', 'browser-reports.js']) {
    const text = fs.readFileSync(path.join(ROOT, 'src', name), 'utf8');
    assert.match(text, /=\s*shared;/, `${name} must take HEADERS from the shared set`);
    assert.ok(!/\bconst HEADERS\s*=/.test(text), `${name} must not define a weaker local set`);
  }
});

test('detector is not vacuous', () => {
  assert.ok(auditResponses('x', "res.writeHead(200, { 'Content-Type': 'text/html' });").length >= 2);
  assert.ok(auditResponses('x', "const HEADERS = { 'Cache-Control': 'public' };\nres.writeHead(200, HEADERS);").length >= 2);
  const good = "const HEADERS = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' };\nres.writeHead(200, { ...HEADERS, 'Content-Type': 'text/html' });";
  assert.deepEqual(auditResponses('x', good), []);
  assert.deepEqual(auditResponses('x', "res.writeHead(200, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });"), []);
});
