'use strict';

// Pure expense-draft rules for receipts (issue #187). No database, no network, no OCR,
// no ledger write, no payment. An expense is only a DRAFT awaiting human review: nothing
// extracted by OCR is ever booked automatically, and a bank line is never merged with a
// receipt on the amount alone. Tax amounts are what the vendor charged: TPS 5 % and TVQ
// 9,975 % only; a gap against the legal rate is a WARNING for the reviewer, not a rule.

const TAX_RATES_MILLI=Object.freeze({TPS:5000,TVQ:9975});
const SOURCES=Object.freeze(['MANUAL_ENTRY','OCR_SUGGESTION']);
const FINGERPRINT=/^[a-f0-9]{64}$/;
const DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_VENDOR=120;
const MAX_CENTS=100_000_000_00; // 100 M CAD, a sanity bound
const DAY_MS=24*60*60*1000;

class ExpenseDraftError extends Error{
  constructor(code){super(code);this.name='ExpenseDraftError';this.code=code;}
}
const fail=code=>{throw new ExpenseDraftError(code);};

function dayNumber(value){
  const m=DATE.exec(String(value));
  if(!m) fail('INVALID_DATE');
  const [y,mo,d]=[Number(m[1]),Number(m[2]),Number(m[3])];
  const t=Date.UTC(y,mo-1,d);
  const c=new Date(t);
  if(c.getUTCFullYear()!==y || c.getUTCMonth()!==mo-1 || c.getUTCDate()!==d) fail('INVALID_DATE');
  return t/DAY_MS;
}

function cents(value,code){
  if(!Number.isSafeInteger(value) || value<0 || value>MAX_CENTS) fail(code);
  return value;
}

function normalizeVendor(value){
  if(typeof value!=='string') fail('INVALID_VENDOR');
  const v=value.normalize('NFC').trim().replace(/\s+/g,' ');
  if(v.length<1 || v.length>MAX_VENDOR || /[\u0000-\u001f\u007f]/.test(v)) fail('INVALID_VENDOR');
  return v;
}

const vendorKey=v=>v.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

function buildExpenseDraft({businessId,receiptFingerprint,source,fields}){
  if(typeof businessId!=='string' || !businessId || businessId.length>200) fail('INVALID_BUSINESS_SCOPE');
  if(typeof receiptFingerprint!=='string' || !FINGERPRINT.test(receiptFingerprint)) fail('INVALID_RECEIPT_REFERENCE');
  if(!SOURCES.includes(source)) fail('INVALID_SOURCE');
  if(!fields || typeof fields!=='object') fail('INVALID_FIELDS');
  const date=fields.date; dayNumber(date);
  const vendor=normalizeVendor(fields.vendor);
  if(fields.currency!=='CAD') fail('UNSUPPORTED_CURRENCY');
  const subtotalCents=cents(fields.subtotalCents,'INVALID_SUBTOTAL');
  const totalCents=cents(fields.totalCents,'INVALID_TOTAL');
  const taxes=Array.isArray(fields.taxes)?fields.taxes:fail('INVALID_TAXES');
  if(taxes.length>2) fail('INVALID_TAXES');
  const seen=new Set();
  let taxSum=0;
  const warnings=[];
  const outTaxes=taxes.map(t=>{
    if(!t || !Object.hasOwn(TAX_RATES_MILLI,t.code) || seen.has(t.code)) fail('INVALID_TAXES');
    seen.add(t.code);
    const c=cents(t.cents,'INVALID_TAX_AMOUNT');
    taxSum+=c;
    const expected=Math.round(subtotalCents*TAX_RATES_MILLI[t.code]/100000);
    if(Math.abs(c-expected)>2) warnings.push(`TAX_GAP_${t.code}`);
    return Object.freeze({code:t.code,cents:c});
  });
  if(subtotalCents+taxSum!==totalCents) fail('TOTAL_MISMATCH');
  return Object.freeze({
    businessId,receiptFingerprint,source,date,vendor,currency:'CAD',
    subtotalCents,taxes:Object.freeze(outTaxes),totalCents,
    warnings:Object.freeze(warnings),
    status:'DRAFT_PENDING_REVIEW',
    booked:false,
    ledgerEntry:null,
  });
}

// Review: OWNER of the same business confirms every field explicitly. An OCR-sourced draft
// needs the same confirmation (no implicit trust). The result is NOT a ledger entry.
function approveExpenseDraft({draft,reviewer,confirmation}){
  if(!draft || !reviewer || !confirmation) return {ok:false,reason:'INVALID_INPUT'};
  if(draft.status!=='DRAFT_PENDING_REVIEW') return {ok:false,reason:'NOT_PENDING'};
  if(reviewer.businessId!==draft.businessId) return {ok:false,reason:'FOREIGN_BUSINESS'};
  if(reviewer.role!=='OWNER') return {ok:false,reason:'OWNER_REQUIRED'};
  const need=['date','vendor','subtotalCents','taxes','totalCents'];
  if(confirmation.confirmedFields===undefined || need.some(f=>!confirmation.confirmedFields.includes(f))) return {ok:false,reason:'FIELDS_NOT_CONFIRMED'};
  if(draft.warnings.length>0 && confirmation.acknowledgedWarnings!==true) return {ok:false,reason:'WARNINGS_NOT_ACKNOWLEDGED'};
  return {ok:true,next:Object.freeze({...draft,status:'APPROVED_FOR_BOOKING_REVIEW',booked:false,ledgerEntry:null})};
}

// Duplicates stay inside one business. Same receipt file = hard; same vendor+date+total = soft.
function findDuplicates(existing,candidate){
  const out=[];
  for(const e of existing){
    if(e.businessId!==candidate.businessId) continue;
    if(e.receiptFingerprint===candidate.receiptFingerprint) out.push({kind:'SAME_RECEIPT_FILE',hard:true,of:e});
    else if(e.date===candidate.date && e.totalCents===candidate.totalCents && vendorKey(e.vendor)===vendorKey(candidate.vendor)){
      out.push({kind:'SAME_VENDOR_DATE_TOTAL',hard:false,of:e});
    }
  }
  return out;
}

// Bank matching: NEVER on the amount alone. Needs equal amount, date within 5 days and a
// shared vendor word; the result is only a suggestion that a human must confirm.
function suggestBankMatch({businessId,bankLine,expense}){
  if(!bankLine || !expense || bankLine.businessId!==businessId || expense.businessId!==businessId) return {suggest:false,reason:'FOREIGN_OR_INVALID'};
  if(bankLine.amountCents!==expense.totalCents) return {suggest:false,reason:'AMOUNT_DIFFERS'};
  let gap;
  try{gap=Math.abs(dayNumber(bankLine.date)-dayNumber(expense.date));}catch{return {suggest:false,reason:'INVALID_DATE'};}
  if(gap>5) return {suggest:false,reason:'DATE_TOO_FAR'};
  const words=new Set(vendorKey(expense.vendor).split(' ').filter(w=>w.length>=3));
  const shared=String(bankLine.description||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().split(/[^a-z0-9]+/).some(w=>words.has(w));
  if(!shared) return {suggest:false,reason:'NO_VENDOR_EVIDENCE'};
  return {suggest:true,requiresHumanConfirmation:true,merged:false};
}

module.exports={ExpenseDraftError,buildExpenseDraft,approveExpenseDraft,findDuplicates,suggestBankMatch};
