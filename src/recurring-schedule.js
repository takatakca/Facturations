'use strict';

// Pure recurring-invoice schedule rules. No database, no network, no e-mail.
// Spec: docs/SPEC_DEVIS_RECURRENCE_RAPPELS_2026-12-07.md section 2.
// A schedule only PLANS scheduled DRAFTS; it never issues or sends anything.

const MONTHS_BY_FREQUENCY=Object.freeze({MONTHLY:1,QUARTERLY:3,ANNUAL:12});
const DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const ID=/^[A-Za-z0-9_-]{1,64}$/;
const MAX_OCCURRENCES=120;

function parseDate(value){
  const m=DATE.exec(String(value));
  if(!m) throw new RangeError('Invalid date');
  const [y,mo,d]=[Number(m[1]),Number(m[2]),Number(m[3])];
  const check=new Date(Date.UTC(y,mo-1,d));
  if(check.getUTCFullYear()!==y || check.getUTCMonth()!==mo-1 || check.getUTCDate()!==d) throw new RangeError('Invalid date');
  return {y,mo,d};
}

function pad(n,w){return String(n).padStart(w,'0');}

// Occurrence n is computed from the ORIGINAL start day, clamped to the last day of
// the target month (31 Jan -> 28/29 Feb -> 31 Mar): no drift after a short month.
function occurrenceDate(startDate,frequency,n){
  const step=MONTHS_BY_FREQUENCY[frequency];
  if(!step) throw new RangeError('Unsupported frequency');
  if(!Number.isSafeInteger(n) || n<0 || n>=MAX_OCCURRENCES) throw new RangeError('Occurrence out of bounds');
  const {y,mo,d}=parseDate(startDate);
  const total=(mo-1)+step*n;
  const year=y+Math.floor(total/12);
  const month=total%12;
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return `${pad(year,4)}-${pad(month+1,2)}-${pad(Math.min(d,last),2)}`;
}

function assertTemplate(t){
  if(!t || typeof t!=='object') throw new TypeError('Template required');
  if(!ID.test(String(t.id)) || !t.businessId) throw new RangeError('Invalid template identity');
  if(!MONTHS_BY_FREQUENCY[t.frequency]) throw new RangeError('Unsupported frequency');
  parseDate(t.startDate);
  if(t.endDate!==undefined && t.endDate!==null){
    parseDate(t.endDate);
    if(t.endDate<t.startDate) throw new RangeError('End before start');
  }
}

// Occurrences due on or before `asOf` (YYYY-MM-DD), within the template bounds.
// A paused template or one without an approved snapshot plans nothing.
function dueOccurrences(template,asOf){
  assertTemplate(template);
  parseDate(asOf);
  if(template.approved!==true || template.paused===true) return [];
  const out=[];
  for(let n=0;n<MAX_OCCURRENCES;n+=1){
    const date=occurrenceDate(template.startDate,template.frequency,n);
    // A date past year 9999 sorts before many valid four-digit dates.
    if(!DATE.test(date) || date>asOf) break;
    if(template.endDate && date>template.endDate) break;
    out.push({index:n,date,idempotencyKey:`recur:${template.id}:${date}`});
  }
  return out;
}

// Plan for one period: scheduled DRAFT only. The store must refuse a duplicate key.
function planScheduledDraft(template,occurrence){
  assertTemplate(template);
  if(template.approved!==true) throw new RangeError('Template is not approved');
  const date=occurrenceDate(template.startDate,template.frequency,occurrence.index);
  if(!DATE.test(date) || date!==occurrence.date) throw new RangeError('Occurrence mismatch');
  if(template.paused===true || (template.endDate && date>template.endDate)) throw new RangeError('Inactive occurrence');
  return Object.freeze({
    idempotencyKey:`recur:${template.id}:${date}`,
    businessId:template.businessId,
    templateId:template.id,
    scheduledFor:date,
    status:'SCHEDULED_DRAFT',
    issues:false,
    sendsEmail:false,
  });
}

module.exports={MONTHS_BY_FREQUENCY,MAX_OCCURRENCES,occurrenceDate,dueOccurrences,planScheduledDraft};
