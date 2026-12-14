'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');const {Pool}=require('pg');
const OWNER=process.env.FACTURATIONS_TEST_DATABASE_URL,RUNTIME=process.env.FACTURATIONS_RUNTIME_DATABASE_URL;
async function tx(c,t,fn){await c.query('BEGIN');try{await c.query("SELECT set_config('app.business_id',$1,true)",[t]);const v=await fn();await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}}
test('runtime RLS matrix: missing/empty GUC, CRUD isolation, A-B-A, commit/rollback, pool concurrency and invoker view',{skip:!OWNER||!RUNTIME,timeout:60000},async()=>{
 for(const raw of [OWNER,RUNTIME]){const u=new URL(raw);assert.ok(['127.0.0.1','localhost'].includes(u.hostname));assert.equal(u.pathname,'/facturations_test');}
 const owner=new Pool({connectionString:OWNER}),runtime=new Pool({connectionString:RUNTIME,max:4});const a='rls-a-'+crypto.randomUUID(),b='rls-b-'+crypto.randomUUID(),ha=crypto.randomBytes(32),hb=crypto.randomBytes(32),ho=crypto.randomBytes(32);
 try{await owner.query('INSERT INTO facturations_login_attempt_limits (business_id,identity_hash,attempts) VALUES ($1,$2,1),($3,$4,2)',[a,ha,b,hb]);
  assert.equal(Number((await runtime.query('SELECT count(*) FROM facturations_login_attempt_limits WHERE business_id IN ($1,$2)',[a,b])).rows[0].count),0);
  const e=await runtime.connect();try{await e.query('BEGIN');await e.query("SELECT set_config('app.business_id','',true)");assert.equal(Number((await e.query('SELECT count(*) FROM facturations_login_attempt_limits')).rows[0].count),0);await e.query('COMMIT');}finally{e.release();}
  const c=await runtime.connect();try{await tx(c,a,async()=>{assert.deepEqual((await c.query('SELECT DISTINCT business_id FROM facturations_login_attempt_limits WHERE business_id IN ($1,$2)',[a,b])).rows.map(r=>r.business_id),[a]);
    await c.query('SAVEPOINT denied_cross_tenant_insert');
    await assert.rejects(c.query('INSERT INTO facturations_login_attempt_limits (business_id,identity_hash,attempts) VALUES ($1,$2,0)',[b,crypto.randomBytes(32)]),x=>x&&x.code==='42501');
    await c.query('ROLLBACK TO SAVEPOINT denied_cross_tenant_insert');
    assert.equal((await c.query('UPDATE facturations_login_attempt_limits SET attempts=attempts+1 WHERE business_id=$1',[b])).rowCount,0);
    assert.equal((await c.query('DELETE FROM facturations_login_attempt_limits WHERE business_id=$1',[b])).rowCount,0);
    assert.equal((await c.query('INSERT INTO facturations_login_attempt_limits (business_id,identity_hash,attempts) VALUES ($1,$2,0)',[a,ho])).rowCount,1);
    assert.equal((await c.query('UPDATE facturations_login_attempt_limits SET attempts=3 WHERE business_id=$1 AND identity_hash=$2',[a,ho])).rowCount,1);
    assert.equal((await c.query('DELETE FROM facturations_login_attempt_limits WHERE business_id=$1 AND identity_hash=$2',[a,ho])).rowCount,1);});
    assert.equal(Number((await c.query('SELECT count(*) FROM facturations_login_attempt_limits WHERE business_id=$1',[a])).rows[0].count),0);
    await c.query('BEGIN');await c.query("SELECT set_config('app.business_id',$1,true)",[a]);assert.equal(Number((await c.query('SELECT count(*) FROM facturations_login_attempt_limits WHERE business_id=$1',[a])).rows[0].count),1);await c.query('ROLLBACK');
    assert.equal(Number((await c.query('SELECT count(*) FROM facturations_login_attempt_limits WHERE business_id=$1',[a])).rows[0].count),0);
  }finally{c.release();}
  for(const t of [a,b,a]){const q=await runtime.connect();try{await tx(q,t,async()=>assert.deepEqual((await q.query('SELECT DISTINCT business_id FROM facturations_login_attempt_limits WHERE business_id IN ($1,$2)',[a,b])).rows.map(r=>r.business_id),[t]));}finally{q.release();}}
  const [ca,cb]=await Promise.all([runtime.connect(),runtime.connect()]);try{await Promise.all([ca.query('BEGIN'),cb.query('BEGIN')]);await Promise.all([ca.query("SELECT set_config('app.business_id',$1,true)",[a]),cb.query("SELECT set_config('app.business_id',$1,true)",[b])]);
   const [ra,rb]=await Promise.all([ca.query('SELECT DISTINCT business_id FROM facturations_login_attempt_limits'),cb.query('SELECT DISTINCT business_id FROM facturations_login_attempt_limits')]);assert.deepEqual(ra.rows.map(r=>r.business_id),[a]);assert.deepEqual(rb.rows.map(r=>r.business_id),[b]);await Promise.all([ca.query('COMMIT'),cb.query('COMMIT')]);}finally{ca.release();cb.release();}
  assert.equal(Number((await runtime.query('SELECT count(*) FROM facturations_login_attempt_limits WHERE business_id IN ($1,$2)',[a,b])).rows[0].count),0);
  const issuedFixture=await owner.query(
    'SELECT * FROM facturations_issued_invoices ORDER BY materialized_at DESC LIMIT 1'
  );assert.equal(issuedFixture.rows.length,1);const issued=issuedFixture.rows[0],tenant=issued.business_id;
  const docFixture=await owner.query(
    'SELECT * FROM facturations_issued_invoice_documents WHERE business_id=$1 AND issued_invoice_id=$2 LIMIT 1',
    [tenant,issued.id]
  );assert.equal(docFixture.rows.length,1);const doc=docFixture.rows[0];
  const qualifiedFixture=await owner.query(
    'SELECT * FROM facturations_qualified_invoice_documents WHERE business_id=$1 AND issued_invoice_id=$2 LIMIT 1',
    [tenant,issued.id]
  );assert.equal(qualifiedFixture.rows.length,1);const qualified=qualifiedFixture.rows[0];

  const oracleClient=await runtime.connect();
  try{
    await oracleClient.query('BEGIN');
    await oracleClient.query("SELECT set_config('app.business_id',$1,true)",[a]);
    async function deniedAtTenantGuard(sql,params){
      await oracleClient.query('SAVEPOINT oracle_probe');
      let failure;
      try{await oracleClient.query(sql,params);assert.fail('cross-tenant insert must fail');}
      catch(error){failure={code:error.code,message:error.message};}
      await oracleClient.query('ROLLBACK TO SAVEPOINT oracle_probe');
      assert.deepEqual(failure,{code:'42501',message:'tenant context required'});
      return failure;
    }
    const victim=tenant;
    const existingIssued=await deniedAtTenantGuard(
      `INSERT INTO facturations_issued_invoices
       (id,business_id,authorization_id,draft_id,attempt_id,provider,provider_invoice_id,official_invoice_number,request_hash,issued_snapshot,status,delivery_state,provider_confirmed_at,materialized_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [crypto.randomUUID(),victim,issued.authorization_id,issued.draft_id,issued.attempt_id,issued.provider,
       'oracle-existing-'+crypto.randomUUID(), 'ORACLE-EXISTING-'+crypto.randomUUID(),issued.request_hash,
       issued.issued_snapshot,issued.status,issued.delivery_state,issued.provider_confirmed_at,issued.materialized_at]
    );
    const missingIssued=await deniedAtTenantGuard(
      `INSERT INTO facturations_issued_invoices
       (id,business_id,authorization_id,draft_id,attempt_id,provider,provider_invoice_id,official_invoice_number,request_hash,issued_snapshot,status,delivery_state,provider_confirmed_at,materialized_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [crypto.randomUUID(),victim,crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID(),issued.provider,
       'oracle-missing-'+crypto.randomUUID(), 'ORACLE-MISSING-'+crypto.randomUUID(),issued.request_hash,
       issued.issued_snapshot,issued.status,issued.delivery_state,issued.provider_confirmed_at,issued.materialized_at]
    );
    assert.deepEqual(existingIssued,missingIssued,'issued-invoice guard exposes no source existence oracle');

    const existingDoc=await deniedAtTenantGuard(
      `INSERT INTO facturations_issued_invoice_documents
       (id,business_id,issued_invoice_id,document_kind,render_version,content_type,content_sha256,byte_length,pdf_bytes,delivery_state,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [crypto.randomUUID(),victim,doc.issued_invoice_id,doc.document_kind,doc.render_version,doc.content_type,
       crypto.createHash('sha256').update('oracle-existing-doc-'+crypto.randomUUID()).digest('hex'),
       doc.byte_length,doc.pdf_bytes,doc.delivery_state,doc.created_at]
    );
    const missingDoc=await deniedAtTenantGuard(
      `INSERT INTO facturations_issued_invoice_documents
       (id,business_id,issued_invoice_id,document_kind,render_version,content_type,content_sha256,byte_length,pdf_bytes,delivery_state,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [crypto.randomUUID(),victim,crypto.randomUUID(),doc.document_kind,doc.render_version,doc.content_type,
       crypto.createHash('sha256').update('oracle-missing-doc-'+crypto.randomUUID()).digest('hex'),
       doc.byte_length,doc.pdf_bytes,doc.delivery_state,doc.created_at]
    );
    assert.deepEqual(existingDoc,missingDoc,'issued-document guard exposes no source existence oracle');

    const existingQualified=await deniedAtTenantGuard(
      `INSERT INTO facturations_qualified_invoice_documents
       (id,business_id,binding_id,issued_invoice_id,source_document_id,source_document_sha256,issuer_profile_id,issuer_profile_hash,issuer_profile_version,document_kind,render_version,content_type,content_sha256,byte_length,pdf_bytes,delivery_state,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [crypto.randomUUID(),victim,qualified.binding_id,qualified.issued_invoice_id,qualified.source_document_id,
       qualified.source_document_sha256,qualified.issuer_profile_id,qualified.issuer_profile_hash,
       qualified.issuer_profile_version,qualified.document_kind,qualified.render_version,qualified.content_type,
       crypto.createHash('sha256').update('oracle-existing-qualified-'+crypto.randomUUID()).digest('hex'),
       qualified.byte_length,qualified.pdf_bytes,qualified.delivery_state,qualified.created_at]
    );
    const missingQualified=await deniedAtTenantGuard(
      `INSERT INTO facturations_qualified_invoice_documents
       (id,business_id,binding_id,issued_invoice_id,source_document_id,source_document_sha256,issuer_profile_id,issuer_profile_hash,issuer_profile_version,document_kind,render_version,content_type,content_sha256,byte_length,pdf_bytes,delivery_state,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [crypto.randomUUID(),victim,crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID(),
       qualified.source_document_sha256,crypto.randomUUID(),qualified.issuer_profile_hash,
       qualified.issuer_profile_version,qualified.document_kind,qualified.render_version,qualified.content_type,
       crypto.createHash('sha256').update('oracle-missing-qualified-'+crypto.randomUUID()).digest('hex'),
       qualified.byte_length,qualified.pdf_bytes,qualified.delivery_state,qualified.created_at]
    );
    assert.deepEqual(existingQualified,missingQualified,'qualified-document guard exposes no source existence oracle');
    await oracleClient.query('ROLLBACK');
  }finally{oracleClient.release();}

  assert.equal(Number((await runtime.query('SELECT count(*) FROM facturations_payment_evidence_summary')).rows[0].count),0);const v=await runtime.connect();try{await tx(v,tenant,async()=>assert.ok(Number((await v.query('SELECT count(*) FROM facturations_payment_evidence_summary')).rows[0].count)>=1));}finally{v.release();}
 }finally{await owner.query('DELETE FROM facturations_login_attempt_limits WHERE business_id IN ($1,$2)',[a,b]).catch(()=>{});await runtime.end();await owner.end();}
});
