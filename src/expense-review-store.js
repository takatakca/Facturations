'use strict';
const crypto=require('node:crypto');
const {buildExpenseDraft,approveExpenseDraft}=require('./expense-draft');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const CONFIRMED=['date','vendor','subtotalCents','taxes','totalCents'];
class ExpenseReviewStoreError extends Error{constructor(code,statusCode=422){super(code);this.name='ExpenseReviewStoreError';this.code=code;this.statusCode=statusCode;}}
function createExpenseReviewStore({pool,businessId}={}){
 if(!pool||typeof pool.connect!=='function'||typeof pool.query!=='function')throw new TypeError('Dedicated PostgreSQL pool required');
 if(typeof businessId!=='string'||!businessId.trim()||businessId.trim().length>200)throw new TypeError('Dedicated business ID required');
 const tenant=businessId.trim();
 function validateAccess(a){if(!a||typeof a.sessionToken!=='string'||!TOKEN.test(a.sessionToken)||typeof a.ownerId!=='string'||!UUID.test(a.ownerId))throw new ExpenseReviewStoreError('OWNER_SESSION_REQUIRED',401);}
 async function lockOwner(client,a){
  validateAccess(a);
  const digest=crypto.createHash('sha256').update(a.sessionToken,'utf8').digest();
  const r=await client.query('SELECT u.id FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role=\\'OWNER\\' FOR SHARE OF s,u',[tenant,a.ownerId,digest]);
  if(r.rows.length!==1)throw new ExpenseReviewStoreError('OWNER_AUTH_REQUIRED',403);
 }
 async function transaction(work){
  const c=await pool.connect();let begun=false;
  try{await c.query('BEGIN');begun=true;const v=await work(c);await c.query('COMMIT');return v;}
  catch(e){if(begun){try{await c.query('ROLLBACK');}catch{}}throw e;}
  finally{c.release();}
 }
 async function listReceipts(a){
  validateAccess(a);const digest=crypto.createHash('sha256').update(a.sessionToken,'utf8').digest();
  const r=await pool.query(
   'SELECT r.id,r.mime_type,r.size_bytes,r.received_at,d.id AS draft_id,d.revision,d.source,d.vendor,d.expense_date::text AS expense_date,d.subtotal_cents,d.tps_cents,d.tvq_cents,d.total_cents,d.warnings,v.decision AS review_decision,v.reviewed_at '+
   'FROM facturations_receipt_files r LEFT JOIN LATERAL (SELECT x.* FROM facturations_expense_drafts x WHERE x.business_id=r.business_id AND x.receipt_file_id=r.id ORDER BY x.revision DESC LIMIT 1) d ON true '+
   'LEFT JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id '+
   'WHERE r.business_id=$1 AND EXISTS (SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role=\\'OWNER\\') ORDER BY r.received_at DESC,r.id LIMIT 100',
   [tenant,a.ownerId,digest]);
  return r.rows;
 }
 async function createDraft({sessionToken,ownerId,receiptId,fields}={}){
  if(typeof receiptId!=='string'||!UUID.test(receiptId))throw new ExpenseReviewStoreError('INVALID_RECEIPT_ID');
  return transaction(async c=>{
   await lockOwner(c,{sessionToken,ownerId});
   const receipt=await c.query('SELECT fingerprint FROM facturations_receipt_files WHERE business_id=$1 AND id=$2 FOR SHARE',[tenant,receiptId.toLowerCase()]);
   if(!receipt.rows.length)throw new ExpenseReviewStoreError('RECEIPT_NOT_FOUND',404);
   let draft;try{draft=buildExpenseDraft({businessId:tenant,receiptFingerprint:receipt.rows[0].fingerprint,source:'MANUAL_ENTRY',fields});}
   catch(e){throw new ExpenseReviewStoreError(e.code||'INVALID_EXPENSE_DRAFT',422);}
   const rev=await c.query('SELECT COALESCE(MAX(revision),0)+1 AS revision FROM facturations_expense_drafts WHERE business_id=$1 AND receipt_file_id=$2',[tenant,receiptId.toLowerCase()]);
   const inserted=await c.query('INSERT INTO facturations_expense_drafts (business_id,receipt_file_id,revision,source,vendor,expense_date,currency,subtotal_cents,tps_cents,tvq_cents,total_cents,warnings,created_by) VALUES ($1,$2,$3,\\'MANUAL_ENTRY\\',$4,$5,\\'CAD\\',$6,$7,$8,$9,$10,$11) RETURNING id,revision',
    [tenant,receiptId.toLowerCase(),Number(rev.rows[0].revision),draft.vendor,draft.date,draft.subtotalCents,draft.taxes.find(x=>x.code==='TPS')?.cents||0,draft.taxes.find(x=>x.code==='TVQ')?.cents||0,draft.totalCents,[...draft.warnings],ownerId.toLowerCase()]);
   return Object.freeze({id:inserted.rows[0].id,revision:inserted.rows[0].revision,status:'DRAFT_PENDING_REVIEW',booked:false});
  });
 }
 async function recordReview({sessionToken,ownerId,draftId,decision,confirmedFields=[],acknowledgedWarnings=false}={}){
  if(typeof draftId!=='string'||!UUID.test(draftId))throw new ExpenseReviewStoreError('INVALID_DRAFT_ID');
  if(!['APPROVED_FOR_ENTRY_REVIEW','REJECTED'].includes(decision))throw new ExpenseReviewStoreError('INVALID_DECISION');
  if(!Array.isArray(confirmedFields)||confirmedFields.some(x=>!CONFIRMED.includes(x))||new Set(confirmedFields).size!==confirmedFields.length||typeof acknowledgedWarnings!=='boolean')throw new ExpenseReviewStoreError('INVALID_REVIEW');
  return transaction(async c=>{
   await lockOwner(c,{sessionToken,ownerId});
   const found=await c.query('SELECT d.id,d.source,d.vendor,d.expense_date::text AS expense_date,d.currency,d.subtotal_cents,d.tps_cents,d.tvq_cents,d.total_cents,d.warnings,r.fingerprint FROM facturations_expense_drafts d JOIN facturations_receipt_files r ON r.business_id=d.business_id AND r.id=d.receipt_file_id WHERE d.business_id=$1 AND d.id=$2 FOR UPDATE OF d',[tenant,draftId.toLowerCase()]);
   if(!found.rows.length)throw new ExpenseReviewStoreError('DRAFT_NOT_FOUND',404);
   const row=found.rows[0];
   const prior=await c.query('SELECT id FROM facturations_expense_reviews WHERE business_id=$1 AND expense_draft_id=$2',[tenant,draftId.toLowerCase()]);
   if(prior.rows.length)throw new ExpenseReviewStoreError('ALREADY_REVIEWED',409);
   const taxes=[];if(Number(row.tps_cents)>0)taxes.push({code:'TPS',cents:Number(row.tps_cents)});if(Number(row.tvq_cents)>0)taxes.push({code:'TVQ',cents:Number(row.tvq_cents)});
   const draft={businessId:tenant,receiptFingerprint:row.fingerprint,source:row.source,date:row.expense_date,vendor:row.vendor,currency:row.currency,subtotalCents:Number(row.subtotal_cents),taxes,totalCents:Number(row.total_cents),warnings:row.warnings||[],status:'DRAFT_PENDING_REVIEW',booked:false,ledgerEntry:null};
   if(decision==='APPROVED_FOR_ENTRY_REVIEW'){
    const checked=approveExpenseDraft({draft,reviewer:{businessId:tenant,role:'OWNER'},confirmation:{confirmedFields,acknowledgedWarnings}});
    if(!checked.ok)throw new ExpenseReviewStoreError(checked.reason,422);
   }
   const inserted=await c.query('INSERT INTO facturations_expense_reviews (business_id,expense_draft_id,reviewed_by,decision,confirmed_fields,acknowledged_warnings) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,decision,reviewed_at',
    [tenant,draftId.toLowerCase(),ownerId.toLowerCase(),decision,decision==='REJECTED'?[]:confirmedFields,acknowledgedWarnings?[...(row.warnings||[])]:[]]);
   return Object.freeze({id:inserted.rows[0].id,decision:inserted.rows[0].decision,reviewedAt:inserted.rows[0].reviewed_at,booked:false,ledgerEntry:null});
  });
 }
 return Object.freeze({listReceipts,createDraft,recordReview});
}
module.exports={createExpenseReviewStore,ExpenseReviewStoreError,CONFIRMED};
