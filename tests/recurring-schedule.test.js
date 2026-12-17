'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {occurrenceDate,dueOccurrences,planScheduledDraft,MAX_OCCURRENCES}=require('../src/recurring-schedule');

const tpl=(o={})=>({id:'t1',businessId:'biz-a',frequency:'MONTHLY',startDate:'2026-01-31',approved:true,...o});

test('month-end clamping does not drift and handles leap years',()=>{
  const got=[0,1,2,3].map(n=>occurrenceDate('2026-01-31','MONTHLY',n));
  assert.deepEqual(got,['2026-01-31','2026-02-28','2026-03-31','2026-04-30']);
  assert.equal(occurrenceDate('2028-01-31','MONTHLY',1),'2028-02-29');
  assert.equal(occurrenceDate('2026-11-15','QUARTERLY',1),'2027-02-15');
  assert.equal(occurrenceDate('2028-02-29','ANNUAL',1),'2029-02-28');
  assert.equal(occurrenceDate('2026-12-31','MONTHLY',1),'2027-01-31');
});

test('due occurrences respect asOf, end date, pause and approval',()=>{
  assert.deepEqual(dueOccurrences(tpl(),'2026-03-30').map(o=>o.date),['2026-01-31','2026-02-28']);
  assert.deepEqual(dueOccurrences(tpl({endDate:'2026-02-28'}),'2027-01-01').map(o=>o.date),['2026-01-31','2026-02-28']);
  assert.deepEqual(dueOccurrences(tpl({paused:true}),'2027-01-01'),[]);
  assert.deepEqual(dueOccurrences(tpl({approved:false}),'2027-01-01'),[]);
  assert.deepEqual(dueOccurrences(tpl(),'2026-01-30'),[]);
});

test('keys are deterministic so a replay cannot create a second draft',()=>{
  const a=dueOccurrences(tpl(),'2026-03-31');
  const b=dueOccurrences(tpl(),'2026-03-31');
  assert.deepEqual(a,b);
  assert.equal(new Set(a.map(o=>o.idempotencyKey)).size,a.length);
  assert.equal(a[0].idempotencyKey,'recur:t1:2026-01-31');
});

test('planning yields a scheduled draft only and rejects tampering',()=>{
  const t=tpl();
  const [occ]=dueOccurrences(t,'2026-02-01');
  const plan=planScheduledDraft(t,occ);
  assert.equal(plan.status,'SCHEDULED_DRAFT');
  assert.equal(plan.issues,false);
  assert.equal(plan.sendsEmail,false);
  assert.ok(Object.isFrozen(plan));
  assert.throws(()=>planScheduledDraft(t,{...occ,date:'2026-01-30'}),RangeError);
  assert.throws(()=>planScheduledDraft(tpl({approved:false}),occ),RangeError);
});

test('invalid input is rejected',()=>{
  assert.throws(()=>occurrenceDate('2026-02-30','MONTHLY',0),RangeError);
  assert.throws(()=>occurrenceDate('2026-01-01','WEEKLY',0),RangeError);
  assert.throws(()=>occurrenceDate('2026-01-01','MONTHLY',-1),RangeError);
  assert.throws(()=>occurrenceDate('2026-01-01','MONTHLY',MAX_OCCURRENCES),RangeError);
  assert.throws(()=>dueOccurrences(tpl({id:'../x'}),'2026-02-01'),RangeError);
  assert.throws(()=>dueOccurrences(tpl({endDate:'2025-01-01'}),'2026-02-01'),RangeError);
  assert.throws(()=>dueOccurrences(null,'2026-02-01'),TypeError);
});

test('a previously computed occurrence is rechecked against pause and the inclusive end date',()=>{
  const [first,second]=dueOccurrences(tpl(),'2026-02-28');
  assert.throws(()=>planScheduledDraft(tpl({paused:true}),first),RangeError);
  assert.throws(()=>planScheduledDraft(tpl({endDate:'2026-02-27'}),second),RangeError);
  assert.equal(planScheduledDraft(tpl({endDate:second.date}),second).scheduledFor,second.date);
});

test('year 10000 is outside the four-digit scheduling window',()=>{
  const t=tpl({startDate:'9999-12-31'});
  assert.deepEqual(dueOccurrences(t,'9999-12-31').map(o=>o.date),['9999-12-31']);
  assert.throws(()=>planScheduledDraft(t,{index:1,date:'10000-01-31'}),RangeError);
});
