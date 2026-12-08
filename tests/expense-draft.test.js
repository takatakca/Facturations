'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {ExpenseDraftError,buildExpenseDraft,approveExpenseDraft,findDuplicates,suggestBankMatch}=require('../src/expense-draft');

const FP='a'.repeat(64);
const base=(o={})=>({businessId:'biz-a',receiptFingerprint:FP,source:'MANUAL_ENTRY',fields:{
  date:'2026-12-01',vendor:'Papeterie Exemple',currency:'CAD',subtotalCents:10000,
  taxes:[{code:'TPS',cents:500},{code:'TVQ',cents:998}],totalCents:11498},...o});
const code=fn=>{try{fn();}catch(e){return e instanceof ExpenseDraftError?e.code:'OTHER';}return null;};

test('a balanced draft stays a draft: not booked, no ledger entry, frozen',()=>{
  const d=buildExpenseDraft(base());
  assert.equal(d.status,'DRAFT_PENDING_REVIEW');
  assert.equal(d.booked,false);
  assert.equal(d.ledgerEntry,null);
  assert.deepEqual([...d.warnings],[]);
  assert.ok(Object.isFrozen(d)&&Object.isFrozen(d.taxes));
});

test('invalid input is refused with stable codes',()=>{
  const f=(o)=>base({fields:{...base().fields,...o}});
  assert.equal(code(()=>buildExpenseDraft(f({date:'2026-02-30'}))),'INVALID_DATE');
  assert.equal(code(()=>buildExpenseDraft(f({vendor:''}))),'INVALID_VENDOR');
  assert.equal(code(()=>buildExpenseDraft(f({currency:'USD'}))),'UNSUPPORTED_CURRENCY');
  assert.equal(code(()=>buildExpenseDraft(f({subtotalCents:100.5}))),'INVALID_SUBTOTAL');
  assert.equal(code(()=>buildExpenseDraft(f({totalCents:11499}))),'TOTAL_MISMATCH');
  assert.equal(code(()=>buildExpenseDraft(f({taxes:[{code:'GST',cents:1}]}))),'INVALID_TAXES');
  assert.equal(code(()=>buildExpenseDraft(f({taxes:[{code:'TPS',cents:1},{code:'TPS',cents:1}]}))),'INVALID_TAXES');
  assert.equal(code(()=>buildExpenseDraft(base({source:'AUTO'}))),'INVALID_SOURCE');
  assert.equal(code(()=>buildExpenseDraft(base({receiptFingerprint:'x'}))),'INVALID_RECEIPT_REFERENCE');
  assert.equal(code(()=>buildExpenseDraft(base({businessId:''}))),'INVALID_BUSINESS_SCOPE');
});

test('a tax gap against the legal rate is a warning that must be acknowledged',()=>{
  const d=buildExpenseDraft(base({source:'OCR_SUGGESTION',fields:{...base().fields,taxes:[{code:'TPS',cents:700},{code:'TVQ',cents:798}]}}));
  assert.deepEqual([...d.warnings],['TAX_GAP_TPS','TAX_GAP_TVQ']);
  const owner={businessId:'biz-a',role:'OWNER'};
  const conf={confirmedFields:['date','vendor','subtotalCents','taxes','totalCents']};
  assert.equal(approveExpenseDraft({draft:d,reviewer:owner,confirmation:conf}).reason,'WARNINGS_NOT_ACKNOWLEDGED');
  assert.equal(approveExpenseDraft({draft:d,reviewer:owner,confirmation:{...conf,acknowledgedWarnings:true}}).ok,true);
});

test('approval needs OWNER of the same business and every field confirmed; it never books',()=>{
  const d=buildExpenseDraft(base({source:'OCR_SUGGESTION'}));
  const owner={businessId:'biz-a',role:'OWNER'};
  const conf={confirmedFields:['date','vendor','subtotalCents','taxes','totalCents']};
  const r=approveExpenseDraft({draft:d,reviewer:owner,confirmation:conf});
  assert.equal(r.ok,true);
  assert.equal(r.next.status,'APPROVED_FOR_BOOKING_REVIEW');
  assert.equal(r.next.booked,false);
  assert.equal(r.next.ledgerEntry,null);
  assert.equal(approveExpenseDraft({draft:d,reviewer:{businessId:'biz-b',role:'OWNER'},confirmation:conf}).reason,'FOREIGN_BUSINESS');
  assert.equal(approveExpenseDraft({draft:d,reviewer:{businessId:'biz-a',role:'STAFF'},confirmation:conf}).reason,'OWNER_REQUIRED');
  assert.equal(approveExpenseDraft({draft:d,reviewer:owner,confirmation:{confirmedFields:['date']}}).reason,'FIELDS_NOT_CONFIRMED');
  assert.equal(approveExpenseDraft({draft:d,reviewer:owner,confirmation:{}}).reason,'FIELDS_NOT_CONFIRMED');
  assert.equal(approveExpenseDraft({draft:r.next,reviewer:owner,confirmation:conf}).reason,'NOT_PENDING');
  assert.equal(approveExpenseDraft({draft:null,reviewer:owner,confirmation:conf}).reason,'INVALID_INPUT');
});

test('duplicates are detected inside one business only',()=>{
  const a=buildExpenseDraft(base());
  const same=buildExpenseDraft(base());
  const soft=buildExpenseDraft(base({receiptFingerprint:'b'.repeat(64),fields:{...base().fields,vendor:'  PAPETERIE   exemple '}}));
  const other=buildExpenseDraft(base({businessId:'biz-b'}));
  assert.equal(findDuplicates([a],same)[0].hard,true);
  assert.equal(findDuplicates([a],soft)[0].kind,'SAME_VENDOR_DATE_TOTAL');
  assert.deepEqual(findDuplicates([a],other),[]);
  assert.deepEqual(findDuplicates([a],buildExpenseDraft(base({receiptFingerprint:'c'.repeat(64),fields:{...base().fields,date:'2026-12-02'}}))),[]);
});

test('bank matching is never on the amount alone and is only a suggestion',()=>{
  const e=buildExpenseDraft(base());
  const line=(o={})=>({businessId:'biz-a',amountCents:11498,date:'2026-12-03',description:'PAPETERIE EXEMPLE MTL',...o});
  const r=suggestBankMatch({businessId:'biz-a',bankLine:line(),expense:e});
  assert.deepEqual(r,{suggest:true,requiresHumanConfirmation:true,merged:false});
  const why=o=>suggestBankMatch({businessId:'biz-a',bankLine:line(o),expense:e}).reason;
  assert.equal(why({description:'AUTRE FOURNISSEUR'}),'NO_VENDOR_EVIDENCE');
  assert.equal(why({amountCents:11499}),'AMOUNT_DIFFERS');
  assert.equal(why({date:'2026-12-20'}),'DATE_TOO_FAR');
  assert.equal(why({date:'nope'}),'INVALID_DATE');
  assert.equal(why({businessId:'biz-b'}),'FOREIGN_OR_INVALID');
  assert.equal(suggestBankMatch({businessId:'biz-a',bankLine:null,expense:e}).reason,'FOREIGN_OR_INVALID');
});
