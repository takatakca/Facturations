'use strict';
const {readForPosting}=require('./expense-approval-read');

const crypto=require('node:crypto');
const {parseBankCsv}=require('./bank-csv-import');
const {looksLikeOfx,ofxToCsv}=require('./bank-ofx-import');
const {suggestBankMatch}=require('./expense-draft');
const {withTenantTransaction}=require('./tenant-transaction');

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const MAX_IMPORT_BYTES=2*1024*1024;

class BankImportStoreError extends Error{
  constructor(code,statusCode=422){super(code);this.name='BankImportStoreError';this.code=code;this.statusCode=statusCode;}
}

function createBankImportStore({pool,businessId}={}){
  if(!pool||typeof pool.connect!=='function')throw new TypeError('Dedicated PostgreSQL pool required');
  if(typeof businessId!=='string'||!businessId.trim()||businessId.trim().length>200)throw new TypeError('Dedicated business ID required');
  const tenant=businessId.trim();

  function validateAccess(a){
    if(!a||typeof a.sessionToken!=='string'||!TOKEN.test(a.sessionToken)||typeof a.ownerId!=='string'||!UUID.test(a.ownerId)){
      throw new BankImportStoreError('OWNER_SESSION_REQUIRED',401);
    }
  }
  async function assertOwner(client,a){
    validateAccess(a);
    const digest=crypto.createHash('sha256').update(a.sessionToken,'utf8').digest();
    const r=await client.query(
      "SELECT u.id FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",
      [tenant,a.ownerId,digest]);
    if(r.rows.length!==1)throw new BankImportStoreError('OWNER_AUTH_REQUIRED',403);
  }
  async function transaction(work){return withTenantTransaction(pool,tenant,work);}

  async function importCsv({sessionToken,ownerId,csv}={}){
    const access={sessionToken,ownerId};validateAccess(access);
    if(typeof csv!=='string'||csv.length===0||Buffer.byteLength(csv,'utf8')>MAX_IMPORT_BYTES){
      throw new BankImportStoreError('INVALID_IMPORT_SIZE');
    }
    let parsed;
    try{parsed=parseBankCsv({businessId:tenant,text:looksLikeOfx(csv)?ofxToCsv(csv):csv});}
    catch(error){throw new BankImportStoreError(error.code||'INVALID_BANK_CSV',422);}
    const zeroLines=parsed.lines.filter(line=>line.amountCents===0);
    const acceptedLines=parsed.lines.filter(line=>line.amountCents!==0);
    const rejectedCount=parsed.rejected.length+zeroLines.length;
    const fileFingerprint=crypto.createHash('sha256').update(csv,'utf8').digest('hex');
    return transaction(async c=>{
      await assertOwner(c,access);
      const prior=await c.query(
        'SELECT id,accepted_count,rejected_count FROM facturations_bank_imports WHERE business_id=$1 AND file_fingerprint=$2',
        [tenant,fileFingerprint]);
      if(prior.rows.length)return Object.freeze({id:prior.rows[0].id,duplicate:true,accepted:prior.rows[0].accepted_count,rejected:prior.rows[0].rejected_count});
      const inserted=await c.query(
        "INSERT INTO facturations_bank_imports (business_id,file_fingerprint,source_format,currency,accepted_count,rejected_count,imported_by) VALUES ($1,$2,'CSV','CAD',$3,$4,$5) ON CONFLICT (business_id,file_fingerprint) DO NOTHING RETURNING id",
        [tenant,fileFingerprint,acceptedLines.length,rejectedCount,ownerId.toLowerCase()]);
      if(!inserted.rows.length){
        const found=await c.query(
          'SELECT id,accepted_count,rejected_count FROM facturations_bank_imports WHERE business_id=$1 AND file_fingerprint=$2',
          [tenant,fileFingerprint]);
        if(!found.rows.length)throw new BankImportStoreError('IMPORT_IDEMPOTENCY_UNAVAILABLE',503);
        return Object.freeze({id:found.rows[0].id,duplicate:true,accepted:found.rows[0].accepted_count,rejected:found.rows[0].rejected_count});
      }
      const importId=inserted.rows[0].id;
      let persisted=0;
      for(const line of acceptedLines){
        const row=await c.query(
          'INSERT INTO facturations_bank_transactions (business_id,bank_import_id,fingerprint,transaction_date,description,amount_cents,currency) VALUES ($1,$2,$3,$4,$5,$6,\'CAD\') ON CONFLICT (business_id,fingerprint) DO NOTHING RETURNING id',
          [tenant,importId,line.fingerprint,line.date,line.description,line.amountCents]);
        if(row.rows.length)persisted+=1;
      }
      return Object.freeze({id:importId,duplicate:false,accepted:acceptedLines.length,rejected:rejectedCount,persisted});
    });
  }

  async function listForReconciliation(access){
    validateAccess(access);
    const digest=crypto.createHash('sha256').update(access.sessionToken,'utf8').digest();
    return withTenantTransaction(pool,tenant,async client=>{
      const owner=await client.query(
      "SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",
      [tenant,access.ownerId,digest]);
      if(!owner.rows.length)throw new BankImportStoreError('OWNER_AUTH_REQUIRED',403);
      const transactions=await client.query(
        'SELECT t.id,t.transaction_date::text AS date,t.description,t.amount_cents,t.currency,i.imported_at FROM facturations_bank_transactions t JOIN facturations_bank_imports i ON i.business_id=t.business_id AND i.id=t.bank_import_id LEFT JOIN facturations_bank_reconciliations r ON r.business_id=t.business_id AND r.bank_transaction_id=t.id WHERE t.business_id=$1 AND r.id IS NULL ORDER BY t.transaction_date DESC,t.id LIMIT 200',
        [tenant]);
      const expenses=await client.query(
        `SELECT d.id,d.expense_date::text AS date,d.vendor,d.total_cents,d.currency FROM facturations_expense_drafts d JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id WHERE d.business_id=$1 AND v.decision='APPROVED_FOR_ENTRY_REVIEW'
          AND NOT EXISTS (
            SELECT 1 FROM facturations_expense_drafts other
            JOIN facturations_expense_reviews approval
              ON approval.business_id=other.business_id AND approval.expense_draft_id=other.id
            WHERE other.business_id=d.business_id AND other.receipt_file_id=d.receipt_file_id
              AND other.id<>d.id AND approval.decision='APPROVED_FOR_ENTRY_REVIEW'
          )
          AND NOT EXISTS (SELECT 1 FROM facturations_bank_reconciliations r WHERE r.business_id=d.business_id AND r.expense_draft_id=d.id) ORDER BY d.expense_date DESC,d.id LIMIT 200`,
        [tenant]);
      return Object.freeze({transactions:transactions.rows,expenses:expenses.rows});
    });
  }

  async function getImportSummary({sessionToken,ownerId,importId}={}){
    return withTenantTransaction(pool,tenant,async client=>{
    const access={sessionToken,ownerId};validateAccess(access);
    if(typeof importId!=='string'||!UUID.test(importId)){
      throw new BankImportStoreError('INVALID_IMPORT_ID');
    }
    const digest=crypto.createHash('sha256').update(sessionToken,'utf8').digest();
    const owner=await client.query(
      "SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",
      [tenant,ownerId,digest]);
    if(!owner.rows.length)throw new BankImportStoreError('OWNER_AUTH_REQUIRED',403);
    const found=await client.query(
      `SELECT i.id,i.accepted_count,i.rejected_count,
              count(t.id)::int AS persisted_count
         FROM facturations_bank_imports i
         LEFT JOIN facturations_bank_transactions t
           ON t.business_id=i.business_id AND t.bank_import_id=i.id
        WHERE i.business_id=$1 AND i.id=$2
        GROUP BY i.id,i.accepted_count,i.rejected_count`,
      [tenant,importId.toLowerCase()]);
    if(!found.rows.length)throw new BankImportStoreError('IMPORT_NOT_FOUND',404);
    return Object.freeze({
      id:found.rows[0].id,
      accepted:Number(found.rows[0].accepted_count),
      rejected:Number(found.rows[0].rejected_count),
      persisted:Number(found.rows[0].persisted_count),
    });
    });
  }

  async function getReconciliationSummary({sessionToken,ownerId,reconciliationId}={}){
    return withTenantTransaction(pool,tenant,async client=>{
    const access={sessionToken,ownerId};validateAccess(access);
    if(typeof reconciliationId!=='string'||!UUID.test(reconciliationId)){
      throw new BankImportStoreError('INVALID_RECONCILIATION_ID');
    }
    const digest=crypto.createHash('sha256').update(sessionToken,'utf8').digest();
    const owner=await client.query(
      "SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",
      [tenant,ownerId,digest]);
    if(!owner.rows.length)throw new BankImportStoreError('OWNER_AUTH_REQUIRED',403);
    const found=await client.query(
      'SELECT id,bank_transaction_id,expense_draft_id,matched_amount_cents,reconciled_at FROM facturations_bank_reconciliations WHERE business_id=$1 AND id=$2',
      [tenant,reconciliationId.toLowerCase()]);
    if(!found.rows.length)throw new BankImportStoreError('RECONCILIATION_NOT_FOUND',404);
    const row=found.rows[0];
    const amount=Number(row.matched_amount_cents);
    const reconciledAt=row.reconciled_at instanceof Date?row.reconciled_at.toISOString():row.reconciled_at;
    if(typeof row.id!=='string'||!UUID.test(row.id)||typeof row.bank_transaction_id!=='string'||!UUID.test(row.bank_transaction_id)||
       typeof row.expense_draft_id!=='string'||!UUID.test(row.expense_draft_id)||!Number.isSafeInteger(amount)||amount<=0||
       typeof reconciledAt!=='string'||Number.isNaN(Date.parse(reconciledAt))){
      throw new BankImportStoreError('RECONCILIATION_STORAGE_INVALID',503);
    }
    return Object.freeze({
      id:row.id.toLowerCase(),
      bankTransactionId:row.bank_transaction_id.toLowerCase(),
      expenseDraftId:row.expense_draft_id.toLowerCase(),
      matchedAmountCents:amount,
      reconciledAt,
    });
    });
  }

  async function reconcile({sessionToken,ownerId,bankTransactionId,expenseDraftId}={}){
    const access={sessionToken,ownerId};validateAccess(access);
    if(typeof bankTransactionId!=='string'||!UUID.test(bankTransactionId)||typeof expenseDraftId!=='string'||!UUID.test(expenseDraftId)){
      throw new BankImportStoreError('INVALID_RECONCILIATION');
    }
    return transaction(async c=>{
      await assertOwner(c,access);
      const bank=await c.query(
        'SELECT id,transaction_date::text AS date,description,amount_cents FROM facturations_bank_transactions WHERE business_id=$1 AND id=$2',
        [tenant,bankTransactionId.toLowerCase()]);
      const expense=await readForPosting(c,tenant,expenseDraftId.toLowerCase(),()=>assertOwner(c,access));
      if(!bank.rows.length||!expense.rows.length)throw new BankImportStoreError('RECONCILIATION_TARGET_NOT_FOUND',404);
      const b=bank.rows[0],e=expense.rows[0];
      if(e.decision!=='APPROVED_FOR_ENTRY_REVIEW')throw new BankImportStoreError('EXPENSE_NOT_APPROVED',409);
    if(e.multiple_approvals!==false)throw new BankImportStoreError('MULTIPLE_RECEIPT_APPROVALS',409);
      if(Number(b.amount_cents)>=0)throw new BankImportStoreError('BANK_LINE_NOT_EXPENSE',422);
      const suggestion=suggestBankMatch({businessId:tenant,
        bankLine:{businessId:tenant,date:b.date,amountCents:Math.abs(Number(b.amount_cents)),description:b.description},
        expense:{businessId:tenant,date:e.date,totalCents:Number(e.total_cents),vendor:e.vendor}});
      if(!suggestion.suggest)throw new BankImportStoreError('MATCH_EVIDENCE_INSUFFICIENT',422);
      const inserted=await c.query(
        'INSERT INTO facturations_bank_reconciliations (business_id,bank_transaction_id,expense_draft_id,matched_amount_cents,reconciled_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id,reconciled_at',
        [tenant,b.id,e.id,Math.abs(Number(b.amount_cents)),ownerId.toLowerCase()]);
      if(!inserted.rows.length)throw new BankImportStoreError('ALREADY_RECONCILED',409);
      return Object.freeze({id:inserted.rows[0].id,reconciledAt:inserted.rows[0].reconciled_at,ledgerPosted:false});
    });
  }

  return Object.freeze({importCsv,listForReconciliation,getImportSummary,getReconciliationSummary,reconcile});
}
module.exports={createBankImportStore,BankImportStoreError,MAX_IMPORT_BYTES};
