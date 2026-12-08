'use strict';

// Pure payment-reminder planning rules. No database, no network, no e-mail.
// Spec: docs/SPEC_DEVIS_RECURRENCE_RAPPELS_2026-12-07.md section 3.
// A reminder is only PREPARED for owner approval. Sending stays behind the separate
// SMTP authorization and Matt's explicit "oui" for each item. No late fee is computed
// here: late fees live in src/late-fees.js (owner decision 2026-12-08) and are never
// added to a prepared reminder.

const DEFAULT_OFFSETS_DAYS=Object.freeze([3,5,7]); // days AFTER the due date
const MAX_OFFSET_DAYS=90;
const MAX_REMINDERS=5;
const PROOF_SCOPES=Object.freeze(['NONE','VERIFIED_PROVIDER_PRESENT']); // same vocabulary as payment-summary-store; SYNTHETIC_ONLY is refused
const LANGUAGES=Object.freeze(['fr','en','es']);
const REMINDABLE_STATES=Object.freeze(['UNPAID','PARTIALLY_PAID']);
const DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const ID=/^[A-Za-z0-9_-]{1,64}$/;
const DAY_MS=24*60*60*1000;

function dayNumber(value){
  const m=DATE.exec(String(value));
  if(!m) throw new RangeError('Invalid date');
  const [y,mo,d]=[Number(m[1]),Number(m[2]),Number(m[3])];
  const t=Date.UTC(y,mo-1,d);
  const c=new Date(t);
  if(c.getUTCFullYear()!==y || c.getUTCMonth()!==mo-1 || c.getUTCDate()!==d) throw new RangeError('Invalid date');
  return t/DAY_MS;
}

function utcDay(now){
  if(!(now instanceof Date) || Number.isNaN(now.getTime())) throw new TypeError('Valid date required');
  return Math.floor(now.getTime()/DAY_MS);
}

function validateOffsets(offsets){
  if(!Array.isArray(offsets) || offsets.length<1 || offsets.length>MAX_REMINDERS) throw new RangeError('Invalid offsets');
  let prev=0;
  for(const o of offsets){
    if(!Number.isSafeInteger(o) || o<1 || o>MAX_OFFSET_DAYS || o<=prev) throw new RangeError('Offsets must be strictly increasing days');
    prev=o;
  }
  return offsets;
}

function eligibility(invoice){
  if(!invoice || typeof invoice!=='object') return 'INVALID_INPUT';
  if(!ID.test(String(invoice.id)) || !invoice.businessId) return 'INVALID_INPUT';
  if(invoice.status!=='ISSUED') return 'NOT_ISSUED_OR_CANCELLED_OR_DISPUTED';
  if(!REMINDABLE_STATES.includes(invoice.financialState)) return 'NOT_UNPAID';
  if(invoice.proofScope==='SYNTHETIC_ONLY') return 'SYNTHETIC_PROOF';
  if(!PROOF_SCOPES.includes(invoice.proofScope)) return 'UNKNOWN_PROOF_SCOPE';
  if(!Number.isSafeInteger(invoice.balanceCents) || invoice.balanceCents<=0) return 'NO_BALANCE';
  if(!LANGUAGES.includes(invoice.language)) return 'UNKNOWN_LANGUAGE';
  return null;
}

// Returns at most ONE prepared reminder per call: the highest due offset not yet
// prepared. Earlier unprepared offsets are reported as superseded, never sent in a burst.
function planReminder({invoice,now,preparedOffsets=[],offsets=DEFAULT_OFFSETS_DAYS}){
  validateOffsets(offsets);
  const why=eligibility(invoice);
  if(why) return Object.freeze({plan:null,reason:why});
  const overdueDays=utcDay(now)-dayNumber(invoice.dueDate);
  const reached=offsets.filter(o=>o<=overdueDays);
  if(reached.length===0) return Object.freeze({plan:null,reason:'NOT_DUE_YET'});
  const latest=reached[reached.length-1];
  if(preparedOffsets.some(o=>o>=latest)) return Object.freeze({plan:null,reason:'ALREADY_PREPARED'});
  const superseded=reached.filter(o=>o<latest && !preparedOffsets.includes(o));
  return Object.freeze({
    plan:Object.freeze({
      idempotencyKey:`reminder:${invoice.id}:d${latest}`,
      businessId:invoice.businessId,
      invoiceId:invoice.id,
      offsetDays:latest,
      language:invoice.language,
      balanceCents:invoice.balanceCents,
      lateFeeCents:0,
      status:'PREPARED_PENDING_APPROVAL',
      requiresOwnerApproval:true,
      sendsEmail:false,
    }),
    superseded,
    reason:null,
  });
}

// Last gate right before an authorized send: state may have changed since preparation.
function revalidateBeforeSend({reminder,invoiceNow,approval}){
  if(!reminder || !invoiceNow || !approval) return {ok:false,reason:'INVALID_INPUT'};
  if(invoiceNow.businessId!==reminder.businessId || invoiceNow.id!==reminder.invoiceId) return {ok:false,reason:'FOREIGN_INVOICE'};
  if(approval.businessId!==reminder.businessId || approval.idempotencyKey!==reminder.idempotencyKey || approval.approvedByOwner!==true){
    return {ok:false,reason:'NOT_APPROVED'};
  }
  if(approval.recipientEmail!==invoiceNow.customerEmail) return {ok:false,reason:'RECIPIENT_CHANGED'};
  const why=eligibility(invoiceNow);
  if(why) return {ok:false,reason:why==='NOT_UNPAID'?'PAID_OR_UNPROVEN_SINCE':why};
  if(invoiceNow.balanceCents!==reminder.balanceCents) return {ok:false,reason:'BALANCE_CHANGED'};
  return {ok:true};
}

module.exports={DEFAULT_OFFSETS_DAYS,planReminder,revalidateBeforeSend};
