'use strict';
const crypto=require('node:crypto');
const {previewDraft}=require('./draft-preview');
const {computeDraftPreviewHash,verifyPersistedDraftSnapshot}=require('./draft-snapshot-integrity');
const {dueOccurrences,planScheduledDraft,occurrenceDate}=require('./recurring-schedule');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i,TOKEN=/^[A-Za-z0-9_-]{43}$/;
class RecurringInvoiceError extends Error{constructor(code,statusCode=422){super(code);this.name='RecurringInvoiceError';this.code=code;this.statusCode=statusCode;}}
const shift=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
function makePayload(s,date){const offset=Math.round((Date.parse(s.dueDate+'T00:00:00Z')-Date.parse(s.invoiceDate+'T00:00:00Z'))/86400000);return {currency:s.currency,customer:s.customer,invoiceDate:date,dueDate:shift(date,offset),notes:s.notes,lines:s.lines.map(x=>({description:x.description,quantity:x.quantity,unitPriceCents:x.unitPriceCents,discountCents:x.discountCents,taxable:x.taxable})),taxes:s.taxes.map(x=>({code:x.code,label:x.label,rateMilliPercent:x.rateMilliPercent}))};}
function createRecurringInvoiceStore({pool,businessId,draftStore}={}){
 if(!pool?.connect||!pool?.query||typeof draftStore?.createLinkedDraft!=='function'||typeof businessId!=='string'||!businessId.trim())throw new TypeError('Dedicated PostgreSQL, tenant and transactional draft store required');const tenant=businessId.trim();
 function validate(a){if(!a||!TOKEN.test(a.sessionToken||'')||!UUID.test(a.ownerId||''))throw new RecurringInvoiceError('OWNER_SESSION_REQUIRED',401);}
 async function owner(c,a){validate(a);const h=crypto.createHash('sha256').update(a.sessionToken).digest();const r=await c.query("SELECT u.id FROM facturations_staff_sessions s JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'",[tenant,a.ownerId,h]);if(r.rows.length!==1)throw new RecurringInvoiceError('OWNER_AUTH_REQUIRED',403);}
 async function tx(fn){const c=await pool.connect();let begun=false;try{await c.query('BEGIN');begun=true;const v=await fn(c);await c.query('COMMIT');return v;}catch(e){if(begun)try{await c.query('ROLLBACK');}catch{}throw e;}finally{c.release();}}
 async function createTemplate({sessionToken,ownerId,customerId,frequency,startDate,endDate=null,payload}={}){if(!UUID.test(customerId||'')||!['MONTHLY','QUARTERLY','ANNUAL'].includes(frequency))throw new RecurringInvoiceError('INVALID_TEMPLATE');let snapshot;try{snapshot=previewDraft(payload);occurrenceDate(startDate,frequency,0);if(endDate!==null){occurrenceDate(endDate,'ANNUAL',0);if(endDate<startDate)throw Error();}}catch(e){throw new RecurringInvoiceError(e.code||'INVALID_TEMPLATE');}const hash=computeDraftPreviewHash(snapshot);return tx(async c=>{await owner(c,{sessionToken,ownerId});const cust=await c.query('SELECT id,email_normalized FROM invoice_customers WHERE business_id=$1 AND id=$2',[tenant,customerId.toLowerCase()]);if(!cust.rows.length)throw new RecurringInvoiceError('CUSTOMER_NOT_FOUND',404);if(cust.rows[0].email_normalized!==snapshot.customer.email.toLowerCase())throw new RecurringInvoiceError('CUSTOMER_SNAPSHOT_MISMATCH',409);const r=await c.query('INSERT INTO facturations_recurring_templates(business_id,customer_id,frequency,start_date,end_date,snapshot,snapshot_hash,created_by) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8) RETURNING id,frequency,start_date,end_date,created_at',[tenant,customerId.toLowerCase(),frequency,startDate,endDate,JSON.stringify(snapshot),hash,ownerId.toLowerCase()]);const row=r.rows[0];await c.query("INSERT INTO facturations_recurring_template_events(business_id,template_id,event_type,actor_id) VALUES($1,$2,'CREATED',$3)",[tenant,row.id,ownerId.toLowerCase()]);return {id:row.id,frequency:row.frequency,startDate:row.start_date,endDate:row.end_date,status:'DRAFT',approved:false};});}
 // The append-only template tables grant no UPDATE privilege. Serialize lifecycle
 // changes and new links with the same per-tenant, per-template transaction lock.
 async function lockTemplate(client, templateId) {
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
     [JSON.stringify(['facturations_recurring_templates', tenant, templateId])]);
 }
 async function latestEvent(client, templateId) {
   const result = await client.query(
     `SELECT event_type, created_at::text AS event_time FROM facturations_recurring_template_events
       WHERE business_id=$1 AND template_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1`,
     [tenant, templateId]);
   return result.rows[0];
 }
 async function recordTemplateEvent({sessionToken,ownerId,templateId,eventType}={}) {
   if (!UUID.test(templateId||'') || !['APPROVED','PAUSED','STOPPED'].includes(eventType)) {
     throw new RecurringInvoiceError('INVALID_EVENT');
   }
   const id = templateId.toLowerCase();
   return tx(async client => {
     await owner(client, {sessionToken,ownerId});
     await lockTemplate(client, id);
     const template = await client.query(
       'SELECT id FROM facturations_recurring_templates WHERE business_id=$1 AND id=$2', [tenant,id]);
     if (!template.rows.length) throw new RecurringInvoiceError('TEMPLATE_NOT_FOUND',404);
     const previous = await latestEvent(client, id);
     const allowed = {CREATED:['APPROVED','STOPPED'], APPROVED:['PAUSED','STOPPED'], PAUSED:['APPROVED','STOPPED'], STOPPED:[]};
     if (!allowed[previous?.event_type]?.includes(eventType)) throw new RecurringInvoiceError('INVALID_TRANSITION',409);
     // Transaction start time may precede the previous lock holder's event.
     const result = await client.query(
       `INSERT INTO facturations_recurring_template_events(business_id,template_id,event_type,actor_id,created_at)
        VALUES($1,$2,$3,$4,GREATEST(clock_timestamp(),$5::timestamptz + interval '1 microsecond'))
        RETURNING id,created_at`,
       [tenant,id,eventType,ownerId.toLowerCase(),previous.event_time]);
     return {id:result.rows[0].id,status:eventType,createdAt:result.rows[0].created_at};
   });
 }
 const PAGE_SIZE = 100;
 // Freeze a time fence and a work budget on the first read. A continuous stream
 // of new approvals or backdated templates cannot keep this run open forever.
 const RUN_BOUNDS_SQL = `SELECT statement_timestamp()::text AS cutoff, count(*)::int AS budget
   FROM facturations_recurring_templates WHERE business_id=$1 AND start_date<=$2::date`;
 // Keep all timestamp precision in PostgreSQL. A JS Date would lose the
 // microseconds needed for a strict (created_at, id) cursor.
 const APPROVED_SQL = `SELECT t.id,t.customer_id,t.frequency,t.start_date::text,t.end_date::text,
        t.snapshot,t.snapshot_hash,t.created_at::text AS cursor_time
   FROM facturations_recurring_templates t
   JOIN LATERAL (
     SELECT event_type FROM facturations_recurring_template_events e
      WHERE e.business_id=t.business_id AND e.template_id=t.id
      ORDER BY e.created_at DESC,e.id DESC LIMIT 1
   ) x ON true
   WHERE t.business_id=$1 AND t.start_date<=$2::date AND t.created_at<=$3::timestamptz
     AND ($4::timestamptz IS NULL OR (t.created_at,t.id)>($4::timestamptz,$5::uuid))
     AND x.event_type='APPROVED'
   ORDER BY t.created_at,t.id LIMIT $6`;
 function checkAsOf(asOf){try{occurrenceDate(asOf,'ANNUAL',0);}catch{throw new RecurringInvoiceError('INVALID_AS_OF');}}
 // A retry can find a job written under an older idempotency key. The
 // immutable tenant/template/date link is authoritative, never a new draft.
 async function recordedDraft(templateId,customerId,date,payload){
   const {rows}=await pool.query(
     `SELECT j.invoice_draft_id,d.customer_id,d.request_hash,d.snapshot
        FROM facturations_recurring_draft_jobs j
        JOIN invoice_drafts d ON d.business_id=j.business_id AND d.id=j.invoice_draft_id
       WHERE j.business_id=$1 AND j.template_id=$2 AND j.scheduled_for=$3`,
     [tenant,templateId,date]);
   if(!rows.length)return null;
   const row=rows[0],expected=computeDraftPreviewHash(previewDraft(payload));
   if(row.customer_id!==customerId)throw new RecurringInvoiceError('RECURRING_CUSTOMER_MISMATCH',409);
   if(row.request_hash!==expected||!verifyPersistedDraftSnapshot(row.snapshot,expected)){
     throw new RecurringInvoiceError('RECURRING_DRAFT_MISMATCH',409);
   }
   return row.invoice_draft_id;
 }
 async function ensureJob(templateId,customerId,date,payload,hash){
   const existing=await recordedDraft(templateId,customerId,date,payload);
   if(existing)return existing;
   const lostRace=new Error('RECURRING_JOB_RACE');
   const inactive=new Error('RECURRING_TEMPLATE_INACTIVE');
   try{
     const draft=await draftStore.createLinkedDraft(payload,'recur_'+hash.slice(0,56),async(client,row)=>{
       await lockTemplate(client, templateId);
       if ((await latestEvent(client, templateId))?.event_type !== 'APPROVED') throw inactive;
       // The draft store resolves contacts by email, which can be changed or
       // reassigned after approval. Check the immutable template's customer ID
       // and hold that contact stable until the draft and link commit together.
       const contact = await client.query(
         `SELECT d.customer_id FROM invoice_drafts d
            JOIN invoice_customers c ON c.business_id=d.business_id AND c.id=d.customer_id
           WHERE d.business_id=$1 AND d.id=$2 AND d.customer_id=$3 AND c.email_normalized=$4
           FOR SHARE OF c`,
         [tenant, row.id, customerId, payload.customer.email.toLowerCase()]);
       if (!contact.rows.length) throw new RecurringInvoiceError('RECURRING_CUSTOMER_MISMATCH',409);
       const inserted=await client.query(
         'INSERT INTO facturations_recurring_draft_jobs(business_id,template_id,scheduled_for,idempotency_key,invoice_draft_id) '+
         'VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING invoice_draft_id',
         [tenant,templateId,date,hash,row.id]);
       if(!inserted.rows.length)throw lostRace;
       if(inserted.rows[0].invoice_draft_id!==row.id){
         throw new RecurringInvoiceError('RECURRING_JOB_CONFLICT',409);
       }
     });
     return draft.id;
   }catch(error){
     if(error===inactive)return null; // The draft and its audit event have rolled back.
     if(error!==lostRace)throw error;
   }
   // The draft transaction has rolled back. Read the committed winner separately.
   const winner=await recordedDraft(templateId,customerId,date,payload);
   if(!winner)throw new RecurringInvoiceError('RECURRING_JOB_CONFLICT',409);
   return winner;
 }
 async function planTemplate(t, asOf, out) {
   if(t.snapshot?.status!=='PREVIEW_ONLY'||t.snapshot.persisted!==false||
       !verifyPersistedDraftSnapshot({...t.snapshot,status:'DRAFT',persisted:true},t.snapshot_hash)){
     throw new RecurringInvoiceError('SNAPSHOT_INTEGRITY',503);
   }
   const template={id:t.id,businessId:tenant,frequency:t.frequency,startDate:t.start_date,endDate:t.end_date,approved:true};
   for(const occ of dueOccurrences(template,asOf)){
     const plan=planScheduledDraft(template,occ);
     const hash=crypto.createHash('sha256').update(tenant+':'+plan.idempotencyKey).digest('hex');
     const draftId=await ensureJob(t.id,t.customer_id,occ.date,makePayload(t.snapshot,occ.date),hash);
     if(draftId===null)break;
     out.push({templateId:t.id,scheduledFor:occ.date,draftId,status:'DRAFT',issued:false,emailed:false});
   }
 }
 async function generateDrafts(asOf, access) {
   const out = [];
   let bounds, cursor, firstError;
   do {
     // Release the page reader before opening any draft transactions, including
     // when the deployment uses a single-connection pool.
     const templates = await tx(async client => {
       if (access) await owner(client, access);
       if (!bounds) bounds = (await client.query(RUN_BOUNDS_SQL, [tenant, asOf])).rows[0];
       return (await client.query(APPROVED_SQL, [
         tenant, asOf, bounds.cutoff, cursor?.cursor_time ?? null, cursor?.id ?? null,
         Math.min(PAGE_SIZE, bounds.budget),
       ])).rows;
     });
     for (const template of templates) {
       try {
         await planTemplate(template, asOf, out);
       } catch (error) {
         // Isolate invalid records only. Database and authorization failures
         // must still interrupt the run immediately.
         if (!(error instanceof RecurringInvoiceError) ||
             !['RECURRING_CUSTOMER_MISMATCH','RECURRING_DRAFT_MISMATCH','SNAPSHOT_INTEGRITY'].includes(error.code)) {
           throw error;
         }
         firstError ??= error;
       }
     }
     if (templates.length < PAGE_SIZE) break;
     bounds.budget -= templates.length;
     cursor = templates.at(-1);
   } while (bounds.budget > 0);
   if (firstError) throw firstError;
   return out;
 }
 async function planDueDrafts({sessionToken,ownerId,asOf}={}) {
   const access = {sessionToken,ownerId};
   validate(access);
   checkAsOf(asOf);
   return generateDrafts(asOf, access);
 }
 // Scheduler entry point: no human session. The authorization is the OWNER's earlier
 // APPROVED event on each template (latest event must be APPROVED; PAUSED/STOPPED are skipped).
 // Produces DRAFT invoices only: no issuance, no e-mail, no payment. Idempotent per occurrence.
 async function planDueDraftsAutomatic({asOf}={}) {
   checkAsOf(asOf);
   return generateDrafts(asOf);
 }
 async function listTemplates({sessionToken,ownerId}={}){validate({sessionToken,ownerId});return tx(async c=>{await owner(c,{sessionToken,ownerId});const r=await c.query("SELECT t.id,t.frequency,t.start_date::text AS start_date,t.end_date::text AS end_date,t.snapshot,x.event_type AS status,(SELECT count(*)::int FROM facturations_recurring_draft_jobs j WHERE j.business_id=t.business_id AND j.template_id=t.id) AS drafts,cu.name AS customer_name FROM facturations_recurring_templates t JOIN invoice_customers cu ON cu.business_id=t.business_id AND cu.id=t.customer_id JOIN LATERAL(SELECT event_type FROM facturations_recurring_template_events e WHERE e.business_id=t.business_id AND e.template_id=t.id ORDER BY e.created_at DESC,e.id DESC LIMIT 1) x ON true WHERE t.business_id=$1 ORDER BY t.created_at DESC,t.id DESC LIMIT 100",[tenant]);return r.rows.map(row=>({id:row.id,frequency:row.frequency,startDate:row.start_date,endDate:row.end_date,status:row.status,draftsPlanned:row.drafts,customerName:row.customer_name,totalCents:row.snapshot?.totalCents??null,lineCount:Array.isArray(row.snapshot?.lines)?row.snapshot.lines.length:0}));});}
 return Object.freeze({createTemplate,recordTemplateEvent,planDueDrafts,planDueDraftsAutomatic,listTemplates});
}
module.exports={createRecurringInvoiceStore,RecurringInvoiceError,makePayload};
