'use strict';

// Local-only receipt text extraction and draft SUGGESTION (issue #187).
// No network call, no external service, no shell: the optional runner executes
// a local binary with a fixed argument list, a timeout and bounded output.
// Extracted text is untrusted DATA (a receipt may contain instructions): it is
// only matched against narrow patterns, never interpreted. The result is a
// suggestion for human review; it books nothing and approves nothing.
const childProcess = require('node:child_process');
const { buildExpenseDraft, ExpenseDraftError } = require('./expense-draft');

const MAX_TEXT_CHARS = 20000;
const OCR_TIMEOUT_MS = 20000;
const OCR_MAX_OUTPUT = 256 * 1024;

class ReceiptOcrError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ReceiptOcrError';
    this.code = code;
  }
}

function commandFor(mimeType) {
  if (mimeType === 'application/pdf') return ['pdftotext', ['-q', '-layout', '-', '-']];
  if (mimeType === 'image/png' || mimeType === 'image/jpeg') {
    return ['tesseract', ['stdin', 'stdout', '-l', 'fra+eng', '--psm', '6']];
  }
  throw new ReceiptOcrError('UNSUPPORTED_RECEIPT_TYPE');
}

// Default runner: spawn without a shell, minimal environment, bounded.
function localRunner(command, args, input) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = childProcess.spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH || '/usr/bin:/bin' } });
    } catch { reject(new ReceiptOcrError('OCR_UNAVAILABLE')); return; }
    const chunks = [];
    let size = 0;
    // Tesseract can silently drop one requested language and still exit zero.
    // Discard diagnostics without buffering or logging their contents.
    let diagnostic = false;
    child.stderr.on('data', () => { diagnostic = true; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new ReceiptOcrError('OCR_TIMEOUT')); }, OCR_TIMEOUT_MS);
    child.on('error', () => { clearTimeout(timer); reject(new ReceiptOcrError('OCR_UNAVAILABLE')); });
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > OCR_MAX_OUTPUT) { child.kill('SIGKILL'); return; }
      chunks.push(chunk);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 || size > OCR_MAX_OUTPUT || (command === 'tesseract' && diagnostic)) {
        return reject(new ReceiptOcrError('OCR_FAILED'));
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function extractText({ bytes, mimeType, run = localRunner }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new ReceiptOcrError('INVALID_RECEIPT_BYTES');
  const [command, args] = commandFor(mimeType);
  const text = await run(command, args, bytes);
  // A truncated receipt could hide a currency marker or conflicting total.
  if (typeof text !== 'string' || text.length > MAX_TEXT_CHARS) throw new ReceiptOcrError('OCR_FAILED');
  return text;
}

// Consume the whole value. Matching only a numeric suffix loses a minus sign
// or the leading digits of a number such as 1,234.56.
function summaryAmount(value, isTax) {
  const amount = isTax ? value.replace(/^\d{1,2}(?:[.,]\d{1,3})?\s*%\s*/u, '') : value;
  const match = amount.match(/^(?:(?:cad|ca\$|\$)\s*)?(\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})[.,](\d{2})(?:\s*(?:cad|ca\$|\$))?$/u);
  if (!match) return null;
  return Number(match[1].replace(/\s/gu, '')) * 100 + Number(match[2]);
}

const currencies = new Set(Intl.supportedValuesOf('currency'));
const PAYMENT_CURRENCY = /\b(?:(?:payment|paid)\s+in|(?:paiement|pago)\s+en)(?:\s*:\s*|\s+)([a-z]{3})\b/gu;
function foreignCurrency(line) {
  for (const [, code] of line.matchAll(PAYMENT_CURRENCY)) {
    if (code !== 'cad' && currencies.has(code.toUpperCase())) return true;
  }
  // Reject explicit non-CAD currency markers even on a separate line.
  return /(?!\$)\p{Sc}|\b(?:usd|eur|gbp|aud|nzd|mxn|chf|cny|jpy|inr|hkd)\b|\bus\$|\$us\b/u.test(line) ||
    /^(?:currency|devise)\b[\s:]*(?!cad\b|ca\$)[a-z]{3}\b/u.test(line) ||
    (line.length === 3 && line !== 'cad' && currencies.has(line.toUpperCase()));
}

const SUMMARY_FIELDS = Object.freeze({
  tps: 'tps', gst: 'tps', tvq: 'tvq', qst: 'tvq',
  'sous-total': 'subtotal', 'sous total': 'subtotal', soustotal: 'subtotal', subtotal: 'subtotal',
  total: 'total', 'montant total': 'total', 'grand total': 'total',
});

