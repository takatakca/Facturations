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
    async connect(){
      return {
        async query(sql,args){
          if(sql.includes("set_config('app.business_id'"))return {rows:[{business_id:args[0]}]};
          if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
          return {rows:[row]};
        },
        release(){},
      };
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


test('browser invoice page uses a minimal snapshot projection and stable cursor pagination',async()=>{
  const calls=[];
  const rows=Array.from({length:21},(_,i)=>({
    publication_id:'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    issued_invoice_id:'10000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    qualified_document_id:'20000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
    qualified_document_sha256:'a'.repeat(64),
    authorized_at:new Date(Date.UTC(2026,11,14,12,0,0)-i*1000),
    official_invoice_number:'FAC-PAGE-'+String(i+1),
    invoice_date:'2026-12-01',
    due_date:'2026-12-31',
    currency:'CAD',
    total_cents:String(10000+i),
    paid_cents:'0',refunded_cents:'0',net_paid_cents:'0',balance_cents:String(10000+i),
    financial_state:'NO_EVIDENCE',proof_scope:'NONE',has_verified_provider_evidence:false,
  }));
  const authStore={async getSession(token){assert.equal(token,SESSION);return {businessId:BUSINESS,customerId:CUSTOMER};}};
  const pool={async query(){assert.fail('direct pool query bypasses tenant transaction');},async connect(){return {async query(sql,values){if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK')return {rows:[]};if(sql.includes("set_config('app.business_id'")){assert.equal(values[0],BUSINESS);return {rows:[{business_id:values[0]}]};}calls.push({sql,values});return {rows};},release(){}};}};
  const store=createClientPortalReadStore({pool,businessId:BUSINESS,authStore});

  const first=await store.listInvoicePage({sessionToken:SESSION,cursor:null});
  assert.equal(first.invoices.length,20);
  assert.ok(first.nextCursor);
  assert.equal(first.invoices[0].totalCents,10000);
  assert.ok(calls[0].sql.includes("issued_snapshot->>'invoiceDate'"));
  assert.ok(calls[0].sql.includes('LIMIT 21'));
  assert.ok(!calls[0].sql.includes('i.issued_snapshot,'));
  assert.deepEqual(calls[0].values,[BUSINESS,CUSTOMER]);

  const second=await store.listInvoicePage({sessionToken:SESSION,cursor:first.nextCursor});
  assert.equal(second.invoices.length,20);
  assert.ok(calls[1].sql.includes('(p.authorized_at,p.id)<($3::timestamptz,$4::uuid)'));
  assert.deepEqual(calls[1].values,[
    BUSINESS,CUSTOMER,
    rows[19].authorized_at.toISOString(),
    rows[19].publication_id,
  ]);
});

test('browser invoice pagination rejects malformed cursors before issuing a listing query',async()=>{
  let queries=0;
  const authStore={async getSession(){return {businessId:BUSINESS,customerId:CUSTOMER};}};
  const pool={async query(){assert.fail('direct pool query bypasses tenant transaction');},async connect(){queries++;assert.fail('invalid cursor must not open a transaction');}};
  const store=createClientPortalReadStore({pool,businessId:BUSINESS,authStore});
  await assert.rejects(
    store.listInvoicePage({sessionToken:SESSION,cursor:'***not-a-cursor***'}),
    error=>error instanceof ClientPortalReadError && error.code==='INVALID_PORTAL_CURSOR',
  );
  assert.equal(queries,0);
});
