'use strict';

// Static guard for the money and tax invariants: amounts are integer minor units (no binary floating-point
// parsing of money), and the only tax rates written in the code are the two legal Québec rates
// (TPS 5 % = 5000 and TVQ 9.975 % = 9975 milli-percent). Any other rate literal, a new tax code, or a
// floating-point parse needs review. Heuristic text scan; the arithmetic itself is proven by the unit tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sources = ['app.js', ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`)];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// toFixed(2) is accepted only to DISPLAY a value already held as integer cents (reviewed files).
const TO_FIXED_REVIEWED = Object.freeze({
  'src/browser-recurring-invoices.js': 'display of cents',
  'src/browser-quotes.js': 'display of totalCents in the quote list',
  'src/official-invoice-pdf.js': 'display of cents, tax rate label and PDF coordinates',
});
const RATE_LITERAL = /rateMilliPercent\s*:\s*(\d+)/g;
const TAX_CODE_PAIR = /code\s*:\s*['"](TPS|TVQ|GST|QST|HST|TVH|PST)['"]\s*,\s*label\s*:\s*['"][^'"]*['"]\s*,\s*rateMilliPercent\s*:\s*(\d+)/g;

test('the detectors work on synthetic samples (not vacuous)', () => {
  assert.equal([...("{ rateMilliPercent: 7000 }").matchAll(RATE_LITERAL)][0][1], '7000');
  const pair = [...("{ code: 'TPS', label: 'TPS', rateMilliPercent: 5000 }").matchAll(TAX_CODE_PAIR)][0];
  assert.deepEqual([pair[1], pair[2]], ['TPS', '5000']);
  assert.match("x = parseFloat(a)", /\bparseFloat\s*\(/);
});

test('no floating-point parsing of amounts', () => {
  const offenders = sources.filter((f) => /\bparseFloat\s*\(/.test(read(f)));
  assert.deepEqual(offenders, [], `parseFloat in: ${offenders.join(', ')}`);
});

test('toFixed is limited to the reviewed display files', () => {
  const offenders = sources.filter((f) => /\.toFixed\s*\(/.test(read(f)) && !Object.hasOwn(TO_FIXED_REVIEWED, f));
  assert.deepEqual(offenders, [], `toFixed in: ${offenders.join(', ')}`);
  for (const f of Object.keys(TO_FIXED_REVIEWED)) assert.ok(/\.toFixed\s*\(/.test(read(f)), `${f} no longer needs its exception`);
});

test('every tax-rate literal in the code is a legal Québec rate (5000 or 9975 milli-percent)', () => {
  let seen = 0;
  for (const f of sources) {
    for (const m of read(f).matchAll(RATE_LITERAL)) {
      seen += 1;
      assert.ok(['5000', '9975'].includes(m[1]), `${f}: rateMilliPercent ${m[1]}`);
    }
  }
  assert.ok(seen >= 3, `only ${seen} rate literals found`);
});

test('tax codes are bound to their legal rate and no other jurisdiction is introduced', () => {
  const legal = { TPS: '5000', GST: '5000', TVQ: '9975', QST: '9975' };
  for (const f of sources) {
    const text = read(f);
    for (const m of text.matchAll(TAX_CODE_PAIR)) assert.equal(legal[m[1]], m[2], `${f}: ${m[1]} with ${m[2]}`);
    assert.doesNotMatch(text.replace(/\/\/.*$/gm, ''), /\b(?:HST|TVH|PST)\b/, `${f} mentions a non-Québec tax code`);
  }
});
