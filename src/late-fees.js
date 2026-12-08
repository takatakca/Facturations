'use strict';

// Pure late-fee (intérêts de retard) rules for issued invoices. No database, no
// network, no e-mail, no PDF, no ledger write. A fee is only COMPUTED here; putting
// it on a real invoice, adding it to a reminder or sending anything stays behind
// OWNER approval and Matt's explicit "oui" for each item.
//
// Owner decision 2026-12-08 (Matt): "on a des frais de retard, et on charge les
// frais qu'on a droit selon la loi — le maximum qu'on peut avec la loi du Québec."
// Legal framing (general information, NOT legal advice):
//  - No agreed rate: the legal rate, 5.000 % per year (federal Interest Act, s. 3;
//    Civil Code of Québec, art. 1617). Interest runs only from default (CCQ
//    art. 1594-1595, 1617): the caller supplies `overdueFrom` — the date the debtor
//    is in default (due date where the contract makes default automatic, otherwise
//    the mise en demeure date). This module never infers that date.
//  - Agreed rate: only where the rate was agreed IN WRITING (contract / signed
//    quote) stating the ANNUAL rate expressly (Interest Act, s. 4). A mention on
//    the invoice alone is not an agreement: a rate above the legal rate without
//    that written agreement is refused, never silently capped.
//  - Hard cap: 35.000 % APR (Criminal Code, s. 347, in force 2025-01-01; "interest"
//    there includes every fee, fine or penalty charged). Any agreed rate above it
//    is refused. The 48 % commercial exemption (borrower not a natural person,
//    business purpose, credit of $10,001-$500,000; Criminal Interest Rate
//    Regulations, SOR/2024-114) is NOT applied automatically: it needs a verified
//    per-borrower determination by a human / legal review, so this module caps at
//    35 % until that determination is recorded.
//  - No flat late fee: a fixed penalty is a penal clause (CCQ art. 1622-1623,
//    reducible by the court) and is refused here. Only simple interest on the
//    unpaid balance, in integer cents.
//  - Additional indemnity (CCQ art. 1619) is judicial and depends on the State-debt
//    rate for the quarter; it is never computed or added here.
//  - Interest is SIMPLE (no compounding):
//    interestCents = round(principalCents * rateMilliPercent * days / (100000 * 365))
//    computed with BigInt, never with floats.

const LEGAL_RATE_MILLI_PERCENT=5000; // 5.000 % / year
const CRIMINAL_CAP_MILLI_PERCENT=35000; // 35.000 % APR, Criminal Code s. 347
const LANGUAGES=Object.freeze(['fr','en','es']);
const DATE=/^(\d{4})-(\d{2})-(\d{2})$/;
const ID=/^[A-Za-z0-9_-]{1,64}$/;
const DAY_MS=24*60*60*1000;
const MAX_PRINCIPAL_CENTS=100_000_000_00; // 100 M CAD, a sanity bound
const MAX_DAYS=3650; // 10 years, a sanity bound; prescription (CCQ art. 2925) is 3 years

class LateFeeError extends Error{
  constructor(code){super(code);this.name='LateFeeError';this.code=code;}
}
const fail=code=>{throw new LateFeeError(code);};

function dayNumber(value){
  const m=DATE.exec(String(value));
  if(!m) fail('INVALID_DATE');
  const [y,mo,d]=[Number(m[1]),Number(m[2]),Number(m[3])];
  const t=Date.UTC(y,mo-1,d);
  const c=new Date(t);
  if(c.getUTCFullYear()!==y || c.getUTCMonth()!==mo-1 || c.getUTCDate()!==d) fail('INVALID_DATE');
  return t/DAY_MS;
}

// rateMilliPercent is an integer in milli-percent: 5000 = 5.000 %.
function formatRate(milli,language){
  const whole=Math.trunc(milli/1000);
  const frac=milli%1000;
  if(frac===0) return language==='en'?`${whole}%`:`${whole} %`;
  const dec=String(frac).padStart(3,'0').replace(/0+$/,'');
  return language==='en'?`${whole}.${dec}%`:`${whole},${dec} %`;
}

const NOTICES={
  fr:{
    LEGAL_RATE:rate=>`Tout montant impayé après l'échéance porte intérêt au taux légal annuel de ${rate} (Loi sur l'intérêt, art. 3 ; Code civil du Québec, art. 1617), calculé quotidiennement sur le solde impayé à compter de la date à laquelle le débiteur est en demeure. Aucun frais fixe de retard n'est facturé. Information générale, non un avis juridique.`,
    AGREED_RATE:rate=>`Tout montant impayé après l'échéance porte intérêt au taux annuel convenu de ${rate} (convenu par écrit ; Loi sur l'intérêt, art. 4 ; Code civil du Québec, art. 1617), calculé quotidiennement sur le solde impayé à compter de la date à laquelle le débiteur est en demeure. Aucun frais fixe de retard n'est facturé. Information générale, non un avis juridique.`,
  },
  en:{
    LEGAL_RATE:rate=>`Any amount unpaid after the due date bears interest at the legal annual rate of ${rate} (Interest Act, s. 3; Civil Code of Québec, art. 1617), calculated daily on the unpaid balance from the date the debtor is in default. No fixed late fee is charged. General information, not legal advice.`,
    AGREED_RATE:rate=>`Any amount unpaid after the due date bears interest at the agreed annual rate of ${rate} (agreed in writing; Interest Act, s. 4; Civil Code of Québec, art. 1617), calculated daily on the unpaid balance from the date the debtor is in default. No fixed late fee is charged. General information, not legal advice.`,
  },
  es:{
    LEGAL_RATE:rate=>`Todo importe impagado después del vencimiento devenga intereses a la tasa legal anual del ${rate} (Ley sobre el interés, art. 3; Código Civil de Quebec, art. 1617), calculados diariamente sobre el saldo impagado desde la fecha en que el deudor incurre en mora. No se cobra ningún cargo fijo por mora. Información general, no asesoramiento jurídico.`,
    AGREED_RATE:rate=>`Todo importe impagado después del vencimiento devenga intereses a la tasa anual convenida del ${rate} (convenida por escrito; Ley sobre el interés, art. 4; Código Civil de Quebec, art. 1617), calculados diariamente sobre el saldo impagado desde la fecha en que el deudor incurre en mora. No se cobra ningún cargo fijo por mora. Información general, no asesoramiento jurídico.`,
  },
};

