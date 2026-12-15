'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createBankImportStore}=require('../src/bank-import-store');
const OWNER='11111111-1111-4111-8111-111111111111';
const BANK='22222222-2222-4222-8222-222222222222';
const EXPENSE='33333333-3333-4333-8333-333333333333';
const TOKEN='A'.repeat(43);
const CSV='date,description,amount\n2026-12-01,PAPETERIE EXEMPLE,-114.98\n';
function fakePool(){
 const calls=[];let prior=false;
 const client={async query(sql,values=[]){
  calls.push({sql,values});
  if(sql.includes("set_config('app.business_id'"))return {rows:[{business_id:values[0]}]};
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
  if(sql.includes('facturations_staff_sessions'))return {rows:[{id:OWNER}]};
  if(sql.includes('count(t.id)::int AS persisted_count'))return {rows:[{id:BANK,accepted_count:3,rejected_count:1,persisted_count:2}]};
  if(sql.includes('SELECT id,bank_transaction_id,expense_draft_id,matched_amount_cents,reconciled_at FROM facturations_bank_reconciliations'))return {rows:[{id:'55555555-5555-4555-8555-555555555555',bank_transaction_id:BANK,expense_draft_id:EXPENSE,matched_amount_cents:'11498',reconciled_at:'2026-12-09T12:00:00Z'}]};
  if(sql.includes('SELECT id,accepted_count,rejected_count FROM facturations_bank_imports'))return {rows:prior?[{id:BANK,accepted_count:1,rejected_count:0}]:[]};
  if(sql.includes('INSERT INTO facturations_bank_imports')){prior=true;return {rows:[{id:BANK}]};}
  if(sql.includes('INSERT INTO facturations_bank_transactions'))return {rows:[{id:'44444444-4444-4444-8444-444444444444'}]};
  if(sql.includes('FROM facturations_bank_transactions t'))return {rows:[{id:BANK,date:'2026-12-01',description:'PAPETERIE EXEMPLE',amount_cents:'-11498',currency:'CAD'}]};
  if(sql.includes('FROM facturations_bank_transactions WHERE'))return {rows:[{id:BANK,date:'2026-12-01',description:'PAPETERIE EXEMPLE',amount_cents:'-11498'}]};
  if(sql.includes('FROM facturations_expense_drafts d'))return {rows:[{id:EXPENSE,date:'2026-12-01',vendor:'Papeterie Exemple',total_cents:'11498',currency:'CAD',decision:'APPROVED_FOR_ENTRY_REVIEW'}]};
  if(sql.includes('INSERT INTO facturations_bank_reconciliations'))return {rows:[{id:'55555555-5555-4555-8555-555555555555',reconciled_at:'2026-12-09T12:00:00Z'}]};
  return {rows:[]};
 },release(){calls.push({sql:'RELEASE'});}};
 return {calls,pool:{connect:async()=>client,query:client.query}};
}
test('imports a bank CSV idempotently and persists normalized tenant-scoped rows',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'}),access={sessionToken:TOKEN,ownerId:OWNER};
 const first=await store.importCsv({...access,csv:CSV});
 assert.equal(first.duplicate,false);assert.equal(first.accepted,1);assert.equal(first.rejected,0);assert.equal(first.persisted,1);
 assert.ok(f.calls.some(c=>c.sql.includes('INSERT INTO facturations_bank_transactions')&&c.values[0]==='biz-a'));
 const second=await store.importCsv({...access,csv:CSV});
 assert.equal(second.duplicate,true);assert.equal(second.id,BANK);
});
test('does not persist zero-value bank statement lines',async()=>{const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});const result=await store.importCsv({sessionToken:TOKEN,ownerId:OWNER,csv:'date,description,amount\n2026-12-01,Zero,0.00\n'});assert.equal(result.accepted,0);assert.equal(result.rejected,1);assert.equal(result.persisted,0);});
test('requires a live OWNER session before importing or reconciling',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 await assert.rejects(()=>store.importCsv({sessionToken:'bad',ownerId:OWNER,csv:CSV}),{code:'OWNER_SESSION_REQUIRED'});
});
test('rejects malformed bank CSV before persistence',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 await assert.rejects(()=>store.importCsv({sessionToken:TOKEN,ownerId:OWNER,csv:'bad'}),{code:'MISSING_COLUMNS'});
 assert.ok(!f.calls.some(c=>c.sql.includes('INSERT INTO facturations_bank_imports')));
});
test('lists reconciliation candidates inside one authenticated tenant transaction',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 const result=await store.listForReconciliation({sessionToken:TOKEN,ownerId:OWNER});
 assert.equal(result.transactions.length,1);
 assert.equal(result.expenses.length,1);
 assert.equal(f.calls.filter(c=>c.sql==='BEGIN').length,1);
 assert.equal(f.calls.filter(c=>c.sql==='COMMIT').length,1);
 assert.equal(f.calls.filter(c=>c.sql.includes("set_config('app.business_id'")).length,1);
 assert.ok(f.calls.filter(c=>c.values?.[0]==='biz-a').length>=3);
});
test('reconciles only an approved expense with matching amount, date and vendor evidence',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 const result=await store.reconcile({sessionToken:TOKEN,ownerId:OWNER,bankTransactionId:BANK,expenseDraftId:EXPENSE});
 assert.equal(result.ledgerPosted,false);
 assert.ok(f.calls.some(c=>c.sql.includes('INSERT INTO facturations_bank_reconciliations')&&c.values[0]==='biz-a'));
});
test('rejects reconciliation when evidence does not support a match',async()=>{
 const f=fakePool();
 const original=f.pool.connect;
 f.pool.connect=async()=>{const client=await original();const q=client.query;client.query=async(sql,values)=>{if(sql.includes('FROM facturations_bank_transactions WHERE'))return {rows:[{id:BANK,date:'2026-12-20',description:'UNKNOWN',amount_cents:'-11498'}]};return q(sql,values);};return client;};
 const store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 await assert.rejects(()=>store.reconcile({sessionToken:TOKEN,ownerId:OWNER,bankTransactionId:BANK,expenseDraftId:EXPENSE}),{code:'MATCH_EVIDENCE_INSUFFICIENT'});
});

