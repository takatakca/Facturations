'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {createReceiptFileStore,ReceiptFileStoreError}=require('../src/receipt-file-store');

const ID='11111111-1111-4111-8111-111111111111';
const FP='a'.repeat(64);
const row={id:ID,fingerprint:FP,object_key:'b'.repeat(64),encryption_key_id:'k1',mime_type:'application/pdf',size_bytes:20,received_at:new Date('2026-12-08T00:00:00Z')};

test('receipt metadata is tenant scoped and duplicate insert returns existing row in one tenant transaction',async()=>{
  const calls=[];let releases=0;
  const client={async query(sql,values){calls.push({sql,values});if(sql.includes("set_config('app.business_id'"))return {rows:[{business_id:values[0]}]};if(sql.includes('INSERT INTO facturations_receipt_files'))return {rows:[]};return {rows:[row]};},release(error){assert.equal(error,null);releases++;}};
  const pool={async connect(){return client;}};
  const store=createReceiptFileStore({pool,businessId:'biz-one'});
  const result=await store.recordReceipt({fingerprint:FP,mimeType:'application/pdf',sizeBytes:20,
    objectKey:'b'.repeat(64),encryptionKeyId:'k1',receivedBy:ID});
  assert.equal(result.created,false);assert.equal(result.receipt.id,ID);
  assert.deepEqual(calls.map(c=>c.sql),['BEGIN',"SELECT set_config('app.business_id', $1, true) AS business_id",calls[2].sql,calls[3].sql,'COMMIT']);
  assert.match(calls[2].sql,/ON CONFLICT \(business_id,fingerprint\) DO NOTHING/);
  assert.ok(calls.slice(2,4).every(c=>c.values[0]==='biz-one'));
  assert.equal(releases,1);
});
test('receipt metadata rejects invalid IDs, MIME, sizes and key references',async()=>{
  let connects=0;const store=createReceiptFileStore({pool:{async connect(){connects++;return {async query(){return {rows:[]};},release(){}};}},businessId:'biz-one'});
  await assert.rejects(()=>store.recordReceipt({fingerprint:FP,mimeType:'text/plain',sizeBytes:20,
    objectKey:'b'.repeat(64),encryptionKeyId:'k1',receivedBy:ID}),{code:'INVALID_RECEIPT_METADATA'});
  await assert.rejects(()=>store.getReceipt('bad'),{code:'INVALID_RECEIPT_ID'});
  assert.equal(connects,0);
});

test('a conflicting upload cannot confirm different metadata after a concurrent insert',async()=>{
  for(const mismatch of [{encryption_key_id:'k2'},{object_key:'c'.repeat(64)},{size_bytes:19},{mime_type:'image/png'}]){
    const client={async query(sql,values=[]){
      if(sql.includes("set_config('app.business_id'"))return {rows:[{business_id:values[0]}]};
      if(sql.includes('INSERT INTO'))return {rows:[]};
      if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
      assert.match(sql,/object_key,encryption_key_id/);
      return {rows:[{...row,...mismatch}]};
    },release(){}};
    const pool={async connect(){return client;}};
    const store=createReceiptFileStore({pool,businessId:'biz-one'});
    await assert.rejects(store.recordReceipt({fingerprint:FP,mimeType:'application/pdf',sizeBytes:20,
      objectKey:row.object_key,encryptionKeyId:'k1',receivedBy:ID}),{code:'RECEIPT_RECORD_UNAVAILABLE',statusCode:503});
  }
});
