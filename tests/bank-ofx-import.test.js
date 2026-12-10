'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { looksLikeOfx, ofxToCsv, BankOfxError } = require('../src/bank-ofx-import');
const { parseBankCsv } = require('../src/bank-csv-import');
const { createBankImportStore } = require('../src/bank-import-store');

const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>CAD
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201120000[-5:EST]<TRNAMT>-114.98<FITID>1<NAME>PAPETERIE EXEMPLE<MEMO>Carte
</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261203<TRNAMT>+250,5<FITID>2<NAME>=HYPERLINK("x")
</STMTTRN>
<STMTTRN><DTPOSTED>20261399<TRNAMT>1.00<FITID>3<NAME>Bad date
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
const XML = `<?xml version="1.0"?><?OFX OFXHEADER="200" VERSION="220"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>CAD</CURDEF><BANKTRANLIST><STMTTRN><DTPOSTED>20261205</DTPOSTED><TRNAMT>-10.00</TRNAMT><NAME>Caf&amp;e</NAME></STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('detects OFX only by its header, not by arbitrary CSV text', () => {
  assert.equal(looksLikeOfx(SGML), true);
  assert.equal(looksLikeOfx(XML), true);
  assert.equal(looksLikeOfx('date,description,amount\n2026-12-01,<OFX>,1.00\n'), false);
});

test('SGML and XML statements become strict CSV the existing parser validates', () => {
  const parsed = parseBankCsv({ businessId: 'biz-a', text: ofxToCsv(SGML) });
  assert.deepEqual(parsed.lines.map((l) => [l.date, l.amountCents]), [['2026-12-01', -11498], ['2026-12-03', 25050]]);
  assert.equal(parsed.rejected.length, 1, 'invalid date is counted as rejected, not dropped');
  assert.ok(parsed.lines[1].description.startsWith("'="), 'formula prefix neutralised');
  const x = parseBankCsv({ businessId: 'biz-a', text: ofxToCsv(XML) });
  assert.deepEqual(x.lines.map((l) => [l.amountCents, l.description]), [[-1000, 'Caf&e']]);
  assert.equal(parseBankCsv({ businessId: 'biz-a', text: ofxToCsv(SGML) }).lines[0].fingerprint, parsed.lines[0].fingerprint, 're-import is idempotent');
});

test('refuses other currencies, missing currency, empty statements and oversize input', () => {
  assert.throws(() => ofxToCsv(SGML.replace('CAD', 'USD')), { code: 'UNSUPPORTED_CURRENCY' });
  assert.throws(() => ofxToCsv(SGML.replace('<CURDEF>CAD', '')), { code: 'CURRENCY_MISSING' });
  assert.throws(() => ofxToCsv('<OFX><CURDEF>CAD</OFX>'), { code: 'NO_TRANSACTIONS' });
  assert.throws(() => ofxToCsv('date,description,amount'), BankOfxError);
  assert.throws(() => ofxToCsv(`<OFX>${'x'.repeat(2 * 1024 * 1024)}`), { code: 'INPUT_TOO_LARGE' });
});

test('store accepts an OFX statement through the same OWNER-session import path', async () => {
  const OWNER = '11111111-1111-4111-8111-111111111111';
  const calls = [];
  const client = { async query(sql, values = []) {
    calls.push({ sql, values });
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [] };
    if (sql.includes('facturations_staff_sessions')) return { rows: [{ id: OWNER }] };
    if (sql.includes('SELECT id,accepted_count,rejected_count FROM facturations_bank_imports')) return { rows: [] };
    if (sql.includes('INSERT INTO facturations_bank_imports')) return { rows: [{ id: '22222222-2222-4222-8222-222222222222' }] };
    if (sql.includes('INSERT INTO facturations_bank_transactions')) return { rows: [{ id: '44444444-4444-4444-8444-444444444444' }] };
    return { rows: [] };
  }, release() {} };
  const store = createBankImportStore({ pool: { connect: async () => client, query: client.query }, businessId: 'biz-a' });
  const result = await store.importCsv({ sessionToken: 'A'.repeat(43), ownerId: OWNER, csv: SGML });
  assert.equal(result.accepted, 2);
  assert.equal(result.rejected, 1);
  await assert.rejects(store.importCsv({ sessionToken: 'A'.repeat(43), ownerId: OWNER, csv: SGML.replace('CAD', 'EUR') }), { code: 'UNSUPPORTED_CURRENCY' });
});
