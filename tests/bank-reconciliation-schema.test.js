'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Pool}=require('pg');
const DATABASE=process.env.FACTURATIONS_TEST_DATABASE_URL;
const OWNER='11111111-1111-4111-8111-111111111111';
test('bank imports and reconciliations (054) enforce tenant scope and immutable history',{skip:!DATABASE},async()=>{
 const pool=new Pool({connectionString:DATABASE});const c=await pool.connect();
 try{
  await c.query('BEGIN');
  const imp=(await c.query("INSERT INTO facturations_bank_imports(business_id,file_fingerprint,source_format,accepted_count,rejected_count,imported_by) VALUES ('biz-a',$1,'CSV',1,0,$2) RETURNING id",['a'.repeat(64),OWNER])).rows[0].id;
  const txn=(await c.query("INSERT INTO facturations_bank_transactions(business_id,bank_import_id,fingerprint,transaction_date,description,amount_cents) VALUES ('biz-a',$1,$2,'2026-12-01','PAPETERIE EXEMPLE',-11498) RETURNING id",[imp,'b'.repeat(64)])).rows[0].id;
  await c.query('SAVEPOINT cross_tenant');
  await assert.rejects(()=>c.query("INSERT INTO facturations_bank_transactions(business_id,bank_import_id,fingerprint,transaction_date,description,amount_cents) VALUES ('biz-b',$1,$2,'2026-12-01','PAPETERIE EXEMPLE',-11498)",[imp,'c'.repeat(64)]),/foreign key/u);
  await c.query('ROLLBACK TO SAVEPOINT cross_tenant');
  const receipt=(await c.query("INSERT INTO facturations_receipt_files(business_id,fingerprint,mime_type,size_bytes,object_key,encryption_key_id,received_by) VALUES ('biz-a',$1,'application/pdf',100,$1,'k1',$2) RETURNING id",['c'.repeat(64),OWNER])).rows[0].id;
  const expense=(await c.query("INSERT INTO facturations_expense_drafts(business_id,receipt_file_id,revision,source,vendor,expense_date,subtotal_cents,tps_cents,tvq_cents,total_cents,created_by) VALUES ('biz-a',$1,1,'MANUAL_ENTRY','Papeterie Exemple','2026-12-01',10000,500,998,11498,$2) RETURNING id",[receipt,OWNER])).rows[0].id;
  await c.query("INSERT INTO facturations_expense_reviews(business_id,expense_draft_id,reviewed_by,decision,confirmed_fields) VALUES ('biz-a',$1,$2,'APPROVED_FOR_ENTRY_REVIEW',ARRAY['date','vendor','subtotalCents','taxes','totalCents'])",[expense,OWNER]);
  const badTxn=(await c.query("INSERT INTO facturations_bank_transactions(business_id,bank_import_id,fingerprint,transaction_date,description,amount_cents) VALUES ('biz-a',$1,$2,'2026-12-01','PAPETERIE EXEMPLE',-9999) RETURNING id",[imp,'d'.repeat(64)])).rows[0].id;
  await c.query('SAVEPOINT bad_reconcile');
  await assert.rejects(()=>c.query("INSERT INTO facturations_bank_reconciliations(business_id,bank_transaction_id,expense_draft_id,matched_amount_cents,reconciled_by) VALUES ('biz-a',$1,$2,9999,$3)",[badTxn,expense,OWNER]),/does not match an approved expense/u);
  await c.query('ROLLBACK TO SAVEPOINT bad_reconcile');
  await c.query("INSERT INTO facturations_bank_reconciliations(business_id,bank_transaction_id,expense_draft_id,matched_amount_cents,reconciled_by) VALUES ('biz-a',$1,$2,11498,$3)",[txn,expense,OWNER]);
  await c.query('SAVEPOINT immutable_update');
  await assert.rejects(()=>c.query("UPDATE facturations_bank_transactions SET description='changed' WHERE id=$1",[txn]),/immutable/u);
  await c.query('ROLLBACK TO SAVEPOINT immutable_update');
  await c.query('SAVEPOINT immutable_delete');
  await assert.rejects(()=>c.query("DELETE FROM facturations_bank_reconciliations WHERE bank_transaction_id=$1",[txn]),/immutable/u);
  await c.query('ROLLBACK TO SAVEPOINT immutable_delete');
 }finally{await c.query('ROLLBACK').catch(()=>{});c.release();await pool.end();}
});
