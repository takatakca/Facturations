'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

const {createStaffAuthStore}=require('../src/staff-auth-store');
const {createStaffInvitationStore}=require('../src/staff-invitation-store');
const {createDraftStore}=require('../src/draft-store');
const {createDraftApprovalStore}=require('../src/draft-approval-store');
const {createIssuanceAuthorizationStore}=require('../src/issuance-authorization-store');
const {createProviderIssuanceAttemptStore}=require('../src/provider-issuance-attempt-store');
const {createProviderIssuanceExecutor}=require('../src/provider-issuance-executor');
const {createIssuedInvoiceRegistry}=require('../src/issued-invoice-registry');
const {
  createPaymentEvidenceStore,
  PaymentEvidenceError,
}=require('../src/payment-evidence-store');
const {createPaymentSummaryStore,PaymentSummaryError}=require('../src/payment-summary-store');
const {buildWaveIssuancePreflight}=require('../src/wave-issuance-preflight');

const DATABASE=process.env.FACTURATIONS_TEST_DATABASE_URL;

async function createIssuedInvoice({pool,businessId}){
  const password='synthetic-payment-password-2026!';
  const auth=createStaffAuthStore({pool,businessId});
  const invitations=createStaffInvitationStore({pool,businessId});
  const drafts=createDraftStore({pool,businessId});
  const approvals=createDraftApprovalStore({pool,businessId});
  const authorizations=createIssuanceAuthorizationStore({pool,businessId});
  const attempts=createProviderIssuanceAttemptStore({pool,businessId});
  const registry=createIssuedInvoiceRegistry({pool,businessId});

  const owner=await auth.createPendingStaff({
    email:'payment-owner-'+crypto.randomUUID()+'@example.test',
    password,
    role:'OWNER',
  });
  const invitation=await invitations.issueInvitation({staffId:owner.id});
  await invitations.redeemInvitation({token:invitation.token,password});
  const session=await auth.authenticate({email:owner.email,password});
  const customerEmail='payment-client-'+crypto.randomUUID()+'@example.test';

  const draft=await drafts.createDraft({
    currency:'CAD',
    customer:{name:'Synthetic Payment Customer',email:customerEmail,address:'123 Example Street'},
    invoiceDate:'2026-09-26',
    dueDate:'2026-10-26',
    notes:'Synthetic payment evidence fixture',
    lines:[{description:'Synthetic service',quantity:1,unitPriceCents:10000,discountCents:0,taxable:false}],
    taxes:[],
  },'payment_'+crypto.randomBytes(16).toString('hex'));

  await approvals.approveDraft({
    confirmation:'APPROVE_DRAFT_ONLY',
    draftId:draft.id,
    ownerId:owner.id,
    sessionToken:session.token,
    expectedTotalCents:10000,
    expectedCustomerEmail:customerEmail,
  });

  const authorization=await authorizations.authorize({
    confirmation:'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
    draftId:draft.id,
    ownerId:owner.id,
    sessionToken:session.token,
    expectedTotalCents:10000,
    expectedCustomerEmail:customerEmail,
    provider:'WAVE',
  });

  const payload=buildWaveIssuancePreflight({
    businessId:'wave-business-payment',
    customerId:'wave-customer-payment',
    productIds:['wave-product-payment'],
    salesTaxes:{},
    snapshot:draft.preview,
  });
  const prepared=await attempts.prepare({
    authorizationId:authorization.id,
    providerPlanHash:payload.providerPlanHash,
  });
  const executor=createProviderIssuanceExecutor({
    attemptStore:attempts,
    adapter:{async createInvoice(){
      return {
        status:'CONFIRMED',
        providerInvoiceId:'wave-payment-'+crypto.randomUUID(),
        providerInvoiceNumber:'PAY-'+crypto.randomUUID().slice(0,8),
      };
    }},
  });
  const confirmed=await executor.execute({attemptId:prepared.id,payload});
  return registry.materialize({attemptId:confirmed.id});
}

