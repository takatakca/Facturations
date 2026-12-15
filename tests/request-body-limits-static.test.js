'use strict';

// Static guard: every place that reads an HTTP request body streams it with a hard byte cap that
// answers 413 (text heuristics; no database, no network). Unbounded reads are a denial-of-service and
// memory risk. A new reader must carry a cap and join this scan automatically.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CEILING_BYTES = 16 * 1024 * 1024;
// Reads the stdout of a local OCR child process, not an HTTP request body (capped by MAX_TEXT_CHARS).
const NOT_REQUEST_BODY = ['receipt-ocr.js'];

function files() {
  const out = [{ name: 'app.js', text: fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8') }];
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((n) => n.endsWith('.js'))) {
    out.push({ name: f, text: fs.readFileSync(path.join(ROOT, 'src', f), 'utf8') });
  }
  return out;
}

const ALL_TEXT = files().map((f) => f.text).join('\n');

function numericConstant(name, depth = 0) {
  if (depth > 4) return null;
  const m = ALL_TEXT.match(new RegExp(`\\b${name}\\s*=\\s*([^;,\\n]+)`));
  if (!m) return null;
  let expr = m[1].replace(/(\d)_(?=\d)/g, '$1').replace(/\/\/.*$/, '').trim();
  let ok = true;
  expr = expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (id) => {
    const v = numericConstant(id, depth + 1);
    if (v === null) ok = false;
    return String(v);
  });
  if (!ok || !/^[0-9*+\s()-]+$/.test(expr)) return null;
  return Function(`"use strict"; return (${expr});`)();
}

// Problems for one file's text (request-body readers only).
function auditReader(name, text) {
  const problems = [];
  const re = /\.on\(\s*'data'\s*,/g;
  let m;
  while ((m = re.exec(text))) {
    const window = text.slice(m.index, m.index + 420);
    const counter = window.match(/([A-Za-z_]\w*)\s*\+=\s*\w+\.length/);
    const cap = counter && window.match(new RegExp(`\\b${counter[1]}\\s*>\\s*([A-Za-z_][A-Za-z0-9_]*|\\d[\\d_]*)`));
    if (!cap) { problems.push(`${name}: data handler without a size cap`); continue; }
    if (!/413|reject|fail\(/.test(window)) problems.push(`${name}: size cap does not refuse the request`);
    const ref = cap[1];
    let bytes;
    if (/^\d/.test(ref)) bytes = Number(ref.replace(/_/g, ''));
    else bytes = numericConstant(ref);
    if (bytes === null || bytes === undefined) problems.push(`${name}: cap ${ref} is not a resolvable numeric constant`);
    else if (!(bytes > 0 && bytes <= CEILING_BYTES)) problems.push(`${name}: cap ${ref}=${bytes} outside (0, 16 MiB]`);
  }
  return problems;
}

test('every HTTP request-body reader streams with a hard byte cap that refuses oversize requests', () => {
  const problems = [];
  let readers = 0;
  for (const f of files()) {
    if (NOT_REQUEST_BODY.includes(f.name)) continue;
    readers += (f.text.match(/\.on\(\s*'data'\s*,/g) || []).length;
    problems.push(...auditReader(f.name, f.text));
  }
  assert.ok(readers >= 15, `expected at least 15 body readers, found ${readers}`);
  assert.deepEqual(problems, []);
});

test('no request body is read through an unbounded helper', () => {
  const problems = [];
  for (const f of files()) {
    if (/\bfor await\s*\(\s*const\s+\w+\s+of\s+(?:req|request)\b/.test(f.text)) problems.push(`${f.name}: for await over the request stream`);
    if (/\bbuffer\(\s*(?:req|request)\s*\)|text\(\s*(?:req|request)\s*\)/.test(f.text)) problems.push(`${f.name}: whole-stream helper on the request`);
  }
  assert.deepEqual(problems, []);
});

test('detector is not vacuous', () => {
  assert.ok(auditReader('x', "req.on('data', chunk => { chunks.push(chunk); });").length >= 1);
  assert.ok(auditReader('x', "req.on('data', chunk => { size += chunk.length; if (size > 99999999999) return fail(413); });").length >= 1);
  assert.ok(auditReader('x', "req.on('data', chunk => { size += chunk.length; if (size > UNKNOWN_CAP) return fail(413); });").length >= 1);
  assert.deepEqual(auditReader('x', "req.on('data', chunk => { size += chunk.length; if (size > 2048) return fail(413); });"), []);
});
