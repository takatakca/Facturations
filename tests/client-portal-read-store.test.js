'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');

const {
  createClientPortalReadStore,
  ClientPortalReadError,
}=require('../src/client-portal-read-store');

const BUSINESS='portal-integrity-test';
const CUSTOMER='11111111-1111-4111-8111-111111111111';
const DOCUMENT='22222222-2222-4222-8222-222222222222';
const SESSION='A'.repeat(43);

function storeWithRow(row){
  const authStore={
    async getSession(token){
      assert.equal(token,SESSION);
      return {businessId:BUSINESS,customerId:CUSTOMER};
    },
  };
  const pool={
    async query(){
      return {rows:[row]};
    },
  };
  return createClientPortalReadStore({pool,businessId:BUSINESS,authStore});
}

function pdfRow(bytes,hash){
  return {
    id:DOCUMENT,
    issued_invoice_id:'33333333-3333-4333-8333-333333333333',
    content_type:'application/pdf',
    content_sha256:hash,
    byte_length:bytes.length,
    pdf_bytes:bytes,
  };
}

test('portal PDF read verifies stored bytes against SHA-256 before returning them',async()=>{
  const bytes=Buffer.from('%PDF-1.4\nsynthetic\n%%EOF\n','ascii');
  const hash=crypto.createHash('sha256').update(bytes).digest('hex');
  const store=storeWithRow(pdfRow(bytes,hash));

  const result=await store.getQualifiedPdf({
    sessionToken:SESSION,
    qualifiedDocumentId:DOCUMENT,
  });

  assert.equal(result.contentSha256,hash);
  assert.deepEqual(result.pdfBytes,bytes);
});

test('portal PDF read fails closed when stored bytes no longer match provenance hash',async()=>{
  const authorized=Buffer.from('%PDF-1.4\nauthorized\n%%EOF\n','ascii');
  const corrupted=Buffer.from('%PDF-1.4\ncorrupted!\n%%EOF\n','ascii');
  assert.equal(authorized.length,corrupted.length);
  const hash=crypto.createHash('sha256').update(authorized).digest('hex');
  const store=storeWithRow(pdfRow(corrupted,hash));

  await assert.rejects(
    store.getQualifiedPdf({
      sessionToken:SESSION,
      qualifiedDocumentId:DOCUMENT,
    }),
    error=>error instanceof ClientPortalReadError &&
      error.code==='PORTAL_PDF_STORAGE_INVALID' &&
      error.statusCode===503,
  );
});


function invoiceRow(changes={}){
  return {
    issued_invoice_id:'33333333-3333-4333-8333-333333333333',
    qualified_document_id:DOCUMENT,
    qualified_document_sha256:'a'.repeat(64),
    authorized_at:new Date('2026-12-14T12:00:00.000Z'),
    official_invoice_number:'FAC-2026-0001',
    issued_snapshot:{currency:'CAD',totalCents:11498,invoiceDate:'2026-12-01',dueDate:'2026-12-31'},
    paid_cents:'0',refunded_cents:'0',net_paid_cents:'0',balance_cents:'11498',
    financial_state:'UNPAID',proof_scope:'NONE',has_verified_provider_evidence:false,
    ...changes,
  };
}

test('portal invoice financial and proof enums fail closed when storage is outside the display contract',async()=>{
  for(const changes of [
    {financial_state:'UNKNOWN_STATE'},
    {proof_scope:'UNKNOWN_PROOF'},
    {proof_scope:'VERIFIED_PROVIDER_PRESENT',has_verified_provider_evidence:false},
    {proof_scope:'NONE',has_verified_provider_evidence:true},
    {proof_scope:'SYNTHETIC_ONLY',has_verified_provider_evidence:true},
    {financial_state:'NO_EVIDENCE',proof_scope:'SYNTHETIC_ONLY',has_verified_provider_evidence:false},
    {financial_state:'UNPAID',proof_scope:'NONE',has_verified_provider_evidence:false},
  ]){
    const store=storeWithRow(invoiceRow(changes));
    await assert.rejects(
      store.getInvoice({sessionToken:SESSION,issuedInvoiceId:'33333333-3333-4333-8333-333333333333'}),
      error=>error instanceof ClientPortalReadError &&
        error.code==='PORTAL_PAYMENT_STATE_INVALID' &&
        error.statusCode===503,
    );
  }
});

test('portal invoice accepts each supported financial state with a coherent proof state',async()=>{
  for(const financialState of ['NO_EVIDENCE','UNPAID','PARTIALLY_PAID','PAID','OVERPAID','FULLY_REFUNDED','REFUND_EXCEEDS_PAYMENTS']){
    const noEvidence=financialState==='NO_EVIDENCE';
    const store=storeWithRow(invoiceRow({
      financial_state:financialState,
      proof_scope:noEvidence?'NONE':'SYNTHETIC_ONLY',
      has_verified_provider_evidence:false,
    }));
    const invoice=await store.getInvoice({sessionToken:SESSION,issuedInvoiceId:'33333333-3333-4333-8333-333333333333'});
    assert.equal(invoice.payment.financialState,financialState);
    assert.equal(invoice.payment.proofScope,noEvidence?'NONE':'SYNTHETIC_ONLY');
    assert.equal(invoice.payment.externallyVerified,false);
  }
  const verified=storeWithRow(invoiceRow({financial_state:'PAID',proof_scope:'VERIFIED_PROVIDER_PRESENT',has_verified_provider_evidence:true}));
  assert.equal((await verified.getInvoice({sessionToken:SESSION,issuedInvoiceId:'33333333-3333-4333-8333-333333333333'})).payment.externallyVerified,true);
});
