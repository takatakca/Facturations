'use strict';

const { withTenantTransaction } = require('./tenant-transaction');

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const FINGERPRINT=/^[a-f0-9]{64}$/;
const OBJECT_KEY=/^[a-f0-9]{64}$/;
const KEY_ID=/^[A-Za-z0-9._-]{1,64}$/;

class ReceiptFileStoreError extends Error {
  constructor(code,statusCode=422){super(code);this.name='ReceiptFileStoreError';this.code=code;this.statusCode=statusCode;}
}

function createReceiptFileStore({pool,businessId}={}){
  if(!pool||typeof pool.connect!=='function')throw new TypeError('Dedicated PostgreSQL pool required');
  if(typeof businessId!=='string'||!businessId.trim()||businessId.trim().length>200)throw new TypeError('Dedicated business ID required');
  const tenant=businessId.trim();

  function fingerprint(value){if(typeof value!=='string'||!FINGERPRINT.test(value))throw new ReceiptFileStoreError('INVALID_RECEIPT_FINGERPRINT');return value;}
  function receiptId(value){if(typeof value!=='string'||!UUID.test(value))throw new ReceiptFileStoreError('INVALID_RECEIPT_ID');return value.toLowerCase();}

  async function selectByFingerprint(client,value){
    const result=await client.query(
      `SELECT id,fingerprint,mime_type,size_bytes,object_key,encryption_key_id,received_at
         FROM facturations_receipt_files WHERE business_id=$1 AND fingerprint=$2`,
      [tenant,fingerprint(value)]);
    return result.rows[0]||null;
  }

  async function findByFingerprint(value){
    const fp=fingerprint(value);
    return withTenantTransaction(pool,tenant,client=>selectByFingerprint(client,fp));
  }

  async function recordReceipt({fingerprint:fp,mimeType,sizeBytes,objectKey,encryptionKeyId,receivedBy}={}){
    fingerprint(fp);
    if(!['application/pdf','image/jpeg','image/png'].includes(mimeType)||
       !Number.isInteger(sizeBytes)||sizeBytes<8||sizeBytes>15728640||
       typeof objectKey!=='string'||!OBJECT_KEY.test(objectKey)||
       typeof encryptionKeyId!=='string'||!KEY_ID.test(encryptionKeyId)||
       typeof receivedBy!=='string'||!UUID.test(receivedBy)){
      throw new ReceiptFileStoreError('INVALID_RECEIPT_METADATA');
    }
    return withTenantTransaction(pool,tenant,async client=>{
      const inserted=await client.query(
      `INSERT INTO facturations_receipt_files
         (business_id,fingerprint,mime_type,size_bytes,object_key,encryption_key_id,received_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (business_id,fingerprint) DO NOTHING
       RETURNING id,fingerprint,mime_type,size_bytes,received_at`,
      [tenant,fp,mimeType,sizeBytes,objectKey,encryptionKeyId,receivedBy.toLowerCase()]);
      if(inserted.rows.length)return Object.freeze({receipt:inserted.rows[0],created:true});
      const existing=await selectByFingerprint(client,fp);
    // Another writer can win the insert after the initial lookup. Reuse its
    // record only when it describes the authenticated object we just found.
    if(!existing||existing.object_key!==objectKey||existing.encryption_key_id!==encryptionKeyId||
       existing.mime_type!==mimeType||existing.size_bytes!==sizeBytes||existing.fingerprint!==fp){
      throw new ReceiptFileStoreError('RECEIPT_RECORD_UNAVAILABLE',503);
    }
      return Object.freeze({receipt:existing,created:false});
    });
  }

  async function getReceipt(id){
    const normalizedId=receiptId(id);
    return withTenantTransaction(pool,tenant,async client=>{
      const result=await client.query(
      `SELECT id,fingerprint,mime_type,size_bytes,object_key,encryption_key_id,received_at
         FROM facturations_receipt_files WHERE business_id=$1 AND id=$2`,
      [tenant,normalizedId]);
      return result.rows[0]||null;
    });
  }

  return Object.freeze({findByFingerprint,recordReceipt,getReceipt});
}

module.exports={createReceiptFileStore,ReceiptFileStoreError};
