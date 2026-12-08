'use strict';

// Pure quote (devis) lifecycle rules. No database, no network, no e-mail.
// Spec: docs/SPEC_DEVIS_RECURRENCE_RAPPELS_2026-12-07.md section 1.
// A conversion only PLANS a draft invoice input; it never issues or sends.

const {verifyPersistedDraftSnapshot}=require('./draft-snapshot-integrity');

const STATES=Object.freeze([
  'DRAFT','INTERNALLY_APPROVED','ISSUED_AS_QUOTE','ACCEPTED','REFUSED','EXPIRED','CONVERTED',
]);

// Append-only: no transition leads back to an earlier state.
const TRANSITIONS=Object.freeze({
  DRAFT:Object.freeze(['INTERNALLY_APPROVED']),
  INTERNALLY_APPROVED:Object.freeze(['ISSUED_AS_QUOTE']),
  ISSUED_AS_QUOTE:Object.freeze(['ACCEPTED','REFUSED','EXPIRED']),
  ACCEPTED:Object.freeze(['CONVERTED']),
  REFUSED:Object.freeze([]),
  EXPIRED:Object.freeze([]),
  CONVERTED:Object.freeze([]),
});

const ID=/^[A-Za-z0-9_-]{1,64}$/;

function assertTransition(from,to){
  if(!STATES.includes(from) || !STATES.includes(to)) throw new RangeError('Unknown quote state');
  if(!TRANSITIONS[from].includes(to)) throw new RangeError(`Illegal quote transition ${from} -> ${to}`);
  return to;
}

function deny(reason){return {ok:false,reason};}

// Customer acceptance: only for the authenticated customer of the same business,
// on the current (not superseded) revision, before expiry, with an intact snapshot.
function checkAcceptance({quote,session,now}){
  if(!quote || typeof quote!=='object' || !session || typeof session!=='object') return deny('INVALID_INPUT');
  if(!(now instanceof Date) || Number.isNaN(now.getTime())) return deny('INVALID_INPUT');
  if(!session.businessId || !session.customerId) return deny('NO_VERIFIED_IDENTITY');
  if(session.businessId!==quote.businessId || session.customerId!==quote.customerId) return deny('FOREIGN_QUOTE');
  if(quote.state!=='ISSUED_AS_QUOTE') return deny('NOT_ACCEPTABLE_STATE');
  if(quote.supersededByRevision!==undefined && quote.supersededByRevision!==null) return deny('SUPERSEDED_REVISION');
  const expires=new Date(quote.expiresAt);
  if(Number.isNaN(expires.getTime()) || expires.getTime()<=now.getTime()) return deny('EXPIRED');
  if(!verifyPersistedDraftSnapshot(quote.snapshot,quote.snapshotHash)) return deny('SNAPSHOT_INTEGRITY');
  return {ok:true,acceptedSnapshotHash:quote.snapshotHash};
}

// Conversion: accepted quote -> input for a DRAFT invoice. One key per quote revision,
// so a second conversion of the same revision is detectable and refused by the store.
function planConversion(quote){
  if(!quote || typeof quote!=='object') throw new TypeError('Quote required');
  if(quote.state!=='ACCEPTED') throw new RangeError('Only an accepted quote can be converted');
  if(!ID.test(String(quote.id)) || !Number.isSafeInteger(quote.revision) || quote.revision<1){
    throw new RangeError('Invalid quote identity');
  }
  if(!verifyPersistedDraftSnapshot(quote.snapshot,quote.snapshotHash)) throw new RangeError('Quote snapshot integrity failure');
  const s=quote.snapshot;
  return Object.freeze({
    idempotencyKey:`quote:${quote.id}:rev:${quote.revision}`,
    businessId:quote.businessId,
    customerId:quote.customerId,
    sourceSnapshotHash:quote.snapshotHash,
    draftInput:{
      currency:s.currency,
      customer:{name:s.customer.name,email:s.customer.email,address:s.customer.address},
      invoiceDate:s.invoiceDate,
      dueDate:s.dueDate,
      notes:s.notes,
      lines:s.lines.map(l=>({
        description:l.description,quantity:l.quantity,unitPriceCents:l.unitPriceCents,
        discountCents:l.discountCents,taxable:l.taxable,
      })),
      taxes:s.taxes.map(t=>({code:t.code,label:t.label,rateMilliPercent:t.rateMilliPercent})),
    },
    issues:false,
    sendsEmail:false,
  });
}

module.exports={STATES,TRANSITIONS,assertTransition,checkAcceptance,planConversion};
