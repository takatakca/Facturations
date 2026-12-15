'use strict';
const crypto=require('node:crypto');
const {TextDecoder}=require('node:util');
const {readStaffSessionCookie}=require('./staff-session-cookie');
const {escapeHtml}=require('./dashboard-view');
const {suggestBankMatch}=require('./expense-draft');
const {BankImportStoreError,MAX_IMPORT_BYTES}=require('./bank-import-store');

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const NOTICE_TTL_MS=5*60*1000;
const NOTICE_KINDS=new Set(['IMPORT_CREATED','IMPORT_DUPLICATE','RECONCILED']);

const COPY={
 fr:{
  title:'Import bancaire et rapprochement',dashboard:'Tableau de bord',
  importTitle:'Importer un relevé CSV ou OFX',csv:'Contenu CSV ou OFX',
  formatHelp:'CAD seulement. CSV : date, description et amount, ou debit + credit. OFX 1.x/2.x accepté. Maximum 2 Mio.',
  import:'Importer sans conserver le fichier source',transactions:'Transactions non rapprochées',
  expenses:'Dépenses admissibles',chooseExpense:'Choisir une dépense…',match:'Confirmer le rapprochement',
  none:'Aucun rapprochement admissible.',notice:'Les rapprochements sont manuels et OWNER-only. Aucun journal comptable, paiement ou courriel ne sera créé.',
  reconciled:'Rapprochement enregistré.',unmatched:'Aucune transaction en attente.',
  incoming:'Crédit entrant',incomingNote:'Preuve bancaire importée seulement. Ce crédit ne marque aucune facture comme payée et ne constitue pas une preuve fournisseur vérifiée.',
  importSummary:'Résumé de l’import',accepted:'Lignes acceptées',rejected:'Lignes rejetées',persisted:'Lignes enregistrées',
  duplicate:'Le relevé avait déjà été importé; le résumé est relu depuis les données de cette entreprise.',
  newImport:'Import enregistré; le résumé ci-dessous est relu depuis les données de cette entreprise.',
  summaryReadback:'Résumé relu depuis les données de cette entreprise.',
  errorTitle:'Service bancaire indisponible',error:'La demande ne peut pas être traitée. Vérifiez votre session et les données, puis réessayez.',
 },
 en:{
  title:'Bank import and reconciliation',dashboard:'Dashboard',
  importTitle:'Import a CSV or OFX statement',csv:'CSV or OFX content',
  formatHelp:'CAD only. CSV: date, description and amount, or debit + credit. OFX 1.x/2.x accepted. Maximum 2 MiB.',
  import:'Import without retaining the source file',transactions:'Unreconciled transactions',
  expenses:'Eligible expenses',chooseExpense:'Choose an expense…',match:'Confirm reconciliation',
  none:'No eligible reconciliation.',notice:'Reconciliation is manual and OWNER-only. No ledger entry, payment or email will be created.',
  reconciled:'Reconciliation recorded.',unmatched:'No pending transactions.',
  incoming:'Incoming credit',incomingNote:'Imported bank evidence only. This credit does not mark any invoice as paid and is not verified provider evidence.',
  importSummary:'Import summary',accepted:'Accepted rows',rejected:'Rejected rows',persisted:'Stored rows',
  duplicate:'The statement had already been imported; this summary is re-read from this business’s data.',
  newImport:'Import recorded; this summary is re-read from this business’s data.',
  summaryReadback:'Summary re-read from this business’s data.',
  errorTitle:'Banking service unavailable',error:'The request cannot be processed. Check your session and data, then try again.',
 },
 es:{
  title:'Importación bancaria y conciliación',dashboard:'Panel',
  importTitle:'Importar extracto CSV u OFX',csv:'Contenido CSV u OFX',
  formatHelp:'Solo CAD. CSV: date, description y amount, o debit + credit. Se acepta OFX 1.x/2.x. Máximo 2 MiB.',
  import:'Importar sin conservar el archivo original',transactions:'Transacciones sin conciliar',
  expenses:'Gastos admisibles',chooseExpense:'Elegir un gasto…',match:'Confirmar conciliación',
  none:'No hay conciliaciones admisibles.',notice:'La conciliación es manual y solo OWNER. No se crearán asientos, pagos ni correos.',
  reconciled:'Conciliación registrada.',unmatched:'No hay transacciones pendientes.',
  incoming:'Crédito entrante',incomingNote:'Solo prueba bancaria importada. Este crédito no marca ninguna factura como pagada ni constituye una prueba verificada del proveedor.',
  importSummary:'Resumen de la importación',accepted:'Filas aceptadas',rejected:'Filas rechazadas',persisted:'Filas guardadas',
  duplicate:'El extracto ya se había importado; este resumen se vuelve a leer desde los datos de esta empresa.',
  newImport:'Importación registrada; este resumen se vuelve a leer desde los datos de esta empresa.',
  summaryReadback:'Resumen releído desde los datos de esta empresa.',
  errorTitle:'Servicio bancario no disponible',error:'La solicitud no se puede procesar. Compruebe su sesión y los datos e inténtelo de nuevo.',
 }
};
const MAX_FORM=3*MAX_IMPORT_BYTES+16384;
const ALLOWED=new Set(['csrf','intent','csv','bankTransactionId','expenseDraftId','confirm']);
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
function money(cents,lang='fr'){
 const n=Number(cents);if(!Number.isSafeInteger(n))return '—';
 const locale=lang==='fr'?'fr-CA':lang==='es'?'es-CA':'en-CA';
 return new Intl.NumberFormat(locale,{style:'currency',currency:'CAD'}).format(n/100);
}
function reply(res,status,body,extra={}){if(res.headersSent||res.destroyed)return;res.writeHead(status,{...HEADERS,'Content-Type':'text/html; charset=utf-8',...extra});res.end(body);}
function deny(res,status,lang='fr'){
 const t=COPY[lang]||COPY.fr;
 reply(res,status,'<!doctype html><html lang="'+escapeHtml(lang)+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeHtml(t.errorTitle)+'</title></head><body><main><h1>'+escapeHtml(t.errorTitle)+'</h1><p role="alert">'+escapeHtml(t.error)+'</p></main></body></html>');
}
function csrfFor(key,token){return crypto.createHmac('sha256',key).update('facturations-bank-import-v1:').update(token).digest('base64url');}
function createNotice(key,token,kind,id,now=Date.now()){
 if(!NOTICE_KINDS.has(kind)||typeof id!=='string'||!UUID.test(id)||!Number.isSafeInteger(now))throw new TypeError('Invalid bank result notice');
 const payload=Buffer.from(JSON.stringify({kind,id:id.toLowerCase(),expiresAt:now+NOTICE_TTL_MS}),'utf8').toString('base64url');
 const signature=crypto.createHmac('sha256',key).update(token).update('\0').update(payload).digest('base64url');
 return payload+'.'+signature;
}
function readNotice(key,token,value,now=Date.now()){
 if(typeof value!=='string'||value.length<40||value.length>512||!Number.isSafeInteger(now))return null;
 const parts=value.split('.');if(parts.length!==2||!parts[0]||!parts[1])return null;
 const expected=crypto.createHmac('sha256',key).update(token).update('\0').update(parts[0]).digest('base64url');
 if(parts[1].length!==expected.length||!crypto.timingSafeEqual(Buffer.from(parts[1]),Buffer.from(expected)))return null;
 try{
  const payload=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
  if(!payload||Object.keys(payload).sort().join(',')!=='expiresAt,id,kind'||!NOTICE_KINDS.has(payload.kind)||
     typeof payload.id!=='string'||!UUID.test(payload.id)||!Number.isSafeInteger(payload.expiresAt)||
     payload.expiresAt<now||payload.expiresAt>now+NOTICE_TTL_MS)return null;
  return Object.freeze({kind:payload.kind,id:payload.id.toLowerCase()});
 }catch{return null;}
}
function dayNumber(value){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(value));
 if(!m)return null;
 const y=Number(m[1]),mo=Number(m[2]),d=Number(m[3]),time=Date.UTC(y,mo-1,d),date=new Date(time);
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d)return null;
 return time/(24*60*60*1000);
}
function matchWords(value){
 return [...new Set(String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().split(/[^a-z0-9]+/u).filter(w=>w.length>=3))];
}
function indexExpensesForMatching(expenses){
 const index=new Map();
 for(const expense of expenses||[]){
  const amount=Number(expense.total_cents),day=dayNumber(expense.date),words=matchWords(expense.vendor);
  if(!Number.isSafeInteger(amount)||amount<0||day===null||words.length===0)continue;
  for(const word of words){
   const key=amount+'|'+day+'|'+word;
   const bucket=index.get(key);
   if(bucket)bucket.push(expense);else index.set(key,[expense]);
  }
 }
 return index;
}
function candidateExpenses(tx,index){
 const amount=Math.abs(Number(tx.amount_cents)),day=dayNumber(tx.date),words=matchWords(tx.description);
 if(!Number.isSafeInteger(amount)||day===null||words.length===0)return [];
 const candidates=new Set();
 for(let delta=-5;delta<=5;delta++){
  for(const word of words){
   for(const expense of index.get(amount+'|'+(day+delta)+'|'+word)||[])candidates.add(expense);
  }
 }
 return [...candidates].filter(e=>suggestBankMatch({businessId:'scope',
  bankLine:{businessId:'scope',date:tx.date,amountCents:amount,description:tx.description},
  expense:{businessId:'scope',date:e.date,totalCents:Number(e.total_cents),vendor:e.vendor}}).suggest);
}
function readForm(req){return new Promise((resolve,reject)=>{let done=false,size=0,chunks=[];const fail=s=>{if(done)return;done=true;req.resume();reject(s);};const len=req.headers['content-length'];if(len!==undefined&&(!/^[0-9]+$/.test(len)||Number(len)>MAX_FORM))return fail(413);req.on('data',b=>{if(done)return;size+=b.length;if(size>MAX_FORM)return fail(413);chunks.push(b);});req.on('aborted',()=>fail(400));req.on('error',()=>fail(400));req.on('close',()=>{if(!req.complete)fail(400);});req.on('end',()=>{if(done)return;done=true;try{const p=new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));for(const k of p.keys())if(!ALLOWED.has(k)||p.getAll(k).length!==1)return reject(422);resolve(p);}catch{reject(422);}});});}
function renderPage({data,lang='fr',csrf,resultKind=null,importSummary=null}={}){
 const t=COPY[lang];const expenses=data.expenses||[],transactions=data.transactions||[];
 const expenseIndex=indexExpensesForMatching(expenses);
 const rows=transactions.map((tx,index)=>{
  const amount=Number(tx.amount_cents);
  const heading='bank-transaction-'+index;
  const title=escapeHtml(tx.date)+' · '+escapeHtml(money(tx.amount_cents,lang));
  if(amount>0){
   return '<article class="card credit" aria-labelledby="'+heading+'"><h3 id="'+heading+'">'+title+' · '+escapeHtml(t.incoming)+'</h3><p>'+escapeHtml(tx.description)+'</p><p class="credit-note" role="note">'+escapeHtml(t.incomingNote)+'</p></article>';
  }
  const candidates=candidateExpenses(tx,expenseIndex);
  const options=candidates.map(e=>'<option value="'+escapeHtml(e.id)+'">'+escapeHtml(e.vendor)+' · '+escapeHtml(e.date)+' · '+escapeHtml(money(e.total_cents,lang))+'</option>').join('');
  const action=options?'<form method="post" action="/internal/banking?lang='+lang+'"><input type="hidden" name="csrf" value="'+escapeHtml(csrf)+'"><input type="hidden" name="intent" value="RECONCILE"><input type="hidden" name="bankTransactionId" value="'+escapeHtml(tx.id)+'"><fieldset><legend>'+escapeHtml(t.match)+'</legend><label>'+escapeHtml(t.expenses)+'<select name="expenseDraftId" required><option value="" selected disabled>'+escapeHtml(t.chooseExpense)+'</option>'+options+'</select></label><label class="confirm"><input type="checkbox" name="confirm" value="yes" required> '+escapeHtml(t.match)+'</label><button type="submit">'+escapeHtml(t.match)+'</button></fieldset></form>':'<p>'+escapeHtml(t.none)+'</p>';
  return '<article class="card" aria-labelledby="'+heading+'"><h3 id="'+heading+'">'+title+'</h3><p>'+escapeHtml(tx.description)+'</p>'+action+'</article>';
 }).join('');
 const banner=resultKind==='RECONCILED'?'<p class="notice" role="status">'+escapeHtml(t.reconciled)+'</p>':'';
 const summaryMessage=resultKind==='IMPORT_DUPLICATE'?t.duplicate:resultKind==='IMPORT_CREATED'?t.newImport:t.summaryReadback;
 const summary=importSummary?'<section class="card summary" aria-labelledby="import-summary-title"><h2 id="import-summary-title">'+escapeHtml(t.importSummary)+'</h2><p class="notice" role="status">'+escapeHtml(summaryMessage)+'</p><dl class="summary-grid"><div><dt>'+escapeHtml(t.accepted)+'</dt><dd>'+escapeHtml(importSummary.accepted)+'</dd></div><div><dt>'+escapeHtml(t.rejected)+'</dt><dd>'+escapeHtml(importSummary.rejected)+'</dd></div><div><dt>'+escapeHtml(t.persisted)+'</dt><dd>'+escapeHtml(importSummary.persisted)+'</dd></div></dl></section>':'';
 const links=['fr','en','es'].map(x=>x===lang?'<span aria-current="true">'+x.toUpperCase()+'</span>':'<a href="/internal/banking?lang='+x+'" lang="'+x+'">'+x.toUpperCase()+'</a>').join(' · ');
 return '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeHtml(t.title)+'</title><style>:root{font-family:system-ui,sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0;line-height:1.5}main{max-width:1000px;margin:auto;padding:clamp(18px,4vw,48px)}header{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.card{background:white;border:1px solid #c4ceda;border-radius:14px;padding:18px;margin:16px 0}textarea{display:block;width:100%;min-height:180px;font:13px monospace;padding:12px;border:2px solid #64748b;border-radius:8px}button{background:#164b9b;color:white;border:0;border-radius:8px;padding:11px 16px;font:inherit;font-weight:700}label{display:block;margin:10px 0}select{display:block;width:100%;max-width:100%;padding:10px;border:2px solid #64748b;border-radius:8px;background:#fff;color:#192a44}fieldset{min-width:0;border:2px solid #64748b;border-radius:10px;padding:14px}legend{font-weight:800}.confirm{display:flex;gap:8px;align-items:flex-start}.notice{background:#eaf1ff;color:#234576;padding:14px;border-left:4px solid #3567b7}.credit{border-left:5px solid #1e5f74}.credit-note{background:#eef6f8;color:#183f4a;padding:12px;border-radius:8px}.summary-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:0}.summary-grid div{background:#f3f6fa;border-radius:8px;padding:12px}.summary-grid dt{color:#475569}.summary-grid dd{font-size:1.2rem;font-weight:800;margin:4px 0 0}a{color:#164b9b;font-weight:700}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #3567b7;outline-offset:3px}@media(max-width:650px){.summary-grid{grid-template-columns:1fr}}</style></head><body><main><header><div><h1>'+escapeHtml(t.title)+'</h1><p>'+escapeHtml(t.notice)+'</p></div><nav aria-label="Language / Langue / Idioma"><a href="/internal/dashboard?lang='+lang+'">'+escapeHtml(t.dashboard)+'</a> · '+links+'</nav></header>'+banner+summary+'<section class="card"><h2>'+escapeHtml(t.importTitle)+'</h2><form method="post" action="/internal/banking?lang='+lang+'"><input type="hidden" name="csrf" value="'+escapeHtml(csrf)+'"><input type="hidden" name="intent" value="IMPORT_CSV"><label>'+escapeHtml(t.csv)+'<span class="help">'+escapeHtml(t.formatHelp)+'</span><textarea name="csv" maxlength="'+MAX_IMPORT_BYTES+'" required></textarea></label><button type="submit">'+escapeHtml(t.import)+'</button></form></section><section aria-labelledby="transactions-title"><h2 id="transactions-title">'+escapeHtml(t.transactions)+'</h2>'+(rows||'<p class="card">'+escapeHtml(t.unmatched)+'</p>')+'</section></main></body></html>';
}
function attachBrowserBankImport(server,{origin,businessId,encryptionKeyHex,staffAuthStore,bankImportStore}={}){
 let valid=false;try{valid=new URL(origin).origin===origin&&origin.startsWith('https://');}catch{}
 if(!server||typeof server.listeners!=='function'||server.listeners('request').length!==1||!valid||typeof businessId!=='string'||!businessId.trim()||!/^[a-f0-9]{64}$/i.test(encryptionKeyHex||'')||typeof staffAuthStore?.getSession!=='function'||!['importCsv','listForReconciliation','getImportSummary','getReconciliationSummary','reconcile'].every(k=>typeof bankImportStore?.[k]==='function'))throw new TypeError('Bank import requires private OWNER auth and dedicated PostgreSQL');
 const root=Buffer.from(encryptionKeyHex,'hex');
 const key=crypto.createHmac('sha256',root).update('facturations-bank-import-csrf-key-v1').digest();
 const noticeKey=crypto.createHmac('sha256',root).update('facturations-bank-result-notice-key-v1').digest();
 const previous=server.listeners('request')[0];server.removeListener('request',previous);
 server.on('request',async(req,res)=>{
  let url;try{url=new URL(req.url,'http://localhost');}catch{return previous(req,res);}
  if(url.pathname!=='/internal/banking')return previous(req,res);
  const hint=url.searchParams.get('lang');const lang=Object.hasOwn(COPY,hint||'')?hint:'fr';
  if(!['GET','POST'].includes(req.method)||url.hash||[...url.searchParams.keys()].some(k=>!['lang','import','notice'].includes(k)||url.searchParams.getAll(k).length!==1))return deny(res,405,lang);
  if(!Object.hasOwn(COPY,url.searchParams.get('lang')||'fr'))return deny(res,422,lang);
  if(req.headers.authorization!==undefined||req.headers['x-admin-key']!==undefined)return deny(res,401,lang);
  const token=readStaffSessionCookie(req.headers.cookie);if(!token)return deny(res,401,lang);
  if(req.method==='POST'){
   if(req.headers.origin!==origin||req.headers.host!==new URL(origin).host||(req.headers['sec-fetch-site']!==undefined&&req.headers['sec-fetch-site']!=='same-origin'))return deny(res,403,lang);
   if(!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return deny(res,415,lang);
  }
  try{
   const owner=await staffAuthStore.getSession(token);if(!owner||owner.businessId!==businessId)return deny(res,401,lang);if(owner.role!=='OWNER')return deny(res,403,lang);
   const access={sessionToken:token,ownerId:owner.id};
   if(req.method==='GET'){
    const data=await bankImportStore.listForReconciliation(access);
    const importId=url.searchParams.get('import');
    const importSummary=importId?await bankImportStore.getImportSummary({...access,importId}):null;
    const resultNotice=readNotice(noticeKey,token,url.searchParams.get('notice'));
    let resultKind=null;
    if(resultNotice?.kind==='RECONCILED'){
      const reconciled=await bankImportStore.getReconciliationSummary({...access,reconciliationId:resultNotice.id});
      if(reconciled.id===resultNotice.id)resultKind='RECONCILED';
    }else if(importSummary && resultNotice && resultNotice.id===importSummary.id &&
      (resultNotice.kind==='IMPORT_CREATED'||resultNotice.kind==='IMPORT_DUPLICATE')){
      resultKind=resultNotice.kind;
    }
    return reply(res,200,renderPage({data,lang,csrf:csrfFor(key,token),resultKind,importSummary}));
   }
   const form=await readForm(req),expected=csrfFor(key,token),supplied=form.get('csrf');
   if(typeof supplied!=='string'||supplied.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return deny(res,403,lang);
   if(form.get('intent')==='IMPORT_CSV'){
    const result=await bankImportStore.importCsv({...access,csv:form.get('csv')});
    const notice=createNotice(noticeKey,token,result.duplicate?'IMPORT_DUPLICATE':'IMPORT_CREATED',result.id);
    const location='/internal/banking?lang='+lang+'&import='+encodeURIComponent(result.id)+'&notice='+encodeURIComponent(notice);
    return reply(res,303,'',{'Location':location});
   }
   if(form.get('intent')==='RECONCILE'){
    if(form.get('confirm')!=='yes')return deny(res,422,lang);
    const result=await bankImportStore.reconcile({...access,bankTransactionId:form.get('bankTransactionId'),expenseDraftId:form.get('expenseDraftId')});
    const notice=createNotice(noticeKey,token,'RECONCILED',result.id);
    return reply(res,303,'',{'Location':'/internal/banking?lang='+lang+'&notice='+encodeURIComponent(notice)});
   }
   return deny(res,422,lang);
  }catch(error){if(error instanceof BankImportStoreError)return deny(res,error.statusCode,lang);if([400,413,422].includes(error))return deny(res,error,lang);return deny(res,503,lang);}
 });
 return server;
}
module.exports={attachBrowserBankImport,renderPage,csrfFor,createNotice,readNotice,indexExpensesForMatching,candidateExpenses};
