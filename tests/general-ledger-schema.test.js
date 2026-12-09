'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{Pool}=require('pg');
const DATABASE=process.env.FACTURATIONS_TEST_DATABASE_URL;
test('general ledger (056) enforces balanced OWNER-approved immutable postings',{skip:!DATABASE},async()=>{
 const pool=new Pool({connectionString:DATABASE}),c=await pool.connect();
 try{
  await c.query('BEGIN');
  const owner=(await c.query("INSERT INTO facturations_staff_users(business_id,email_normalized,role,password_salt,password_hash,email_verified_at) VALUES ('biz-a','owner@example.test','OWNER',decode(repeat('a',32),'hex'),decode(repeat('b',128),'hex'),now()) RETURNING id")).rows[0].id;
  const receipt=(await c.query("INSERT INTO facturations_receipt_files(business_id,fingerprint,mime_type,size_bytes,object_key,encryption_key_id,received_by) VALUES ('biz-a',$1,'application/pdf',100,$1,'k1',$2) RETURNING id",['a'.repeat(64),owner])).rows[0].id;
  const expense=(await c.query("INSERT INTO facturations_expense_drafts(business_id,receipt_file_id,revision,source,vendor,expense_date,subtotal_cents,tps_cents,tvq_cents,total_cents,created_by) VALUES ('biz-a',$1,1,'MANUAL_ENTRY','Papeterie Exemple','2026-12-01',10000,500,998,11498,$2) RETURNING id",[receipt,owner])).rows[0].id;
  await c.query("INSERT INTO facturations_expense_reviews(business_id,expense_draft_id,reviewed_by,decision,confirmed_fields) VALUES ('biz-a',$1,$2,'APPROVED_FOR_ENTRY_REVIEW',ARRAY['date','vendor','subtotalCents','taxes','totalCents'])",[expense,owner]);
  const debit=(await c.query("INSERT INTO facturations_ledger_accounts(business_id,account_code,account_name,account_type,normal_balance,created_by) VALUES ('biz-a','6000','Fournitures','EXPENSE','DEBIT',$1) RETURNING id",[owner])).rows[0].id;
  const credit=(await c.query("INSERT INTO facturations_ledger_accounts(business_id,account_code,account_name,account_type,normal_balance,created_by) VALUES ('biz-a','2100','Comptes fournisseurs','LIABILITY','CREDIT',$1) RETURNING id",[owner])).rows[0].id;
  const entry=(await c.query("INSERT INTO facturations_journal_entries(business_id,entry_date,source_type,source_id,description,created_by) VALUES ('biz-a','2026-12-01','EXPENSE',$1,'Dépense Papeterie',$2) RETURNING id",[expense,owner])).rows[0].id;
  await c.query("INSERT INTO facturations_journal_lines(business_id,journal_entry_id,account_id,line_number,debit_cents,credit_cents,description) VALUES ('biz-a',$1,$2,1,11498,0,'Papeterie')",[entry,debit]);
  await c.query("INSERT INTO facturations_journal_lines(business_id,journal_entry_id,account_id,line_number,debit_cents,credit_cents,description) VALUES ('biz-a',$1,$2,2,0,11498,'Papeterie')",[entry,credit]);
  await c.query("INSERT INTO facturations_journal_postings(business_id,journal_entry_id,posted_by) VALUES ('biz-a',$1,$2)",[entry,owner]);
  const sums=await c.query("SELECT sum(debit_cents)::text AS debit,sum(credit_cents)::text AS credit FROM facturations_journal_lines WHERE business_id='biz-a' AND journal_entry_id=$1",[entry]);
  assert.equal(sums.rows[0].debit,sums.rows[0].credit);
  await c.query('SAVEPOINT posted_line');
  await assert.rejects(()=>c.query("INSERT INTO facturations_journal_lines(business_id,journal_entry_id,account_id,line_number,debit_cents,credit_cents,description) VALUES ('biz-a',$1,$2,3,1,0,'late line')",[entry,debit]),/Posted journal entries cannot receive additional lines/u);
  await c.query('ROLLBACK TO SAVEPOINT posted_line');
  await c.query('SAVEPOINT immutable');
  await assert.rejects(()=>c.query("UPDATE facturations_journal_entries SET description='changed' WHERE id=$1",[entry]),/immutable/u);
  await c.query('ROLLBACK TO SAVEPOINT immutable');
 }finally{await c.query('ROLLBACK').catch(()=>{});c.release();await pool.end();}
});
