'use strict';
const {readForPosting}=require('./expense-approval-read');
const crypto=require('node:crypto');

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const TYPES=new Set(['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE']);
const DATE=/^\d{4}-\d{2}-\d{2}$/;

class GeneralLedgerError extends Error{
  constructor(code,statusCode=422){super(code);this.name='GeneralLedgerError';this.code=code;this.statusCode=statusCode;}
}
function validDate(value){if(typeof value!=='string'||!DATE.test(value))throw new GeneralLedgerError('INVALID_REPORT_DATE');const d=new Date(value+'T00:00:00Z');if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==value)throw new GeneralLedgerError('INVALID_REPORT_DATE');return value;}
function asBigInt(value){try{return BigInt(String(value??0));}catch{throw new GeneralLedgerError('INVALID_LEDGER_TOTAL',503);}}
function createGeneralLedgerStore({pool,businessId}={}){
 if(!pool||typeof pool.connect!=='function'||typeof pool.query!=='function')throw new TypeError('Dedicated PostgreSQL pool required');
 if(typeof businessId!=='string'||!businessId.trim()||businessId.trim().length>200)throw new TypeError('Dedicated business ID required');
 const tenant=businessId.trim();
 function validateAccess(a){if(!a||typeof a.sessionToken!=='string'||!TOKEN.test(a.sessionToken)||typeof a.ownerId!=='string'||!UUID.test(a.ownerId))throw new GeneralLedgerError('OWNER_SESSION_REQUIRED',401);}
 async function assertOwner(client,a){validateAccess(a);const digest=crypto.createHash('sha256').update(a.sessionToken,'utf8').digest();const r=await client.query("SELECT u.id FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER' FOR SHARE OF s,u",[tenant,a.ownerId,digest]);if(r.rows.length!==1)throw new GeneralLedgerError('OWNER_AUTH_REQUIRED',403);}
 async function tx(work){const c=await pool.connect();let begun=false;try{await c.query('BEGIN');begun=true;const value=await work(c);await c.query('COMMIT');return value;}catch(e){if(begun){try{await c.query('ROLLBACK');}catch{}}throw e;}finally{c.release();}}
 async function createAccount({sessionToken,ownerId,code,name,type}={}){
  const access={sessionToken,ownerId};if(typeof code!=='string'||! /^[A-Za-z0-9._-]{1,32}$/.test(code.trim())||typeof name!=='string'||name.trim().length<1||name.trim().length>120||!TYPES.has(type))throw new GeneralLedgerError('INVALID_LEDGER_ACCOUNT');
  const accountCode=code.trim().toUpperCase(),accountName=name.normalize('NFC').trim().replace(/\s+/g,' '),normalBalance=['ASSET','EXPENSE'].includes(type)?'DEBIT':'CREDIT';
  return tx(async c=>{await assertOwner(c,access);let r;try{r=await c.query('INSERT INTO facturations_ledger_accounts (business_id,account_code,account_name,account_type,normal_balance,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,account_code,account_name,account_type,normal_balance,created_at',[tenant,accountCode,accountName,type,normalBalance,ownerId.toLowerCase()]);}catch(error){if(error.code==='23505')throw new GeneralLedgerError('ACCOUNT_CODE_EXISTS',409);throw error;}return r.rows[0];});
 }
 async function postExpense({sessionToken,ownerId,expenseDraftId,debitAccountId,creditAccountId,confirmation}={}){
  const access={sessionToken,ownerId};validateAccess(access);
  if(!UUID.test(expenseDraftId||'')||!UUID.test(debitAccountId||'')||!UUID.test(creditAccountId||'')||confirmation!=='POST_APPROVED_EXPENSE')throw new GeneralLedgerError('INVALID_POSTING_CONFIRMATION');
  return tx(async c=>{
   await assertOwner(c,access);
   const expense=await readForPosting(c,tenant,expenseDraftId.toLowerCase(),()=>assertOwner(c,access));
   if(!expense.rows.length)throw new GeneralLedgerError('APPROVED_EXPENSE_NOT_FOUND',404);
   const e=expense.rows[0];if(e.decision!=='APPROVED_FOR_ENTRY_REVIEW'||e.currency!=='CAD')throw new GeneralLedgerError('EXPENSE_NOT_APPROVED',409);
    if(e.multiple_approvals!==false)throw new GeneralLedgerError('MULTIPLE_RECEIPT_APPROVALS',409);
   const amount=asBigInt(e.total_cents);if(amount<=0n||amount>999999999999n)throw new GeneralLedgerError('INVALID_EXPENSE_TOTAL');
   const existing=await c.query("SELECT id FROM facturations_journal_entries WHERE business_id=$1 AND source_type='EXPENSE' AND source_id=$2",[tenant,e.id]);
   if(existing.rows.length)throw new GeneralLedgerError('EXPENSE_ALREADY_POSTED',409);
   const accounts=await c.query('SELECT id,account_type FROM facturations_ledger_accounts WHERE business_id=$1 AND id=ANY($2::uuid[])',[tenant,[debitAccountId.toLowerCase(),creditAccountId.toLowerCase()]]);
   if(accounts.rows.length!==2)throw new GeneralLedgerError('LEDGER_ACCOUNT_NOT_FOUND',404);
   const debit=accounts.rows.find(a=>a.id.toLowerCase()===debitAccountId.toLowerCase());
   const credit=accounts.rows.find(a=>a.id.toLowerCase()===creditAccountId.toLowerCase());
   if(!debit||debit.account_type!=='EXPENSE'||!credit||!['ASSET','LIABILITY'].includes(credit.account_type))throw new GeneralLedgerError('INVALID_EXPENSE_ACCOUNT_PAIR');
   let entry;try{entry=await c.query("INSERT INTO facturations_journal_entries (business_id,entry_date,source_type,source_id,description,currency,created_by) VALUES ($1,$2,'EXPENSE',$3,$4,'CAD',$5) RETURNING id,entry_number,entry_date::text AS entry_date,description",[tenant,e.date,e.id,'Dépense — '+e.vendor,ownerId.toLowerCase()]);}catch(error){if(error.code==='23505')throw new GeneralLedgerError('EXPENSE_ALREADY_POSTED',409);throw error;}
   const id=entry.rows[0].id;
   await c.query('INSERT INTO facturations_journal_lines (business_id,journal_entry_id,account_id,line_number,debit_cents,credit_cents,description) VALUES ($1,$2,$3,1,$4,0,$5) ',[tenant,id,debitAccountId.toLowerCase(),amount.toString(),e.vendor]);
   await c.query('INSERT INTO facturations_journal_lines (business_id,journal_entry_id,account_id,line_number,debit_cents,credit_cents,description) VALUES ($1,$2,$3,2,0,$4,$5)',[tenant,id,creditAccountId.toLowerCase(),amount.toString(),e.vendor]);
   const posting=await c.query('INSERT INTO facturations_journal_postings (business_id,journal_entry_id,posted_by) VALUES ($1,$2,$3) RETURNING id,posted_at',[tenant,id,ownerId.toLowerCase()]);
   return Object.freeze({id,entryNumber:String(entry.rows[0].entry_number),entryDate:entry.rows[0].entry_date,description:entry.rows[0].description,amountCents:amount.toString(),postedAt:posting.rows[0].posted_at,sourceType:'EXPENSE'});
  });
 }
 async function getReport({sessionToken,ownerId,asOf,from,to}={}){
  const access={sessionToken,ownerId};validateAccess(access);const end=validDate(asOf||to);const start=validDate(from||'1900-01-01');if(start>end)throw new GeneralLedgerError('INVALID_REPORT_RANGE');
  const digest=crypto.createHash('sha256').update(access.sessionToken,'utf8').digest();
  const owner=await pool.query("SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",[tenant,ownerId,digest]);
  if(!owner.rows.length)throw new GeneralLedgerError('OWNER_AUTH_REQUIRED',403);
  const [accounts,entries,trial,income,balanceIncome]=await Promise.all([
   pool.query('SELECT id,account_code,account_name,account_type,normal_balance FROM facturations_ledger_accounts WHERE business_id=$1 ORDER BY account_code',[tenant]),
   pool.query('SELECT e.id,e.entry_number::text,e.entry_date::text,e.description,e.source_type,e.source_id,p.posted_at,COALESCE(sum(l.debit_cents),0)::text AS debit_cents,COALESCE(sum(l.credit_cents),0)::text AS credit_cents FROM facturations_journal_entries e JOIN facturations_journal_postings p ON p.business_id=e.business_id AND p.journal_entry_id=e.id JOIN facturations_journal_lines l ON l.business_id=e.business_id AND l.journal_entry_id=e.id WHERE e.business_id=$1 GROUP BY e.id,p.posted_at ORDER BY e.entry_date DESC,e.entry_number DESC LIMIT 100',[tenant]),
   pool.query("SELECT a.id,a.account_code,a.account_name,a.account_type,a.normal_balance,COALESCE(b.debit_cents,0)::text AS debit_cents,COALESCE(b.credit_cents,0)::text AS credit_cents FROM facturations_ledger_accounts a LEFT JOIN (SELECT l.business_id,l.account_id,sum(l.debit_cents) AS debit_cents,sum(l.credit_cents) AS credit_cents FROM facturations_journal_lines l JOIN facturations_journal_entries e ON e.business_id=l.business_id AND e.id=l.journal_entry_id JOIN facturations_journal_postings p ON p.business_id=e.business_id AND p.journal_entry_id=e.id WHERE l.business_id=$1 AND e.entry_date<=$2 GROUP BY l.business_id,l.account_id) b ON b.business_id=a.business_id AND b.account_id=a.id WHERE a.business_id=$1 ORDER BY a.account_code",[tenant,end]),
   pool.query("SELECT a.account_type,COALESCE(sum(l.debit_cents),0)::text AS debit_cents,COALESCE(sum(l.credit_cents),0)::text AS credit_cents FROM facturations_ledger_accounts a JOIN facturations_journal_lines l ON l.business_id=a.business_id AND l.account_id=a.id JOIN facturations_journal_entries e ON e.business_id=l.business_id AND e.id=l.journal_entry_id JOIN facturations_journal_postings p ON p.business_id=e.business_id AND p.journal_entry_id=e.id WHERE a.business_id=$1 AND e.entry_date BETWEEN $2 AND $3 AND a.account_type IN ('REVENUE','EXPENSE') GROUP BY a.account_type",[tenant,start,end]),
   pool.query("SELECT a.account_type,COALESCE(sum(l.debit_cents),0)::text AS debit_cents,COALESCE(sum(l.credit_cents),0)::text AS credit_cents FROM facturations_ledger_accounts a JOIN facturations_journal_lines l ON l.business_id=a.business_id AND l.account_id=a.id JOIN facturations_journal_entries e ON e.business_id=l.business_id AND e.id=l.journal_entry_id JOIN facturations_journal_postings p ON p.business_id=e.business_id AND p.journal_entry_id=e.id WHERE a.business_id=$1 AND e.entry_date<=$2 AND a.account_type IN ('REVENUE','EXPENSE') GROUP BY a.account_type",[tenant,end])
  ]);
  const trialRows=trial.rows.map(row=>{const debit=asBigInt(row.debit_cents),credit=asBigInt(row.credit_cents),net=row.normal_balance==='DEBIT'?debit-credit:credit-debit;return {...row,balance_cents:net.toString()};});
  const byType=new Map(income.rows.map(x=>[x.account_type,x]));const rev=byType.get('REVENUE')||{debit_cents:'0',credit_cents:'0'},exp=byType.get('EXPENSE')||{debit_cents:'0',credit_cents:'0'};
  const revenue=asBigInt(rev.credit_cents)-asBigInt(rev.debit_cents),expenses=asBigInt(exp.debit_cents)-asBigInt(exp.credit_cents);
  const allIncome=new Map(balanceIncome.rows.map(x=>[x.account_type,x]));const allRev=allIncome.get('REVENUE')||{debit_cents:'0',credit_cents:'0'},allExp=allIncome.get('EXPENSE')||{debit_cents:'0',credit_cents:'0'};
  const retainedEarnings=asBigInt(allRev.credit_cents)-asBigInt(allRev.debit_cents)-asBigInt(allExp.debit_cents)+asBigInt(allExp.credit_cents);
  const assets=trialRows.filter(x=>x.account_type==='ASSET').reduce((n,x)=>n+asBigInt(x.balance_cents),0n);
  const liabilities=trialRows.filter(x=>x.account_type==='LIABILITY').reduce((n,x)=>n+asBigInt(x.balance_cents),0n);
  const equity=trialRows.filter(x=>x.account_type==='EQUITY').reduce((n,x)=>n+asBigInt(x.balance_cents),0n);
  const liabilitiesAndEquity=liabilities+equity+retainedEarnings;
  const totalDebits=trialRows.reduce((n,x)=>n+asBigInt(x.debit_cents),0n),totalCredits=trialRows.reduce((n,x)=>n+asBigInt(x.credit_cents),0n);
  return Object.freeze({accounts:accounts.rows,entries:entries.rows,trialBalance:trialRows,trialBalanceTotals:{debits:totalDebits.toString(),credits:totalCredits.toString(),balanced:totalDebits===totalCredits},incomeStatement:{from:start,to:end,revenueCents:revenue.toString(),expenseCents:expenses.toString(),netIncomeCents:(revenue-expenses).toString()},balanceSheet:{asOf:end,assetsCents:assets.toString(),liabilitiesCents:liabilities.toString(),equityCents:equity.toString(),retainedEarningsCents:retainedEarnings.toString(),liabilitiesAndEquityCents:liabilitiesAndEquity.toString(),balanced:assets===liabilitiesAndEquity},asOf:end});
 }
 async function listPendingExpenses(access){
  validateAccess(access);const digest=crypto.createHash('sha256').update(access.sessionToken,'utf8').digest();
  const owner=await pool.query("SELECT 1 FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",[tenant,access.ownerId,digest]);
  if(!owner.rows.length)throw new GeneralLedgerError('OWNER_AUTH_REQUIRED',403);
  const r=await pool.query(`SELECT d.id,d.expense_date::text AS date,d.vendor,d.total_cents,d.currency FROM facturations_expense_drafts d JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id WHERE d.business_id=$1 AND v.decision='APPROVED_FOR_ENTRY_REVIEW'
          AND NOT EXISTS (
            SELECT 1 FROM facturations_expense_drafts other
            JOIN facturations_expense_reviews approval
              ON approval.business_id=other.business_id AND approval.expense_draft_id=other.id
            WHERE other.business_id=d.business_id AND other.receipt_file_id=d.receipt_file_id
              AND other.id<>d.id AND approval.decision='APPROVED_FOR_ENTRY_REVIEW'
          )
          AND NOT EXISTS (SELECT 1 FROM facturations_journal_entries e JOIN facturations_journal_postings p ON p.business_id=e.business_id AND p.journal_entry_id=e.id WHERE e.business_id=d.business_id AND e.source_type='EXPENSE' AND e.source_id=d.id) ORDER BY d.expense_date DESC LIMIT 100`,[tenant]);
  return r.rows;
 }
 return Object.freeze({createAccount,postExpense,getReport,listPendingExpenses});
}
module.exports={createGeneralLedgerStore,GeneralLedgerError};
