'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {createBankImportStore}=require('../src/bank-import-store');
const {parseBankCsv}=require('../src/bank-csv-import');

const OWNER='11111111-1111-4111-8111-111111111111';
const BANK='22222222-2222-4222-8222-222222222222';
const EXPENSE='33333333-3333-4333-8333-333333333333';
const TOKEN='A'.repeat(43);

function fakePool({bankAmountCents='57525',bankDescription='INTERAC E-TRANSFER REF-ABC123 FROM SYNTHETIC CLIENT'}={}){
  const calls=[];
  let prior=false;
  const client={
    async query(sql,values=[]){
      calls.push({sql,values});
      if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
      if(sql.includes('facturations_staff_sessions'))return {rows:[{id:OWNER}]};
      if(sql.includes('SELECT id,accepted_count,rejected_count FROM facturations_bank_imports')){
        return {rows:prior?[{id:BANK,accepted_count:1,rejected_count:0}]:[]};
      }
      if(sql.includes('INSERT INTO facturations_bank_imports')){
        prior=true;
        return {rows:[{id:BANK}]};
      }
      if(sql.includes('INSERT INTO facturations_bank_transactions')){
        return {rows:[{id:'44444444-4444-4444-8444-444444444444'}]};
      }
      if(sql.includes('FROM facturations_bank_transactions WHERE')){
        return {rows:[{id:BANK,date:'2026-12-14',description:bankDescription,amount_cents:bankAmountCents}]};
      }
      if(sql.includes('FROM facturations_expense_drafts d')){
        return {rows:[{
          id:EXPENSE,date:'2026-12-14',vendor:'Synthetic Client',total_cents:'57525',
          currency:'CAD',decision:'APPROVED_FOR_ENTRY_REVIEW',
        }]};
      }
      if(sql.includes('INSERT INTO facturations_bank_reconciliations')){
        return {rows:[{id:'55555555-5555-4555-8555-555555555555',reconciled_at:'2026-12-14T07:21:00Z'}]};
      }
      return {rows:[]};
    },
    release(){calls.push({sql:'RELEASE'});},
  };
  return {calls,pool:{connect:async()=>client,query:client.query}};
}

test('incoming Interac deposit remains bank evidence only and cannot mark an expense or invoice paid',async()=>{
  const f=fakePool();
  const store=createBankImportStore({pool:f.pool,businessId:'biz-a'});
  const access={sessionToken:TOKEN,ownerId:OWNER};
  const csv='date,description,amount\n2026-12-14,INTERAC E-TRANSFER REF-ABC123 FROM SYNTHETIC CLIENT,575.25\n';

  const imported=await store.importCsv({...access,csv});
  assert.equal(imported.duplicate,false);
  assert.equal(imported.accepted,1);
  assert.equal(imported.persisted,1);

  await assert.rejects(
    ()=>store.reconcile({...access,bankTransactionId:BANK,expenseDraftId:EXPENSE}),
    error=>error && error.code==='BANK_LINE_NOT_EXPENSE' && error.statusCode===422
  );

  assert.equal(
    f.calls.some(c=>c.sql.includes('INSERT INTO facturations_bank_reconciliations')),
    false,
    'positive Interac deposits must not be written to expense reconciliation'
  );
  assert.equal(
    f.calls.some(c=>/facturations_payment_evidence|facturations_payment_evidence_summary/u.test(c.sql)),
    false,
    'bank import/reconciliation must not synthesize payment evidence or a PAID state'
  );
});

test('Interac fingerprint is stable across overlapping statement files, but repeated identical deposits stay distinct',()=>{
  const target='2026-12-14,INTERAC E-TRANSFER REF-ABC123 FROM SYNTHETIC CLIENT,575.25';
  const a=parseBankCsv({businessId:'biz-a',text:'date,description,amount\n'+target+'\n'});
  const b=parseBankCsv({
    businessId:'biz-a',
    text:'date,description,amount\n2026-12-13,UNRELATED,-10.00\n'+target+'\n',
  });
  const repeated=parseBankCsv({
    businessId:'biz-a',
    text:'date,description,amount\n'+target+'\n'+target+'\n',
  });

  assert.equal(a.lines[0].fingerprint,b.lines[1].fingerprint);
  assert.notEqual(repeated.lines[0].fingerprint,repeated.lines[1].fingerprint);
  assert.equal(repeated.lines[0].fingerprint,a.lines[0].fingerprint);
});

test('same Interac date and amount with different reference text cannot collapse to one fingerprint',()=>{
  const a=parseBankCsv({
    businessId:'biz-a',
    text:'date,description,amount\n2026-12-14,INTERAC E-TRANSFER REF-ABC123,575.25\n',
  });
  const b=parseBankCsv({
    businessId:'biz-a',
    text:'date,description,amount\n2026-12-14,INTERAC E-TRANSFER REF-XYZ999,575.25\n',
  });

  assert.notEqual(a.lines[0].fingerprint,b.lines[0].fingerprint);
  assert.equal(a.lines[0].amountCents,b.lines[0].amountCents);
});
