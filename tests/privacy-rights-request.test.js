'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const m=require('../src/privacy-rights-request');

test('transitions are append-only and terminal states are closed',()=>{
  assert.equal(m.assertTransition('RECEIVED','VERIFICATION_REQUIRED'),'VERIFICATION_REQUIRED');
  assert.equal(m.assertTransition('RESPONSE_READY','ANSWERED'),'ANSWERED');
  for(const bad of [['VERIFIED','RECEIVED'],['RECEIVED','IN_PROGRESS'],['RECEIVED','ANSWERED'],['ANSWERED','REFUSED'],['REFUSED','VERIFIED'],['RESPONSE_READY','REFUSED']]){
    assert.throws(()=>m.assertTransition(...bad),RangeError);
  }
  assert.throws(()=>m.assertTransition('RECEIVED','NOPE'),RangeError);
  assert.ok(m.STATES.every(s=>s in m.TRANSITIONS));
});

test('deadline runs from receipt: alert at day 25, due at day 30',()=>{
  const received=new Date('2026-12-01T12:00:00Z');
  const d=m.deadlines(received);
  assert.equal(d.alertAt.toISOString(),'2026-12-26T12:00:00.000Z');
  assert.equal(d.dueAt.toISOString(),'2026-12-31T12:00:00.000Z');
  const req={receivedAt:received,state:'VERIFICATION_REQUIRED'};
  assert.deepEqual([m.timing(req,new Date('2026-12-25T12:00:00Z')).alert,m.timing(req,new Date('2026-12-25T12:00:00Z')).overdue],[false,false]);
  assert.deepEqual([m.timing(req,new Date('2026-12-26T12:00:00Z')).alert,m.timing(req,new Date('2026-12-26T12:00:00Z')).overdue],[true,false]);
  assert.equal(m.timing(req,new Date('2026-12-31T12:00:01Z')).overdue,true);
  const closed={receivedAt:received,state:'ANSWERED'};
  assert.deepEqual([m.timing(closed,new Date('2027-06-01T00:00:00Z')).alert,m.timing(closed,new Date('2027-06-01T00:00:00Z')).overdue],[false,false]);
  assert.throws(()=>m.deadlines(new Date('x')),TypeError);
});

test('processing needs verified identity, same business and OWNER',()=>{
  const base={type:'ACCESS',businessId:'biz-a',state:'VERIFIED'};
  const owner={businessId:'biz-a',role:'OWNER'};
  assert.equal(m.canProcess({request:base,actor:owner}).ok,true);
  assert.equal(m.canProcess({request:{...base,state:'IN_PROGRESS'},actor:owner}).ok,true);
  assert.equal(m.canProcess({request:{...base,state:'RECEIVED'},actor:owner}).reason,'IDENTITY_NOT_VERIFIED');
  assert.equal(m.canProcess({request:{...base,state:'VERIFICATION_REQUIRED'},actor:owner}).reason,'IDENTITY_NOT_VERIFIED');
  assert.equal(m.canProcess({request:base,actor:{businessId:'biz-b',role:'OWNER'}}).reason,'FOREIGN_BUSINESS');
  assert.equal(m.canProcess({request:base,actor:{businessId:'biz-a',role:'STAFF'}}).reason,'OWNER_REQUIRED');
  assert.equal(m.canProcess({request:{...base,type:'HACK'},actor:owner}).reason,'UNKNOWN_TYPE');
  assert.equal(m.canProcess({request:null,actor:owner}).reason,'INVALID_INPUT');
});

test('deletion never auto-destroys and respects legal retention',()=>{
  assert.equal(m.deletionOutcome({retainedByLaw:true}).autoDestroy,false);
  assert.equal(m.deletionOutcome({retainedByLaw:true}).mode,'REFUSE_OR_RESTRICT_RETAINED_RECORDS');
  assert.equal(m.deletionOutcome({retainedByLaw:false}).autoDestroy,false);
  assert.equal(m.deletionOutcome({retainedByLaw:false}).mode,'MANUAL_OWNER_DECISION');
  assert.equal(m.deletionOutcome({}).mode,'MANUAL_OWNER_DECISION');
});
