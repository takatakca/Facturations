'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {LateFeeError,LEGAL_RATE_MILLI_PERCENT,CRIMINAL_CAP_MILLI_PERCENT,computeLateFee,lateFeeNotice}=require('../src/late-fees');

const base=(o={})=>({businessId:'biz-a',invoiceId:'inv1',principalCents:100000,overdueFrom:'2026-12-01',asOf:'2026-12-31',...o});
const codeOf=fn=>{try{fn();}catch(e){return e.code;}return null;};

test('legal rate is 5 % and the criminal cap is 35 % APR',()=>{
  assert.equal(LEGAL_RATE_MILLI_PERCENT,5000);
  assert.equal(CRIMINAL_CAP_MILLI_PERCENT,35000);
});

test('default is the legal rate: 100 000 cents for 365 days at 5 % is 5 000 cents',()=>{
  const r=computeLateFee(base({asOf:'2027-12-01'}));
  assert.equal(r.overdueDays,365);
  assert.equal(r.annualRateMilliPercent,5000);
  assert.equal(r.rateBasis,'LEGAL_RATE');
  assert.equal(r.interestCents,5000);
  assert.equal(r.totalChargesCents,5000);
  assert.equal(r.status,'COMPUTED_NOT_CHARGED');
  assert.equal(r.charged,false);
  assert.equal(r.requiresOwnerApproval,true);
  assert.equal(r.additionalIndemnityCents,null);
  assert.equal(r.additionalIndemnityNote,'CCQ_1619_JUDICIAL_ONLY');
  assert.ok(Object.isFrozen(r));
});

test('interest is simple, in integer cents, rounded half-up: 30 days at 5 % is 411 cents',()=>{
  const r=computeLateFee(base());
  assert.equal(r.overdueDays,30);
  assert.equal(r.interestCents,411); // 100000 * 5000 * 30 / (100000 * 365) = 410.96
});

test('zero days overdue is zero interest, never negative',()=>{
  assert.equal(computeLateFee(base({asOf:'2026-12-01'})).interestCents,0);
  assert.equal(codeOf(()=>computeLateFee(base({asOf:'2026-11-30'}))),'INVALID_DATES');
});

test('a rate above the legal rate needs a written agreement, never a silent cap',()=>{
  assert.equal(codeOf(()=>computeLateFee(base({agreedAnnualRateMilliPercent:24000}))),'AGREEMENT_REQUIRED');
  assert.equal(codeOf(()=>computeLateFee(base({agreedAnnualRateMilliPercent:24000,agreedInWriting:false}))),'AGREEMENT_REQUIRED');
  const r=computeLateFee(base({agreedAnnualRateMilliPercent:24000,agreedInWriting:true}));
  assert.equal(r.rateBasis,'AGREED_RATE');
  assert.equal(r.annualRateMilliPercent,24000);
  assert.equal(r.interestCents,1973); // 100000 * 24000 * 30 / (100000 * 365) = 1972.60
});

test('the 35 % criminal cap is a hard refusal, including at the boundary',()=>{
  assert.equal(codeOf(()=>computeLateFee(base({agreedAnnualRateMilliPercent:35001,agreedInWriting:true}))),'RATE_ABOVE_CRIMINAL_CAP');
  assert.equal(codeOf(()=>computeLateFee(base({agreedAnnualRateMilliPercent:48000,agreedInWriting:true}))),'RATE_ABOVE_CRIMINAL_CAP');
  const r=computeLateFee(base({agreedAnnualRateMilliPercent:35000,agreedInWriting:true}));
  assert.equal(r.interestCents,2877); // 100000 * 35000 * 30 / (100000 * 365) = 2876.71
});

test('other charges count toward the cap, exactly as Criminal Code s. 347 counts them',()=>{
  assert.equal(codeOf(()=>computeLateFee(base({otherChargesCents:3000}))),'TOTAL_ABOVE_CRIMINAL_CAP');
  const r=computeLateFee(base({otherChargesCents:2000}));
  assert.equal(r.interestCents,411);
  assert.equal(r.totalChargesCents,2411);
});

test('no flat fee exists: the result carries interest only, and inputs are strict',()=>{
  const r=computeLateFee(base());
  assert.equal('flatFeeCents' in r,false);
  assert.equal(codeOf(()=>computeLateFee(base({principalCents:0}))),'INVALID_PRINCIPAL');
  assert.equal(codeOf(()=>computeLateFee(base({principalCents:-5}))),'INVALID_PRINCIPAL');
  assert.equal(codeOf(()=>computeLateFee(base({businessId:''}))),'INVALID_BUSINESS_SCOPE');
  assert.equal(codeOf(()=>computeLateFee(base({invoiceId:'../x'}))),'INVALID_INVOICE');
  assert.equal(codeOf(()=>computeLateFee(base({overdueFrom:'2026-02-30'}))),'INVALID_DATE');
  assert.equal(codeOf(()=>computeLateFee(base({agreedAnnualRateMilliPercent:-1,agreedInWriting:true}))),'INVALID_RATE');
  assert.equal(codeOf(()=>computeLateFee(base({otherChargesCents:-1}))),'INVALID_OTHER_CHARGES');
});

test('legal notice states the legal rate and the legal references, in FR, EN and ES',()=>{
  for(const language of ['fr','en','es']){
    const n=lateFeeNotice({language});
    assert.equal(n.annualRateMilliPercent,5000);
    assert.equal(n.rateBasis,'LEGAL_RATE');
    assert.match(n.text,/5 ?%/);
    assert.match(n.text,/1617/);
  }
  assert.match(lateFeeNotice({language:'fr'}).text,/Loi sur l'intérêt, art\. 3/);
  assert.match(lateFeeNotice({language:'fr'}).text,/Aucun frais fixe de retard/);
  assert.match(lateFeeNotice({language:'en'}).text,/Interest Act, s\. 3/);
  assert.match(lateFeeNotice({language:'es'}).text,/No se cobra ningún cargo fijo por mora/);
  assert.equal(codeOf(()=>lateFeeNotice({language:'de'})),'UNKNOWN_LANGUAGE');
});

test('agreed-rate notice states the agreed annual rate and the written agreement',()=>{
  const n=lateFeeNotice({language:'fr',annualRateMilliPercent:24000,rateBasis:'AGREED_RATE'});
  assert.match(n.text,/24 %/);
  assert.match(n.text,/convenu par écrit/);
  assert.match(n.text,/art\. 4/);
  assert.equal(codeOf(()=>lateFeeNotice({language:'fr',annualRateMilliPercent:24000,rateBasis:'LEGAL_RATE'})),'INVALID_RATE');
  assert.equal(codeOf(()=>lateFeeNotice({language:'en',annualRateMilliPercent:35001,rateBasis:'AGREED_RATE'})),'INVALID_RATE');
});
