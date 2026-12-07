'use strict';

// Pure Law 25 rights-request lifecycle rules. No database, no network, no e-mail,
// no personal data. Spec: docs/DROITS_CONSENTEMENT_SPEC_ET_PUBLICATION_2026-12-07.md
// sections B and D. The intake CHANNEL is an owner decision and is not implemented here.

const TYPES=Object.freeze(['ACCESS','RECTIFICATION','DELETION','WITHDRAW_CONSENT','PORTABILITY','CEASE_DISSEMINATION']);
const STATES=Object.freeze(['RECEIVED','VERIFICATION_REQUIRED','VERIFIED','IN_PROGRESS','RESPONSE_READY','ANSWERED','REFUSED']);

// Append-only: no transition goes back.
const TRANSITIONS=Object.freeze({
  RECEIVED:Object.freeze(['VERIFICATION_REQUIRED','VERIFIED','REFUSED']),
  VERIFICATION_REQUIRED:Object.freeze(['VERIFIED','REFUSED']),
  VERIFIED:Object.freeze(['IN_PROGRESS','REFUSED']),
  IN_PROGRESS:Object.freeze(['RESPONSE_READY','REFUSED']),
  RESPONSE_READY:Object.freeze(['ANSWERED']),
  ANSWERED:Object.freeze([]),
  REFUSED:Object.freeze([]),
});

const DAY_MS=24*60*60*1000;
const DEADLINE_DAYS=30;
const ALERT_DAY=25;

function validDate(d){return d instanceof Date && !Number.isNaN(d.getTime());}

function assertTransition(from,to){
  if(!STATES.includes(from) || !STATES.includes(to)) throw new RangeError('Unknown state');
  if(!TRANSITIONS[from].includes(to)) throw new RangeError(`Illegal transition ${from} -> ${to}`);
  return to;
}

// Deadline runs from RECEIPT (UTC), not from identity verification.
function deadlines(receivedAt){
  if(!validDate(receivedAt)) throw new TypeError('Valid receipt date required');
  return Object.freeze({
    alertAt:new Date(receivedAt.getTime()+ALERT_DAY*DAY_MS),
    dueAt:new Date(receivedAt.getTime()+DEADLINE_DAYS*DAY_MS),
  });
}

function timing(request,now){
  if(!request || !validDate(now)) throw new TypeError('Request and date required');
  const {alertAt,dueAt}=deadlines(request.receivedAt);
  const open=!['ANSWERED','REFUSED'].includes(request.state);
  return Object.freeze({
    overdue:open && now.getTime()>dueAt.getTime(),
    alert:open && now.getTime()>=alertAt.getTime(),
    dueAt,
  });
}

// A request is never acted on without a verified identity for the SAME business,
// and the OWNER (or a mandated person) must be the actor on decisions.
function canProcess({request,actor}){
  if(!request || !actor) return {ok:false,reason:'INVALID_INPUT'};
  if(!TYPES.includes(request.type)) return {ok:false,reason:'UNKNOWN_TYPE'};
  if(actor.businessId!==request.businessId) return {ok:false,reason:'FOREIGN_BUSINESS'};
  if(actor.role!=='OWNER') return {ok:false,reason:'OWNER_REQUIRED'};
  if(!['VERIFIED','IN_PROGRESS'].includes(request.state)) return {ok:false,reason:'IDENTITY_NOT_VERIFIED'};
  return {ok:true};
}

// Deletion never triggers an automatic destruction: legally retained records stay.
function deletionOutcome({retainedByLaw}){
  return Object.freeze({
    autoDestroy:false,
    mode:retainedByLaw===true?'REFUSE_OR_RESTRICT_RETAINED_RECORDS':'MANUAL_OWNER_DECISION',
  });
}

module.exports={TYPES,STATES,TRANSITIONS,DEADLINE_DAYS,ALERT_DAY,assertTransition,deadlines,timing,canProcess,deletionOutcome};