test('payment evidence ledger is synthetic-only, idempotent, tenant-scoped and append-only',{
  skip:!DATABASE,
},async()=>{
  const url=new URL(DATABASE);
  assert.ok(['127.0.0.1','localhost'].includes(url.hostname));
  assert.equal(url.pathname,'/facturations_test');
  assert.equal(process.env.FACTURATIONS_DATABASE_URL,undefined);

  const {Pool}=require('pg');
  const pool=new Pool({connectionString:DATABASE});
  const businessId='payment-ledger-'+crypto.randomUUID();
  try{
    const issued=await createIssuedInvoice({pool,businessId});
    const store=createPaymentEvidenceStore({
      pool,businessId,providerKey:'SYNTHETIC_PROCESSOR',
    });
    const summaryStore=createPaymentSummaryStore({pool,businessId});
    const emptySummary=await summaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.deepEqual({
      invoiceTotalCents:emptySummary.invoiceTotalCents,
      paidCents:emptySummary.paidCents,
      refundedCents:emptySummary.refundedCents,
      netPaidCents:emptySummary.netPaidCents,
      balanceCents:emptySummary.balanceCents,
      evidenceCount:emptySummary.evidenceCount,
      financialState:emptySummary.financialState,
      proofScope:emptySummary.proofScope,
      externallyVerified:emptySummary.externallyVerified,
    },{
      invoiceTotalCents:10000,paidCents:0,refundedCents:0,netPaidCents:0,
      balanceCents:10000,evidenceCount:0,financialState:'NO_EVIDENCE',
      proofScope:'NONE',externallyVerified:false,
    });
    assert.equal(typeof store.ingestVerifiedWebhook,'undefined');

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_payment_evidence
           (business_id,issued_invoice_id,provider_key,provider_event_id,
            provider_transaction_id,event_type,amount_cents,currency,occurred_at,
            source_mode,evidence_hash)
         VALUES ($1,$2,'SYNTHETIC_PROCESSOR',$3,$4,'PAYMENT_RECEIVED',123,'CAD',$5,
                 'SYNTHETIC_TEST',$6)`,
        [
          businessId,
          issued.id,
          'evt-direct-forged-hash-' + crypto.randomUUID(),
          'txn-direct-forged-hash-' + crypto.randomUUID(),
          '2026-09-26T15:58:00.000Z',
          crypto.randomBytes(32).toString('hex'),
        ]
      ),
      error=>error && error.code==='23514',
      'direct payment evidence insert with forged evidence_hash must fail in PostgreSQL'
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_payment_evidence
           (business_id,issued_invoice_id,provider_key,provider_event_id,
            provider_transaction_id,event_type,amount_cents,currency,occurred_at,
            source_mode,evidence_hash)
         VALUES ($1,$2,'SYNTHETIC_PROCESSOR',$3,$4,'PAYMENT_RECEIVED',1,'CAD',$5,
                 'VERIFIED_PROVIDER_WEBHOOK',$6)`,
        [
          businessId,
          issued.id,
          'evt-direct-verified-'+crypto.randomUUID(),
          'txn-direct-verified-'+crypto.randomUUID(),
          '2026-09-26T15:59:00.000Z',
          'a'.repeat(64),
        ]
      ),
      error=>error && error.code==='23514'
    );

    const event={
      providerKey:'SYNTHETIC_PROCESSOR',
      eventId:'evt-'+crypto.randomUUID(),
      providerTransactionId:'txn-'+crypto.randomUUID(),
      eventType:'PAYMENT_RECEIVED',
      amountCents:4000,
      currency:'CAD',
      occurredAt:'2026-09-26T16:00:00.000Z',
    };
    const payment=await store.ingestSynthetic({issuedInvoiceId:issued.id,event});
    assert.equal(payment.issuedInvoiceId,issued.id);
    assert.equal(payment.eventType,'PAYMENT_RECEIVED');
    assert.equal(payment.amountCents,4000);
    assert.equal(payment.currency,'CAD');
    assert.equal(payment.sourceMode,'SYNTHETIC_TEST');
    assert.equal(payment.relatedPaymentEvidenceId,null);
    assert.equal(payment.externallyVerified,false);
    assert.match(payment.evidenceHash,/^[a-f0-9]{64}$/);

    const retry=await store.ingestSynthetic({issuedInvoiceId:issued.id,event});
    assert.equal(retry.id,payment.id);
    assert.equal(retry.evidenceHash,payment.evidenceHash);

    await assert.rejects(
      store.ingestSynthetic({
        issuedInvoiceId:issued.id,
        event:{
          ...event,
          eventId:'evt-'+crypto.randomUUID(),
        },
      }),
      error=>error instanceof PaymentEvidenceError &&
        error.code==='PAYMENT_TRANSACTION_REUSE_CONFLICT' &&
        error.statusCode===409
    );
    const afterTransactionReuse=await summaryStore.getByIssuedInvoice({
      issuedInvoiceId:issued.id,
    });
    assert.equal(afterTransactionReuse.paidCents,4000);
    assert.equal(afterTransactionReuse.evidenceCount,1);

    await assert.rejects(
      store.ingestSynthetic({
        issuedInvoiceId:issued.id,
        event:{...event,amountCents:5000},
      }),
      error=>error instanceof PaymentEvidenceError &&
        error.code==='PAYMENT_EVIDENCE_EVENT_CONFLICT' &&
        error.statusCode===409
    );

    const refundEvent={
      providerKey:'SYNTHETIC_PROCESSOR',
      eventId:'evt-'+crypto.randomUUID(),
      providerTransactionId:'refund-'+crypto.randomUUID(),
      relatedProviderTransactionId:event.providerTransactionId,
      eventType:'REFUND_ISSUED',
      amountCents:1000,
      currency:'CAD',
      occurredAt:'2026-09-26T16:05:00.000Z',
    };
    await assert.rejects(
      store.ingestSynthetic({
        issuedInvoiceId:issued.id,
        event:{
          providerKey:'SYNTHETIC_PROCESSOR',
          eventId:'evt-'+crypto.randomUUID(),
          providerTransactionId:'refund-'+crypto.randomUUID(),
          relatedProviderTransactionId:'txn-missing-'+crypto.randomUUID(),
          eventType:'REFUND_ISSUED',
          amountCents:1000,
          currency:'CAD',
          occurredAt:'2026-09-26T16:04:00.000Z',
        },
      }),
      error=>error instanceof PaymentEvidenceError &&
        error.code==='REFUND_PAYMENT_EVIDENCE_REQUIRED' &&
        error.statusCode===409
    );

    const afterPayment=await summaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.equal(afterPayment.paidCents,4000);
    assert.equal(afterPayment.refundedCents,0);
    assert.equal(afterPayment.netPaidCents,4000);
    assert.equal(afterPayment.balanceCents,6000);
    assert.equal(afterPayment.financialState,'PARTIALLY_PAID');
    assert.equal(afterPayment.proofScope,'SYNTHETIC_ONLY');

    const refund=await store.ingestSynthetic({issuedInvoiceId:issued.id,event:refundEvent});
    assert.equal(refund.eventType,'REFUND_ISSUED');
    assert.equal(refund.relatedPaymentEvidenceId,payment.id);

    const afterRefund=await summaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.equal(afterRefund.paidCents,4000);
    assert.equal(afterRefund.refundedCents,1000);
    assert.equal(afterRefund.netPaidCents,3000);
    assert.equal(afterRefund.balanceCents,7000);
    assert.equal(afterRefund.financialState,'PARTIALLY_PAID');
    assert.equal(afterRefund.hasPaymentEvidence,true);
    assert.equal(afterRefund.hasRefundEvidence,true);
    assert.equal(afterRefund.hasVerifiedProviderEvidence,false);
    assert.equal(afterRefund.proofScope,'SYNTHETIC_ONLY');

    await store.ingestSynthetic({
      issuedInvoiceId:issued.id,
      event:{
        providerKey:'SYNTHETIC_PROCESSOR',
        eventId:'evt-'+crypto.randomUUID(),
        providerTransactionId:'txn-'+crypto.randomUUID(),
        eventType:'PAYMENT_RECEIVED',
        amountCents:7000,
        currency:'CAD',
        occurredAt:'2026-09-26T16:10:00.000Z',
      },
    });
    const paidSummary=await summaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.equal(paidSummary.netPaidCents,10000);
    assert.equal(paidSummary.balanceCents,0);
    assert.equal(paidSummary.financialState,'PAID');

    await store.ingestSynthetic({
      issuedInvoiceId:issued.id,
      event:{
        providerKey:'SYNTHETIC_PROCESSOR',
        eventId:'evt-'+crypto.randomUUID(),
        providerTransactionId:'txn-'+crypto.randomUUID(),
        eventType:'PAYMENT_RECEIVED',
        amountCents:1,
        currency:'CAD',
        occurredAt:'2026-09-26T16:11:00.000Z',
      },
    });
    const overpaidSummary=await summaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.equal(overpaidSummary.financialState,'OVERPAID');
    assert.equal(overpaidSummary.balanceCents,-1);

    await store.ingestSynthetic({
      issuedInvoiceId:issued.id,
      event:{
        providerKey:'SYNTHETIC_PROCESSOR',
        eventId:'evt-'+crypto.randomUUID(),
        providerTransactionId:'refund-'+crypto.randomUUID(),
        relatedProviderTransactionId:event.providerTransactionId,
        eventType:'REFUND_ISSUED',
        amountCents:10002,
        currency:'CAD',
        occurredAt:'2026-09-26T16:12:00.000Z',
      },
    });
    const anomaly=await summaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.equal(anomaly.financialState,'REFUND_EXCEEDS_PAYMENTS');

    const listed=await store.listByIssuedInvoice({issuedInvoiceId:issued.id});
    assert.equal(listed.length,5);
    assert.deepEqual(listed.map(item=>item.eventType),[
      'PAYMENT_RECEIVED','REFUND_ISSUED','PAYMENT_RECEIVED','PAYMENT_RECEIVED','REFUND_ISSUED',
    ]);

    const secondIssued=await createIssuedInvoice({pool,businessId});
    await assert.rejects(
      store.ingestSynthetic({
        issuedInvoiceId:secondIssued.id,
        event:{
          providerKey:'SYNTHETIC_PROCESSOR',
          eventId:'evt-'+crypto.randomUUID(),
          providerTransactionId:'refund-cross-'+crypto.randomUUID(),
          relatedProviderTransactionId:event.providerTransactionId,
          eventType:'REFUND_ISSUED',
          amountCents:100,
          currency:'CAD',
          occurredAt:'2026-09-26T16:13:00.000Z',
        },
      }),
      error=>error instanceof PaymentEvidenceError &&
        error.code==='REFUND_PAYMENT_EVIDENCE_REQUIRED' &&
        error.statusCode===409,
      'cross-invoice refund lineage must fail closed'
    );

    const secondPaymentEvent={
      providerKey:'SYNTHETIC_PROCESSOR',
      eventId:'evt-'+crypto.randomUUID(),
      providerTransactionId:'txn-'+crypto.randomUUID(),
      eventType:'PAYMENT_RECEIVED',
      amountCents:500,
      currency:'CAD',
      occurredAt:'2026-09-26T16:14:00.000Z',
    };
    const secondPayment=await store.ingestSynthetic({
      issuedInvoiceId:secondIssued.id,
      event:secondPaymentEvent,
    });

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_payment_evidence
           (business_id,issued_invoice_id,provider_key,provider_event_id,
            provider_transaction_id,related_payment_evidence_id,event_type,
            amount_cents,currency,occurred_at,source_mode,evidence_hash)
         VALUES ($1,$2,'SYNTHETIC_PROCESSOR',$3,$4,$5,'REFUND_ISSUED',
                 100,'CAD',$6,'SYNTHETIC_TEST',$7)`,
        [
          businessId,
          issued.id,
          'evt-direct-cross-invoice-'+crypto.randomUUID(),
          'refund-direct-cross-invoice-'+crypto.randomUUID(),
          secondPayment.id,
          '2026-09-26T16:15:00.000Z',
          crypto.randomBytes(32).toString('hex'),
        ]
      ),
      error=>error && error.code==='23514',
      'direct cross-invoice refund lineage must fail closed in PostgreSQL'
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_payment_evidence
           (business_id,issued_invoice_id,provider_key,provider_event_id,
            provider_transaction_id,related_payment_evidence_id,event_type,
            amount_cents,currency,occurred_at,source_mode,evidence_hash)
         VALUES ($1,$2,'SYNTHETIC_PROCESSOR',$3,$4,$5,'REFUND_ISSUED',
                 100,'CAD',$6,'SYNTHETIC_TEST',$7)`,
        [
          businessId,
          issued.id,
          'evt-direct-refund-parent-'+crypto.randomUUID(),
          'refund-direct-refund-parent-'+crypto.randomUUID(),
          refund.id,
          '2026-09-26T16:16:00.000Z',
          crypto.randomBytes(32).toString('hex'),
        ]
      ),
      error=>error && error.code==='23514',
      'refund-to-refund lineage must fail closed in PostgreSQL'
    );

    const foreignBusinessId='payment-other-'+crypto.randomUUID();
    const foreign=createPaymentEvidenceStore({
      pool,businessId:foreignBusinessId,providerKey:'SYNTHETIC_PROCESSOR',
    });
    const foreignSummaryStore=createPaymentSummaryStore({pool,businessId:foreignBusinessId});
    assert.deepEqual(await foreign.listByIssuedInvoice({issuedInvoiceId:issued.id}),[]);
    await assert.rejects(
      foreignSummaryStore.getByIssuedInvoice({issuedInvoiceId:issued.id}),
      error=>error instanceof PaymentSummaryError &&
        error.code==='PAYMENT_SUMMARY_NOT_FOUND' &&
        error.statusCode===404
    );

    await assert.rejects(
      pool.query(
        'UPDATE facturations_payment_evidence SET amount_cents=amount_cents WHERE business_id=$1 AND id=$2',
        [businessId,payment.id]
      ),
      error=>error && error.code==='23514'
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_payment_evidence WHERE business_id=$1 AND id=$2',
        [businessId,payment.id]
      ),
      error=>error && error.code==='23514'
    );
  }finally{
    await pool.end();
  }
});