// Only unambiguous ISO dates (YYYY-MM-DD or YYYY/MM/DD) are suggested: DD/MM
// versus MM/DD would be a guess, and the reviewer must supply it instead.
function findDate(text) {
  const match = text.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])\b/u);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

function rejectedSummary() {
  // Do not offer partial values from a rejected summary for pre-filling.
  return Object.freeze({
    fields: Object.freeze({ date: null, vendor: null, currency: null, subtotalCents: null, totalCents: null, taxes: [] }),
    missing: Object.freeze(['date', 'vendor', 'subtotalCents', 'totalCents']), reliability: 'LOW',
  });
}

function parseReceiptText(text) {
  if (typeof text !== 'string') throw new ReceiptOcrError('INVALID_TEXT');
  if (text.length > MAX_TEXT_CHARS) return rejectedSummary();
  const lines = text.split(/\r?\n/u).map(l => l.trim()).filter(Boolean);
  const found = { tps: null, tvq: null, subtotal: null, total: null };
  let vendor = null;
  let unsafe = false;
  for (const line of lines) {
    const lower = line.normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase();
    if (foreignCurrency(lower)) { unsafe = true; break; }
    // Compact only for detecting damaged labels, never for accepting amounts.
    const summary = /\d/u.test(lower) &&
      /^(?:tps|gst|tvq|qst|soustotal|subtotal|total|montanttotal|grandtotal)/u.test(lower.replace(/[\s-]/gu, ''));
    if (!summary) {
      const currencyLine = /^(?:cad$|currency\b|devise\b)/u.test(lower) || lower.match(PAYMENT_CURRENCY) !== null;
      if (!vendor && !currencyLine && /[A-Za-z]{3}/u.test(line) && !/\d{4}/u.test(line)) vendor = line;
      continue;
    }
    const label = lower.match(/^(tps|gst|tvq|qst|sous[- ]?total|subtotal|total|montant total|grand total)(?=[\s:])[\s:]*/u);
    if (!label) { unsafe = true; break; }
    const field = SUMMARY_FIELDS[label[1]];
    const amount = summaryAmount(lower.slice(label[0].length), field === 'tps' || field === 'tvq');
    if (amount === null || (found[field] !== null && found[field] !== amount)) { unsafe = true; break; }
    found[field] = amount;
  }
  if (unsafe) return rejectedSummary();
  const date = findDate(text);
  const taxes = [];
  if (found.tps !== null) taxes.push({ code: 'TPS', cents: found.tps });
  if (found.tvq !== null) taxes.push({ code: 'TVQ', cents: found.tvq });
  let subtotal = found.subtotal;
  if (subtotal === null && found.total !== null) {
    subtotal = found.total - taxes.reduce((sum, t) => sum + t.cents, 0);
  }
  const fields = {
    date, vendor: vendor ? vendor.slice(0, 160) : null, currency: 'CAD',
    subtotalCents: subtotal, totalCents: found.total, taxes,
  };
  const missing = ['date', 'vendor', 'subtotalCents', 'totalCents'].filter(k => fields[k] === null || fields[k] < 0);
  return Object.freeze({ fields: Object.freeze(fields), missing: Object.freeze(missing), reliability: 'LOW' });
}

// Always a suggestion for review; never approved, never booked.
async function suggestExpenseDraft({ businessId, receiptFingerprint, bytes, mimeType, run }) {
  let text;
  try { text = await extractText({ bytes, mimeType, run }); }
  catch (error) {
    if (error instanceof ReceiptOcrError && ['OCR_UNAVAILABLE', 'OCR_TIMEOUT', 'OCR_FAILED'].includes(error.code)) {
      return Object.freeze({ status: error.code, draft: null, extracted: null, booked: false, approved: false });
    }
    throw error;
  }
  const extracted = parseReceiptText(text);
  if (extracted.missing.length) {
    return Object.freeze({ status: 'INCOMPLETE_MANUAL_ENTRY_REQUIRED', draft: null, extracted, booked: false, approved: false });
  }
  try {
    const draft = buildExpenseDraft({ businessId, receiptFingerprint, source: 'OCR_SUGGESTION', fields: extracted.fields });
    return Object.freeze({ status: 'SUGGESTION_PENDING_REVIEW', draft, extracted, booked: false, approved: false });
  } catch (error) {
    if (error instanceof ExpenseDraftError) {
      return Object.freeze({ status: 'INCONSISTENT_MANUAL_ENTRY_REQUIRED', draft: null, extracted, reason: error.code, booked: false, approved: false });
    }
    throw error;
  }
}

module.exports = { ReceiptOcrError, extractText, parseReceiptText, suggestExpenseDraft };
