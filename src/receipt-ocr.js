'use strict';

// Local-only receipt text extraction and draft SUGGESTION (issue #187).
// No network call, no external service, no shell: the optional runner executes
// a local binary with a fixed argument list, a timeout and bounded output.
// Extracted text is untrusted DATA (a receipt may contain instructions): it is
// only matched against narrow patterns, never interpreted. The result is a
// suggestion for human review; it books nothing and approves nothing.
const { spawn } = require('node:child_process');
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
      child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH || '/usr/bin:/bin' } });
    } catch { reject(new ReceiptOcrError('OCR_UNAVAILABLE')); return; }
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new ReceiptOcrError('OCR_TIMEOUT')); }, OCR_TIMEOUT_MS);
    child.on('error', () => { clearTimeout(timer); reject(new ReceiptOcrError('OCR_UNAVAILABLE')); });
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > OCR_MAX_OUTPUT) { child.kill('SIGKILL'); return; }
      chunks.push(chunk);
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 || size > OCR_MAX_OUTPUT) reject(new ReceiptOcrError('OCR_FAILED'));
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function extractText({ bytes, mimeType, run = localRunner }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new ReceiptOcrError('INVALID_RECEIPT_BYTES');
  const [command, args] = commandFor(mimeType);
  const text = await run(command, args, bytes);
  if (typeof text !== 'string') throw new ReceiptOcrError('OCR_FAILED');
  return text.slice(0, MAX_TEXT_CHARS);
}

function toCents(whole, fraction) {
  const value = Number(whole.replace(/[\s.,]/gu, '')) * 100 + Number(fraction);
  return Number.isSafeInteger(value) && value >= 0 && value <= 99999999999 ? value : null;
}

function amountOnLine(line) {
  const matches = [...line.matchAll(/(\d[\d ]*)[.,](\d{2})(?!\d)/gu)];
  if (!matches.length) return null;
  const last = matches[matches.length - 1];
  return toCents(last[1], last[2]);
}

// Only unambiguous ISO dates (YYYY-MM-DD or YYYY/MM/DD) are suggested: DD/MM
// versus MM/DD would be a guess, and the reviewer must supply it instead.
function findDate(text) {
  const match = text.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])\b/u);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

function parseReceiptText(text) {
  if (typeof text !== 'string') throw new ReceiptOcrError('INVALID_TEXT');
  const lines = text.slice(0, MAX_TEXT_CHARS).split(/\r?\n/u).map(l => l.trim()).filter(Boolean);
  const found = { tps: null, tvq: null, subtotal: null, total: null };
  for (const line of lines) {
    const lower = line.normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase();
    const amount = amountOnLine(line);
    if (amount === null) continue;
    if (/\b(tps|gst)\b/u.test(lower)) found.tps ??= amount;
    else if (/\b(tvq|qst)\b/u.test(lower)) found.tvq ??= amount;
    else if (/sous[- ]?total|subtotal/u.test(lower)) found.subtotal ??= amount;
    else if (/\b(total|montant total|grand total)\b/u.test(lower)) found.total = amount;
  }
  const vendor = lines.find(l => /[A-Za-z]{3}/u.test(l) && !/\d{4}/u.test(l)) ?? null;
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
