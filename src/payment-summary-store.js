'use strict';

const { withTenantTransaction } = require('./tenant-transaction');

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const STATES=new Set([
  'NO_EVIDENCE','UNPAID','PARTIALLY_PAID','PAID','OVERPAID',
  'FULLY_REFUNDED','REFUND_EXCEEDS_PAYMENTS',
]);
const SCOPES=new Set(['NONE','SYNTHETIC_ONLY','VERIFIED_PROVIDER_PRESENT']);

class PaymentSummaryError extends Error{
  constructor(code,statusCode=422){
    super(code);
    this.name='PaymentSummaryError';
    this.code=code;
    this.statusCode=statusCode;
  }
}
function uuid(value,code){
  if(typeof value!=='string' || !UUID.test(value)) throw new PaymentSummaryError(code);
  return value.toLowerCase();
}
function safeInt(value,code){
  const n=Number(value);
  if(!Number.isSafeInteger(n)) throw new PaymentSummaryError(code,503);
  return n;
}
function resultOf(row){
  if(!row || !STATES.has(row.financial_state) || !SCOPES.has(row.proof_scope)){
    throw new PaymentSummaryError('PAYMENT_SUMMARY_STORAGE_INVALID',503);
  }
  return Object.freeze({
    issuedInvoiceId:row.issued_invoice_id,
    invoiceTotalCents:safeInt(row.invoice_total_cents,'INVALID_INVOICE_TOTAL'),
    paidCents:safeInt(row.paid_cents,'INVALID_PAID_TOTAL'),
    refundedCents:safeInt(row.refunded_cents,'INVALID_REFUND_TOTAL'),
    netPaidCents:safeInt(row.net_paid_cents,'INVALID_NET_PAID_TOTAL'),
    balanceCents:safeInt(row.balance_cents,'INVALID_BALANCE_TOTAL'),
    evidenceCount:Number(row.evidence_count),
    hasPaymentEvidence:row.has_payment_evidence===true,
    hasRefundEvidence:row.has_refund_evidence===true,
    hasVerifiedProviderEvidence:row.has_verified_provider_evidence===true,
    financialState:row.financial_state,
    proofScope:row.proof_scope,
    firstEvidenceAt:row.first_evidence_at instanceof Date
      ? row.first_evidence_at.toISOString() : (row.first_evidence_at||null),
    lastEvidenceAt:row.last_evidence_at instanceof Date
      ? row.last_evidence_at.toISOString() : (row.last_evidence_at||null),
    externallyVerified:row.proof_scope==='VERIFIED_PROVIDER_PRESENT',
  });
}

function createPaymentSummaryStore({pool,businessId}={}){
  if(!pool || typeof pool.connect!=='function' || typeof pool.query!=='function') throw new TypeError('Dedicated PostgreSQL pool required');
  if(typeof businessId!=='string' || !businessId.trim() || businessId.trim().length>200){
    throw new TypeError('Dedicated business ID required');
  }
  const tenant=businessId.trim();

  async function readSummary(input,liveCheckout){
    if(!input || typeof input!=='object' || Array.isArray(input) ||
       Object.keys(input).join(',')!=='issuedInvoiceId'){
      throw new PaymentSummaryError('INVALID_PAYMENT_SUMMARY_LOOKUP');
    }
    const issuedInvoiceId=uuid(input.issuedInvoiceId,'INVALID_ISSUED_INVOICE_ID');
    const found=await withTenantTransaction(pool,tenant,client=>client.query(
      // A verified event can coexist with synthetic or incomplete-provenance rows.
      // Fail closed on NULL as well as false; use the same SQL snapshot as the
      // balance, without changing ordinary reports.
      liveCheckout
        ? `SELECT s.* FROM facturations_payment_evidence_summary AS s
            WHERE s.business_id=$1 AND s.issued_invoice_id=$2
              AND NOT EXISTS (
                SELECT 1 FROM facturations_payment_evidence AS e
                WHERE e.business_id=$1 AND e.issued_invoice_id=$2
                  AND (
                    e.source_mode = 'VERIFIED_PROVIDER_WEBHOOK'
                    AND e.provider_key = 'STRIPE'
                    AND e.verification_scheme = 'STRIPE_SIGNATURE_V1'
                    AND e.webhook_body_sha256 ~ '^[a-f0-9]{64}$'
                  ) IS NOT TRUE
              )`
        : `SELECT * FROM facturations_payment_evidence_summary
            WHERE business_id=$1 AND issued_invoice_id=$2`,
      [tenant,issuedInvoiceId]
    ));
    if(!found.rows.length) throw new PaymentSummaryError('PAYMENT_SUMMARY_NOT_FOUND',404);
    return resultOf(found.rows[0]);
  }

  return Object.freeze({
    getByIssuedInvoice:input=>readSummary(input,false),
    getForLiveCheckout:input=>readSummary(input,true),
  });
}

module.exports={createPaymentSummaryStore,PaymentSummaryError};