test('reads an import summary only through the authenticated tenant scope',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 const summary=await store.getImportSummary({sessionToken:TOKEN,ownerId:OWNER,importId:BANK});
 assert.deepEqual(summary,{id:BANK,accepted:3,rejected:1,persisted:2});
 const query=f.calls.find(c=>c.sql.includes('count(t.id)::int AS persisted_count'));
 assert.ok(query);
 assert.equal(f.calls[0].sql,"BEGIN");
 assert.match(f.calls[1].sql,/set_config/);
 assert.deepEqual(f.calls[1].values,["biz-a"]);
 assert.deepEqual(f.calls.slice(-2).map(c=>c.sql),['COMMIT','RELEASE']);
 assert.deepEqual(query.values,['biz-a',BANK]);
 await assert.rejects(()=>store.getImportSummary({sessionToken:TOKEN,ownerId:OWNER,importId:'not-an-id'}),{code:'INVALID_IMPORT_ID'});
});


test('reads a reconciliation result only through OWNER authentication and tenant scope',async()=>{
 const f=fakePool(),store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
 const id='55555555-5555-4555-8555-555555555555';
 const result=await store.getReconciliationSummary({sessionToken:TOKEN,ownerId:OWNER,reconciliationId:id});
 assert.deepEqual(result,{id,bankTransactionId:BANK,expenseDraftId:EXPENSE,matchedAmountCents:11498,reconciledAt:'2026-12-09T12:00:00Z'});
 const query=f.calls.find(c=>c.sql.includes('matched_amount_cents,reconciled_at FROM facturations_bank_reconciliations'));
 assert.ok(query);
 assert.equal(f.calls[0].sql,"BEGIN");
 assert.match(f.calls[1].sql,/set_config/);
 assert.deepEqual(f.calls[1].values,["biz-a"]);
 assert.deepEqual(f.calls.slice(-2).map(c=>c.sql),['COMMIT','RELEASE']);
 assert.deepEqual(query.values,['biz-a',id]);
 await assert.rejects(()=>store.getReconciliationSummary({sessionToken:TOKEN,ownerId:OWNER,reconciliationId:'bad'}),{code:'INVALID_RECONCILIATION_ID'});
});
