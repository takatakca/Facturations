'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {previewDraft}=require('../src/draft-preview');
const {computeDraftPreviewHash}=require('../src/draft-snapshot-integrity');
const {STATES,TRANSITIONS,assertTransition,checkAcceptance,planConversion}=require('../src/quote-lifecycle');

function quote(over={}){
  const preview=previewDraft({
    currency:'CAD',
    customer:{name:'Synthetic Quote Customer',email:'quote@example.test',address:'1 Example Street'},
    invoiceDate:'2026-12-10',dueDate:'2027-01-10',notes:'Synthetic quote',
    lines:[{description:'Synthetic service',quantity:2,unitPriceCents:2500,discountCents:0,taxable:true}],
    taxes:[{code:'TPS',label:'TPS',rateMilliPercent:5000},{code:'TVQ',label:'TVQ',rateMilliPercent:9975}],
  });
  return {
    id:'q1',revision:1,businessId:'biz-a',customerId:'cust-a',state:'ISSUED_AS_QUOTE',
    expiresAt:'2027-01-01T00:00:00Z',snapshot:{...preview,status:'DRAFT',persisted:true},
    snapshotHash:computeDraftPreviewHash(preview),...over,
  };
}
const session={businessId:'biz-a',customerId:'cust-a'};
const now=new Date('2026-12-20T00:00:00Z');

test('transitions are append-only: nothing leads back, terminal states are closed',()=>{
  assert.equal(assertTransition('DRAFT','INTERNALLY_APPROVED'),'INTERNALLY_APPROVED');
  assert.equal(assertTransition('ACCEPTED','CONVERTED'),'CONVERTED');
  for(const bad of [['INTERNALLY_APPROVED','DRAFT'],['ACCEPTED','ISSUED_AS_QUOTE'],['DRAFT','ACCEPTED'],['EXPIRED','ACCEPTED'],['CONVERTED','ACCEPTED']]){
    assert.throws(()=>assertTransition(...bad),RangeError);
  }
  assert.throws(()=>assertTransition('DRAFT','NOPE'),RangeError);
  for(const s of ['REFUSED','EXPIRED','CONVERTED']) assert.deepEqual(TRANSITIONS[s],[]);
  assert.ok(STATES.every(s=>s in TRANSITIONS));
});

test('acceptance succeeds only for the right customer, state, revision, date and snapshot',()=>{
  assert.equal(checkAcceptance({quote:quote(),session,now}).ok,true);
  const r=(q,s=session,n=now)=>checkAcceptance({quote:q,session:s,now:n}).reason;
  assert.equal(r(quote(),{businessId:'biz-a',customerId:'cust-b'}),'FOREIGN_QUOTE');
  assert.equal(r(quote(),{businessId:'biz-b',customerId:'cust-a'}),'FOREIGN_QUOTE');
  assert.equal(r(quote(),{businessId:'biz-a'}),'NO_VERIFIED_IDENTITY');
  assert.equal(r(quote({state:'DRAFT'})),'NOT_ACCEPTABLE_STATE');
  assert.equal(r(quote({state:'ACCEPTED'})),'NOT_ACCEPTABLE_STATE');
  assert.equal(r(quote({supersededByRevision:2})),'SUPERSEDED_REVISION');
  assert.equal(r(quote(),session,new Date('2027-01-01T00:00:00Z')),'EXPIRED');
  assert.equal(r(quote({expiresAt:'garbage'})),'EXPIRED');
  const q=quote();
  assert.equal(r({...q,snapshot:{...q.snapshot,totalCents:q.snapshot.totalCents+1}}),'SNAPSHOT_INTEGRITY');
  assert.equal(r(null),'INVALID_INPUT');
  assert.equal(checkAcceptance({quote:quote(),session,now:'x'}).reason,'INVALID_INPUT');
});

test('conversion plans a draft input only: one key per revision, never issues or sends',()=>{
  const q=quote({state:'ACCEPTED'});
  const plan=planConversion(q);
  assert.equal(plan.idempotencyKey,'quote:q1:rev:1');
  assert.equal(planConversion(q).idempotencyKey,plan.idempotencyKey);
  assert.notEqual(planConversion(quote({state:'ACCEPTED',revision:2})).idempotencyKey,plan.idempotencyKey);
  assert.equal(plan.issues,false);
  assert.equal(plan.sendsEmail,false);
  assert.ok(Object.isFrozen(plan));
  assert.deepEqual(previewDraft(plan.draftInput).totalCents,q.snapshot.totalCents);
  assert.equal(plan.draftInput.taxes.length,2);
});

test('conversion refuses wrong state, bad identity and altered snapshot',()=>{
  assert.throws(()=>planConversion(quote()),RangeError);
  assert.throws(()=>planConversion(quote({state:'ACCEPTED',id:'../x'})),RangeError);
  assert.throws(()=>planConversion(quote({state:'ACCEPTED',revision:0})),RangeError);
  const q=quote({state:'ACCEPTED'});
  assert.throws(()=>planConversion({...q,snapshotHash:'0'.repeat(64)}),RangeError);
  assert.throws(()=>planConversion(null),TypeError);
});
