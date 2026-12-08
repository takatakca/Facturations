'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {BankCsvError,parseBankCsv,MAX_ROWS}=require('../src/bank-csv-import');

const B='biz-a';
const code=fn=>{try{fn();}catch(e){return e instanceof BankCsvError?e.code:'OTHER';}return null;};

test('amount column: exact cents without floats, comma or dot decimals',()=>{
  const r=parseBankCsv({businessId:B,text:'Date,Description,Amount\n2026-12-01,Synthetic shop,-114.98\n2026-12-02,Deposit,"1000,5"\n2026-12-03,Whole,12\n'});
  assert.deepEqual(r.lines.map(l=>l.amountCents),[-11498,100050,1200]);
  assert.deepEqual([...r.rejected],[]);
  assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.lines[0]));
});

test('debit/credit columns, BOM, CRLF and quoted commas',()=>{
  const text='﻿date,description,debit,credit\r\n2026-12-01,"Shop, Inc ""A""",10.00,\r\n2026-12-02,Refund,,5.25\r\n2026-12-03,Both,1,1\r\n';
  const r=parseBankCsv({businessId:B,text});
  assert.deepEqual(r.lines.map(l=>l.amountCents),[-1000,525]);
  assert.equal(r.lines[0].description,'Shop, Inc "A"');
  assert.deepEqual([...r.rejected],[{row:4,reason:'INVALID_AMOUNT'}]);
});

test('bad rows are rejected individually with stable reasons, good rows kept',()=>{
  const r=parseBankCsv({businessId:B,text:'date,description,amount\n2026-02-30,x,1\n2026-12-01,x,abc\n2026-12-01,x\n2026-12-01,ok,1.234\n2026-12-01,ok,2\n'});
  assert.deepEqual([...r.rejected].map(x=>x.reason),['INVALID_DATE','INVALID_AMOUNT','COLUMN_COUNT','INVALID_AMOUNT']);
  assert.equal(r.lines.length,1);
});

test('fingerprints: same file same keys, identical lines distinct, scoped by business',()=>{
  const text='date,description,amount\n2026-12-01,Same,-5\n2026-12-01,Same,-5\n';
  const a=parseBankCsv({businessId:B,text}),b=parseBankCsv({businessId:B,text}),c=parseBankCsv({businessId:'biz-b',text});
  assert.notEqual(a.lines[0].fingerprint,a.lines[1].fingerprint);
  assert.deepEqual(a.lines.map(l=>l.fingerprint),b.lines.map(l=>l.fingerprint));
  assert.notEqual(a.lines[0].fingerprint,c.lines[0].fingerprint);
  assert.match(a.lines[0].fingerprint,/^[a-f0-9]{64}$/);
});

test('descriptions are data: formula prefixes neutralised, controls stripped, bounded',()=>{
  const r=parseBankCsv({businessId:B,text:'date,description,amount\n2026-12-01,"=HYPERLINK(""x"")",1\n2026-12-01,"a‮b\u0007c",1\n2026-12-01,'+'x'.repeat(500)+',1\n'});
  assert.equal(r.lines[0].description,'\'=HYPERLINK("x")');
  assert.equal(r.lines[1].description,'a b c');
  assert.equal(r.lines[2].description.length,200);
});

test('structural errors throw stable codes',()=>{
  assert.equal(code(()=>parseBankCsv({businessId:'',text:'a'})),'INVALID_BUSINESS_SCOPE');
  assert.equal(code(()=>parseBankCsv({businessId:B,text:''})),'EMPTY_INPUT');
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'date,description\n'})),'MISSING_COLUMNS');
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'date,description,amount\n2026-12-01,"open,1\n'})),'UNTERMINATED_QUOTE');
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'x'.repeat(2*1024*1024+1)})),'INPUT_TOO_LARGE');
  const many='date,description,amount\n'+'2026-12-01,x,1\n'.repeat(MAX_ROWS+1);
  assert.equal(code(()=>parseBankCsv({businessId:B,text:many})),'TOO_MANY_ROWS');
});

test('strict CSV grammar rejects characters after a closing quote',()=>{
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'date,description,amount\\n2026-12-01,"Shop"x,1\\n'})),'INVALID_CSV_QUOTE');
});

test('strict CSV grammar rejects quotes inside unquoted fields',()=>{
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'date,description,amount\\n2026-12-01,Sh"op,1\\n'})),'INVALID_CSV_QUOTE');
});

test('headers are normalized before duplicate detection',()=>{
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'date,description,amount, Amount\\n2026-12-01,Shop,1,2\\n'})),'DUPLICATE_HEADERS');
  assert.equal(code(()=>parseBankCsv({businessId:B,text:'date,description,amount,\\n2026-12-01,Shop,1,2\\n'})),'DUPLICATE_HEADERS');
});
