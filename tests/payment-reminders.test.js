'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {DEFAULT_OFFSETS_DAYS,planReminder,revalidateBeforeSend}=require('../src/payment-reminders');

const inv=(o={})=>({id:'inv1',businessId:'biz-a',status:'ISSUED',financialState:'UNPAID',proofScope:'VERIFIED_PROVIDER_PRESENT',
  balanceCents:11498,language:'fr',dueDate:'2026-12-01',customerEmail:'c@example.test',...o});
const at=s=>new Date(`${s}T15:00:00Z`);

test('default offsets are 3, 5 and 7 days after the due date',()=>{
  assert.deepEqual([...DEFAULT_OFFSETS_DAYS],[3,5,7]);
  assert.equal(planReminder({invoice:inv(),now:at('2026-12-03')}).reason,'NOT_DUE_YET');
  const r3=planReminder({invoice:inv(),now:at('2026-12-04')});
  assert.equal(r3.plan.offsetDays,3);
  assert.equal(planReminder({invoice:inv(),now:at('2026-12-06'),preparedOffsets:[3]}).plan.offsetDays,5);
  assert.equal(planReminder({invoice:inv(),now:at('2026-12-08'),preparedOffsets:[3,5]}).plan.offsetDays,7);
  assert.equal(planReminder({invoice:inv(),now:at('2026-12-20'),preparedOffsets:[3,5,7]}).reason,'ALREADY_PREPARED');
});

test('no burst: a late first run prepares only the latest step and supersedes earlier ones',()=>{
  const r=planReminder({invoice:inv(),now:at('2026-12-15')});
  assert.equal(r.plan.offsetDays,7);
  assert.deepEqual(r.superseded,[3,5]);
  assert.equal(r.plan.idempotencyKey,'reminder:inv1:d7');
});

test('a prepared reminder never sends, needs approval and carries no late fee',()=>{
  const {plan}=planReminder({invoice:inv(),now:at('2026-12-04')});
  assert.equal(plan.status,'PREPARED_PENDING_APPROVAL');
  assert.equal(plan.requiresOwnerApproval,true);
  assert.equal(plan.sendsEmail,false);
  assert.equal(plan.lateFeeCents,0);
  assert.ok(Object.isFrozen(plan));
});

test('no reminder when paid, unproven, synthetic, cancelled, empty balance or unknown language',()=>{
  const now=at('2026-12-10');
  const reason=o=>planReminder({invoice:inv(o),now}).reason;
  assert.equal(reason({financialState:'PAID'}),'NOT_UNPAID');
  assert.equal(reason({financialState:'NO_EVIDENCE'}),'NOT_UNPAID');
  assert.equal(reason({financialState:'OVERPAID'}),'NOT_UNPAID');
  assert.equal(reason({proofScope:'SYNTHETIC_ONLY'}),'SYNTHETIC_PROOF');
  assert.equal(reason({proofScope:'SYNTHETIC'}),'UNKNOWN_PROOF_SCOPE');
  assert.equal(reason({proofScope:undefined}),'UNKNOWN_PROOF_SCOPE');
  assert.equal(reason({proofScope:'NONE'}),null);
  assert.equal(reason({status:'CANCELLED'}),'NOT_ISSUED_OR_CANCELLED_OR_DISPUTED');
  assert.equal(reason({status:'DISPUTED'}),'NOT_ISSUED_OR_CANCELLED_OR_DISPUTED');
  assert.equal(reason({balanceCents:0}),'NO_BALANCE');
  assert.equal(reason({language:'de'}),'UNKNOWN_LANGUAGE');
  assert.equal(reason({id:'../x'}),'INVALID_INPUT');
  assert.equal(planReminder({invoice:null,now}).reason,'INVALID_INPUT');
  assert.equal(reason({financialState:'PARTIALLY_PAID',balanceCents:500}),null);
});

test('offsets are validated and dates are strict',()=>{
  const now=at('2026-12-10');
  for(const bad of [[],[0],[5,3],[3,3],[91],[1.5],[1,2,3,4,5,6]]) assert.throws(()=>planReminder({invoice:inv(),now,offsets:bad}),RangeError);
  assert.equal(planReminder({invoice:inv(),now,offsets:[1,2]}).plan.offsetDays,2);
  assert.throws(()=>planReminder({invoice:inv({dueDate:'2026-02-30'}),now}),RangeError);
  assert.throws(()=>planReminder({invoice:inv(),now:new Date('x')}),TypeError);
});

test('last gate before sending catches payment, recipient, balance, approval and foreign data',()=>{
  const {plan}=planReminder({invoice:inv(),now:at('2026-12-04')});
  const approval={businessId:'biz-a',idempotencyKey:plan.idempotencyKey,approvedByOwner:true,recipientEmail:'c@example.test'};
  const ok=(over={},ap=approval)=>revalidateBeforeSend({reminder:plan,invoiceNow:inv(over),approval:ap});
  assert.equal(ok().ok,true);
  assert.equal(ok({financialState:'PAID'}).reason,'PAID_OR_UNPROVEN_SINCE');
  assert.equal(ok({customerEmail:'other@example.test'}).reason,'RECIPIENT_CHANGED');
  assert.equal(ok({balanceCents:100}).reason,'BALANCE_CHANGED');
  assert.equal(ok({businessId:'biz-b'}).reason,'FOREIGN_INVOICE');
  assert.equal(ok({},{...approval,approvedByOwner:false}).reason,'NOT_APPROVED');
  assert.equal(ok({},{...approval,idempotencyKey:'reminder:inv1:d5'}).reason,'NOT_APPROVED');
  assert.equal(revalidateBeforeSend({reminder:plan,invoiceNow:null,approval}).reason,'INVALID_INPUT');
});
