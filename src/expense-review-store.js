'use strict';
const crypto=require('node:crypto');
const {lockReceipt}=require('./expense-approval-read');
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
 async function requireOwner(client,a){
  validateAccess(a);
  const digest=crypto.createHash('sha256').update(a.sessionToken,'utf8').digest();
  const r=await client.query('SELECT u.id FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role=\'OWNER\'',[tenant,a.ownerId,digest]);
  if(r.rows.length!==1)throw new ExpenseReviewStoreError('OWNER_AUTH_REQUIRED',403);
 }
 // A receipt's rows are append-only. Both writers serialize on the same key
 // without granting UPDATE on the receipt, draft or review tables. Take a fresh
 // snapshot after waiting, including the OWNER session and any older approval.
 async function lockReceiptHistory(c,access,receiptId){
  await lockReceipt(c,tenant,receiptId);
  await requireOwner(c,access);
  const result=await c.query(
   `SELECT x.id,x.revision,v.decision,
           bool_or(v.decision='APPROVED_FOR_ENTRY_REVIEW') OVER () AS has_approval
      FROM facturations_expense_drafts x
      LEFT JOIN facturations_expense_reviews v
        ON v.business_id=x.business_id AND v.expense_draft_id=x.id
     WHERE x.business_id=$1 AND x.receipt_file_id=$2
     ORDER BY x.revision DESC LIMIT 1`,[tenant,receiptId]);
  return result.rows[0];
 }
 async function transaction(work){
  const c=await pool.connect();let begun=false;
  try{await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');begun=true;const v=await work(c);await c.query('COMMIT');return v;}
  catch(e){if(begun){try{await c.query('ROLLBACK');}catch{}}throw e;}
  finally{c.release();}
 }
 async function listReceipts(a){
  validateAccess(a);const digest=crypto.createHash('sha256').update(a.sessionToken,'utf8').digest();
  const r=await pool.query(
   'SELECT r.id,r.mime_type,r.size_bytes,r.received_at,d.id AS draft_id,d.revision,d.source,d.vendor,d.expense_date::text AS expense_date,d.subtotal_cents,d.tps_cents,d.tvq_cents,d.total_cents,d.warnings,v.decision AS review_decision,v.reviewed_at, '+
   `EXISTS (SELECT 1 FROM facturations_expense_drafts prior
       JOIN facturations_expense_reviews approved
         ON approved.business_id=prior.business_id AND approved.expense_draft_id=prior.id
       WHERE prior.business_id=r.business_id AND prior.receipt_file_id=r.id
         AND prior.revision<d.revision AND approved.decision='APPROVED_FOR_ENTRY_REVIEW') AS prior_approval `+
   'FROM facturations_receipt_files r LEFT JOIN LATERAL (SELECT x.* FROM facturations_expense_drafts x WHERE x.business_id=r.business_id AND x.receipt_file_id=r.id ORDER BY x.revision DESC LIMIT 1) d ON true '+
   'LEFT JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id '+
   'WHERE r.business_id=$1 AND EXISTS (SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role=\'OWNER\') ORDER BY r.received_at DESC,r.id LIMIT 100',
   [tenant,a.ownerId,digest]);
  return r.rows;
 }
 // One read-only snapshot across the tenant, independent of either screen's pagination.
 // An unreconciled debit is a prompt to check evidence, never proof that a file is missing.
 async function receiptSummary(access){
  validateAccess(access);
  const digest=crypto.createHash('sha256').update(access.sessionToken,'utf8').digest();
  const result=await pool.query(
   `WITH owner_session AS (
      SELECT s.business_id FROM facturations_staff_sessions s
      JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id
      WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3
        AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
        AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'
    ), latest AS (
      SELECT DISTINCT ON (r.id) r.id, d.vendor, d.expense_date, d.currency, d.total_cents,
             v.decision,
             count(*) FILTER (WHERE v.decision='APPROVED_FOR_ENTRY_REVIEW')
               OVER (PARTITION BY r.id) AS approvals
      FROM facturations_receipt_files r
      JOIN owner_session o ON o.business_id=r.business_id
      LEFT JOIN facturations_expense_drafts d ON d.business_id=r.business_id AND d.receipt_file_id=r.id
      LEFT JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id
      WHERE r.business_id=$1
      ORDER BY r.id,d.revision DESC
    ), candidates AS (
      SELECT 1 FROM latest
      WHERE vendor IS NOT NULL AND decision IS DISTINCT FROM 'REJECTED'
      GROUP BY lower(btrim(vendor)),expense_date,currency,total_cents
      HAVING count(*)>1
    )
    SELECT (SELECT count(*)::int FROM facturations_bank_transactions b
             WHERE b.business_id=o.business_id AND b.amount_cents<0 AND NOT EXISTS (
               SELECT 1 FROM facturations_bank_reconciliations m
               WHERE m.business_id=b.business_id AND m.bank_transaction_id=b.id
             )) AS "unmatchedDebits",
           (SELECT count(*)::int FROM latest WHERE approvals=0) AS "unreviewedReceipts",
           (SELECT count(*)::int FROM candidates) AS "duplicateGroups",
           (SELECT count(*)::int FROM latest WHERE approvals>1) AS "multipleApprovals"
    FROM owner_session o`,[tenant,access.ownerId,digest]);
  if(result.rows.length!==1)throw new ExpenseReviewStoreError('OWNER_AUTH_REQUIRED',403);
  return Object.freeze(result.rows[0]);
 }
 async function createDraft({sessionToken,ownerId,receiptId,previousDraftId=null,fields}={}){
  if(typeof receiptId!=='string'||!UUID.test(receiptId))throw new ExpenseReviewStoreError('INVALID_RECEIPT_ID');
  if(previousDraftId!==null&&(typeof previousDraftId!=='string'||!UUID.test(previousDraftId)))throw new ExpenseReviewStoreError('INVALID_PREVIOUS_DRAFT_ID');
  return transaction(async c=>{
   await requireOwner(c,{sessionToken,ownerId});
   const receipt=await c.query('SELECT fingerprint FROM facturations_receipt_files WHERE business_id=$1 AND id=$2',[tenant,receiptId.toLowerCase()]);
   if(!receipt.rows.length)throw new ExpenseReviewStoreError('RECEIPT_NOT_FOUND',404);
   let draft;try{draft=buildExpenseDraft({businessId:tenant,receiptFingerprint:receipt.rows[0].fingerprint,source:'MANUAL_ENTRY',fields});}
   catch(e){throw new ExpenseReviewStoreError(e.code||'INVALID_EXPENSE_DRAFT',422);}
   const latest=await lockReceiptHistory(c,{sessionToken,ownerId},receiptId.toLowerCase());
   if(latest?.has_approval)throw new ExpenseReviewStoreError('RECEIPT_ALREADY_APPROVED',409);
   if(latest&&latest.decision!=='REJECTED')throw new ExpenseReviewStoreError('EXPENSE_DRAFT_PENDING',409);
   // A stale first submission must not become a correction after a rejection.
   if(latest?.id!==previousDraftId?.toLowerCase())throw new ExpenseReviewStoreError('STALE_EXPENSE_DRAFT',409);
   const revision=(latest?.revision??0)+1;
   const inserted=await c.query('INSERT INTO facturations_expense_drafts (business_id,receipt_file_id,revision,source,vendor,expense_date,currency,subtotal_cents,tps_cents,tvq_cents,total_cents,warnings,created_by) VALUES ($1,$2,$3,\'MANUAL_ENTRY\',$4,$5,\'CAD\',$6,$7,$8,$9,$10,$11) RETURNING id,revision',
    [tenant,receiptId.toLowerCase(),revision,draft.vendor,draft.date,draft.subtotalCents,draft.taxes.find(x=>x.code==='TPS')?.cents||0,draft.taxes.find(x=>x.code==='TVQ')?.cents||0,draft.totalCents,[...draft.warnings],ownerId.toLowerCase()]);
   return Object.freeze({id:inserted.rows[0].id,revision:inserted.rows[0].revision,status:'DRAFT_PENDING_REVIEW',booked:false});
  });
 }
 async function recordReview({sessionToken,ownerId,draftId,decision,confirmedFields=[],acknowledgedWarnings=false}={}){
  if(typeof draftId!=='string'||!UUID.test(draftId))throw new ExpenseReviewStoreError('INVALID_DRAFT_ID');
  if(!['APPROVED_FOR_ENTRY_REVIEW','REJECTED'].includes(decision))throw new ExpenseReviewStoreError('INVALID_DECISION');
  if(!Array.isArray(confirmedFields)||confirmedFields.some(x=>!CONFIRMED.includes(x))||new Set(confirmedFields).size!==confirmedFields.length||typeof acknowledgedWarnings!=='boolean')throw new ExpenseReviewStoreError('INVALID_REVIEW');
  return transaction(async c=>{
   await requireOwner(c,{sessionToken,ownerId});
   const found=await c.query('SELECT d.id,d.receipt_file_id,d.source,d.vendor,d.expense_date::text AS expense_date,d.currency,d.subtotal_cents,d.tps_cents,d.tvq_cents,d.total_cents,d.warnings,r.fingerprint FROM facturations_expense_drafts d JOIN facturations_receipt_files r ON r.business_id=d.business_id AND r.id=d.receipt_file_id WHERE d.business_id=$1 AND d.id=$2',[tenant,draftId.toLowerCase()]);
   if(!found.rows.length)throw new ExpenseReviewStoreError('DRAFT_NOT_FOUND',404);
   const row=found.rows[0];
   const latest=await lockReceiptHistory(c,{sessionToken,ownerId},row.receipt_file_id);
   if(latest?.id!==row.id)throw new ExpenseReviewStoreError('STALE_EXPENSE_DRAFT',409);
   if(latest.decision)throw new ExpenseReviewStoreError('ALREADY_REVIEWED',409);
   if(latest.has_approval&&decision==='APPROVED_FOR_ENTRY_REVIEW')throw new ExpenseReviewStoreError('RECEIPT_ALREADY_APPROVED',409);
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
 return Object.freeze({listReceipts,receiptSummary,createDraft,recordReview});
}
module.exports={createExpenseReviewStore,ExpenseReviewStoreError,CONFIRMED};