// The exact legal mention for an invoice, in the customer's language. It states
// the rate that actually applies; it never invents an agreement.
function lateFeeNotice({language='fr',annualRateMilliPercent=LEGAL_RATE_MILLI_PERCENT,rateBasis='LEGAL_RATE'}={}){
  if(!LANGUAGES.includes(language)) fail('UNKNOWN_LANGUAGE');
  if(!Number.isSafeInteger(annualRateMilliPercent) || annualRateMilliPercent<0 || annualRateMilliPercent>CRIMINAL_CAP_MILLI_PERCENT) fail('INVALID_RATE');
  if(!Object.hasOwn(NOTICES[language],rateBasis)) fail('INVALID_RATE_BASIS');
  if(rateBasis==='LEGAL_RATE' && annualRateMilliPercent!==LEGAL_RATE_MILLI_PERCENT) fail('INVALID_RATE');
  return Object.freeze({language,annualRateMilliPercent,rateBasis,text:NOTICES[language][rateBasis](formatRate(annualRateMilliPercent,language))});
}

// Compute (never charge) simple late interest on an unpaid balance.
// otherChargesCents: any other charge on the same debt, counted toward the
// Criminal Code s. 347 cap exactly as the Code counts it.
function computeLateFee({businessId,invoiceId,principalCents,overdueFrom,asOf,agreedAnnualRateMilliPercent,agreedInWriting=false,otherChargesCents=0}){
  if(typeof businessId!=='string' || !businessId || businessId.length>200) fail('INVALID_BUSINESS_SCOPE');
  if(typeof invoiceId!=='string' || !ID.test(invoiceId)) fail('INVALID_INVOICE');
  if(!Number.isSafeInteger(principalCents) || principalCents<=0 || principalCents>MAX_PRINCIPAL_CENTS) fail('INVALID_PRINCIPAL');
  if(!Number.isSafeInteger(otherChargesCents) || otherChargesCents<0 || otherChargesCents>MAX_PRINCIPAL_CENTS) fail('INVALID_OTHER_CHARGES');
  const start=dayNumber(overdueFrom);
  const end=dayNumber(asOf);
  const days=end-start;
  if(days<0) fail('INVALID_DATES');
  if(days>MAX_DAYS) fail('OVERDUE_TOO_LONG');
  let rateBasis;
  let rate;
  if(agreedAnnualRateMilliPercent===undefined || agreedAnnualRateMilliPercent===null){
    rateBasis='LEGAL_RATE';
    rate=LEGAL_RATE_MILLI_PERCENT;
  }else{
    if(!Number.isSafeInteger(agreedAnnualRateMilliPercent) || agreedAnnualRateMilliPercent<0) fail('INVALID_RATE');
    if(!agreedInWriting) fail('AGREEMENT_REQUIRED');
    if(agreedAnnualRateMilliPercent>CRIMINAL_CAP_MILLI_PERCENT) fail('RATE_ABOVE_CRIMINAL_CAP');
    rateBasis='AGREED_RATE';
    rate=agreedAnnualRateMilliPercent;
  }
  // Integer cents, half-up, with BigInt: no floats anywhere.
  const numerator=BigInt(principalCents)*BigInt(rate)*BigInt(days);
  const denominator=100000n*365n;
  const interestCents=Number((numerator+denominator/2n)/denominator);
  const totalChargesCents=interestCents+otherChargesCents;
  // The cap counts every charge: the same period at 35 % APR is the ceiling.
  const capNumerator=BigInt(principalCents)*BigInt(CRIMINAL_CAP_MILLI_PERCENT)*BigInt(days);
  const capCents=Number((capNumerator+denominator/2n)/denominator);
  if(totalChargesCents>capCents) fail('TOTAL_ABOVE_CRIMINAL_CAP');
  return Object.freeze({
    businessId,invoiceId,principalCents,overdueFrom,asOf,overdueDays:days,
    annualRateMilliPercent:rate,rateBasis,interestCents,otherChargesCents,totalChargesCents,
    status:'COMPUTED_NOT_CHARGED',
    charged:false,
    requiresOwnerApproval:true,
    additionalIndemnityCents:null,
    additionalIndemnityNote:'CCQ_1619_JUDICIAL_ONLY',
  });
}

module.exports={LateFeeError,LEGAL_RATE_MILLI_PERCENT,CRIMINAL_CAP_MILLI_PERCENT,computeLateFee,lateFeeNotice};
