'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createGeneralLedgerStore,GeneralLedgerError}=require('../src/general-ledger-store');
const OWNER='11111111-1111-4111-8111-111111111111',EXPENSE='22222222-2222-4222-8222-222222222222',DEBIT='33333333-3333-4333-8333-333333333333',CREDIT='44444444-4444-4444-8444-444444444444',ENTRY='55555555-5555-4555-8555-555555555555',TOKEN='A'.repeat(43);
function fakePool(){
 const calls=[];
 async function query(sql,values=[]){
  calls.push({sql,values});
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
  if(sql.startsWith("SELECT set_config('app.business_id'"))return {rows:[{business_id:values[0]}]};
  if(sql.includes('facturations_staff_sessions'))return {rows:[{id:OWNER}]};
  if(sql.includes('FROM facturations_expense_drafts d'))return {rows:[{id:EXPENSE,entry_date:'2026-12-01',vendor:'Papeterie Exemple',total_cents:'11498',currency:'CAD',decision:'APPROVED_FOR_ENTRY_REVIEW'}]};
  if(sql.includes('FROM facturations_journal_entries WHERE'))return {rows:[]};
  if(sql.includes('SELECT id,account_type FROM facturations_ledger_accounts'))return {rows:[{id:DEBIT,account_type:'EXPENSE'},{id:CREDIT,account_type:'LIABILITY'}]};
  if(sql.includes('INSERT INTO facturations_ledger_accounts'))return {rows:[{id:DEBIT,account_code:'6000',account_name:'Fournitures',account_type:'EXPENSE',normal_balance:'DEBIT'}]};
  if(sql.includes('INSERT INTO facturations_journal_entries'))return {rows:[{id:ENTRY,entry_number:'1',entry_date:'2026-12-01',description:'Dépense — Papeterie Exemple'}]};
  if(sql.includes('INSERT INTO facturations_journal_postings'))return {rows:[{id:'66666666-6666-4666-8666-666666666666',posted_at:'2026-12-09T15:00:00Z'}]};
  if(sql.startsWith('SELECT id,account_code,account_name,account_type,normal_balance FROM facturations_ledger_accounts'))return {rows:[{id:DEBIT,account_code:'6000',account_name:'Fournitures',account_type:'EXPENSE',normal_balance:'DEBIT'},{id:CREDIT,account_code:'2100',account_name:'Comptes fournisseurs',account_type:'LIABILITY',normal_balance:'CREDIT'}]};
  if(sql.includes('SELECT e.id,e.entry_number'))return {rows:[]};
  if(sql.includes('COALESCE(b.debit_cents'))return {rows:[{id:DEBIT,account_code:'6000',account_name:'Fournitures',account_type:'EXPENSE',normal_balance:'DEBIT',debit_cents:'11498',credit_cents:'0'},{id:CREDIT,account_code:'2100',account_name:'Comptes fournisseurs',account_type:'LIABILITY',normal_balance:'CREDIT',debit_cents:'0',credit_cents:'11498'}]};
  if(sql.includes('BETWEEN $2 AND $3'))return {rows:[{account_type:'EXPENSE',debit_cents:'11498',credit_cents:'0'}]};
  if(sql.includes('e.entry_date<=$2'))return {rows:[{account_type:'EXPENSE',debit_cents:'11498',credit_cents:'0'}]};
  return {rows:[]};
 }
 const client={query,release(){calls.push({sql:'RELEASE'});}};
 return {calls,pool:{connect:async()=>client,query}};
}
test('creates tenant-scoped chart account with derived normal balance',async()=>{const f=fakePool(),store=createGeneralLedgerStore({pool:f.pool,businessId:'biz-a'});const account=await store.createAccount({sessionToken:TOKEN,ownerId:OWNER,code:'6000',name:' Fournitures ',type:'EXPENSE'});assert.equal(account.normal_balance,'DEBIT');assert.ok(f.calls.some(x=>x.sql.includes('INSERT INTO facturations_ledger_accounts')&&x.values[0]==='biz-a'));});
test('posts an explicitly confirmed OWNER-approved expense as balanced double entry',async()=>{const f=fakePool(),store=createGeneralLedgerStore({pool:f.pool,businessId:'biz-a'});const result=await store.postExpense({sessionToken:TOKEN,ownerId:OWNER,expenseDraftId:EXPENSE,debitAccountId:DEBIT,creditAccountId:CREDIT,confirmation:'POST_APPROVED_EXPENSE'});assert.equal(result.amountCents,'11498');assert.equal(result.entryNumber,'1');assert.ok(f.calls.some(x=>x.sql.includes('INSERT INTO facturations_journal_lines')&&x.values[3]==='11498'));assert.ok(f.calls.some(x=>x.sql.includes('INSERT INTO facturations_journal_postings')));});
test('refuses ledger posting without explicit confirmation',async()=>{const f=fakePool(),store=createGeneralLedgerStore({pool:f.pool,businessId:'biz-a'});await assert.rejects(()=>store.postExpense({sessionToken:TOKEN,ownerId:OWNER,expenseDraftId:EXPENSE,debitAccountId:DEBIT,creditAccountId:CREDIT}),{code:'INVALID_POSTING_CONFIRMATION'});assert.ok(!f.calls.some(x=>x.sql.includes('INSERT INTO facturations_journal_entries')));});
test('reports trial balance, income statement and balance sheet from posted rows only',async()=>{const f=fakePool(),store=createGeneralLedgerStore({pool:f.pool,businessId:'biz-a'});const report=await store.getReport({sessionToken:TOKEN,ownerId:OWNER,asOf:'2026-12-31',from:'2026-12-01',to:'2026-12-31'});assert.equal(report.trialBalanceTotals.balanced,true);assert.equal(report.incomeStatement.expenseCents,'11498');assert.equal(report.balanceSheet.balanced,true);});
