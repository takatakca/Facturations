'use strict';

// Pure, bounded OFX (1.x SGML or 2.x XML) statement reader. No file access, no network, no database.
// It converts a bank statement into the strict CSV the existing importer already validates
// (date,description,amount), so every downstream control (cents, formula neutralisation, fingerprints,
// idempotence, tenant scope) is unchanged. CAD only: another currency is refused, never converted.
// It never connects to a bank. Text between tags is data, never instructions.

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_TRANSACTIONS = 5000;

class BankOfxError extends Error {
  constructor(code) { super(code); this.name = 'BankOfxError'; this.code = code; }
}

function looksLikeOfx(text) {
  return typeof text === 'string' && /^\s*(?:<\?xml[^>]*\?>\s*(?:<\?OFX[^>]*\?>\s*)?<OFX[\s>]|OFXHEADER:|<OFX[\s>])/i.test(text.slice(0, 600));
}

function tagValue(block, tag) {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block);
  return m ? m[1].trim() : null;
}

function decode(value) {
  return value.replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'");
}

function ofxDate(raw) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(raw || '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function ofxToCsv(text) {
  if (typeof text !== 'string' || text.length === 0) throw new BankOfxError('EMPTY_INPUT');
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new BankOfxError('INPUT_TOO_LARGE');
  if (!looksLikeOfx(text)) throw new BankOfxError('NOT_OFX');
  const currency = tagValue(text, 'CURDEF');
  if (currency !== null && currency.toUpperCase() !== 'CAD') throw new BankOfxError('UNSUPPORTED_CURRENCY');
  if (currency === null) throw new BankOfxError('CURRENCY_MISSING');
  const blocks = text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi) || [];
  if (blocks.length === 0) throw new BankOfxError('NO_TRANSACTIONS');
  if (blocks.length > MAX_TRANSACTIONS) throw new BankOfxError('TOO_MANY_ROWS');
  const rows = ['date,description,amount'];
  for (const block of blocks) {
    const date = ofxDate(tagValue(block, 'DTPOSTED'));
    const amount = tagValue(block, 'TRNAMT');
    if (!date || amount === null || !/^[+-]?\d{1,10}(?:[.,]\d{1,2})?$/.test(amount)) {
      // Keep the row so the strict CSV importer counts it as rejected instead of silently dropping it.
      rows.push(`${csvCell(date || 'invalid')},${csvCell('rejected')},${csvCell('invalid')}`);
      continue;
    }
    const description = decode([tagValue(block, 'NAME'), tagValue(block, 'MEMO')].filter(Boolean).join(' ')) || 'OFX';
    rows.push(`${csvCell(date)},${csvCell(description)},${csvCell(amount.replace(/^\+/, '').replace(',', '.'))}`);
  }
  return `${rows.join('\n')}\n`;
}

module.exports = { BankOfxError, MAX_BYTES, MAX_TRANSACTIONS, looksLikeOfx, ofxToCsv };
