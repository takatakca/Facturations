'use strict';
const crypto=require('node:crypto');
const {TextDecoder}=require('node:util');
const {readStaffSessionCookie}=require('./staff-session-cookie');
const {escapeHtml}=require('./dashboard-view');
const {suggestBankMatch}=require('./expense-draft');
const {BankImportStoreError,MAX_IMPORT_BYTES}=require('./bank-import-store');

const COPY={
 fr:{title:'Import bancaire et rapprochement',dashboard:'Tableau de bord',importTitle:'Importer un relevé CSV ou OFX',csv:'Contenu CSV',import:'Importer sans conserver le fichier source',transactions:'Transactions non rapprochées',expenses:'Dépenses admissibles',match:'Confirmer le rapprochement',none:'Aucun rapprochement admissible.',notice:'Les rapprochements sont manuels et OWNER-only. Aucun journal comptable, paiement ou courriel ne sera créé.',imported:'Import enregistré.',reconciled:'Rapprochement enregistré.',unmatched:'Aucune transaction en attente.'},
 en:{title:'Bank import and reconciliation',dashboard:'Dashboard',importTitle:'Import a CSV or OFX statement',csv:'CSV content',import:'Import without retaining the source file',transactions:'Unreconciled transactions',expenses:'Eligible expenses',match:'Confirm reconciliation',none:'No eligible reconciliation.',notice:'Reconciliation is manual and OWNER-only. No ledger entry, payment or email will be created.',imported:'Import recorded.',reconciled:'Reconciliation recorded.',unmatched:'No pending transactions.'},
 es:{title:'Importación bancaria y conciliación',dashboard:'Panel',importTitle:'Importar extracto CSV u OFX',csv:'Contenido CSV',import:'Importar sin conservar el archivo original',transactions:'Transacciones sin conciliar',expenses:'Gastos admisibles',match:'Confirmar conciliación',none:'No hay conciliaciones admisibles.',notice:'La conciliación es manual y solo OWNER. No se crearán asientos, pagos ni correos.',imported:'Importación registrada.',reconciled:'Conciliación registrada.',unmatched:'No hay transacciones pendientes.'}
};
const MAX_FORM=3*MAX_IMPORT_BYTES+16384;
const ALLOWED=new Set(['csrf','intent','csv','bankTransactionId','expenseDraftId','confirm']);
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
function money(cents){const n=Number(cents);if(!Number.isSafeInteger(n))return '—';const abs=Math.abs(n),s=(Math.floor(abs/100)).toLocaleString('en-CA')+'.'+String(abs%100).padStart(2,'0');return (n<0?'-':'')+'CA$'+s;}
function reply(res,status,body,extra={}){if(res.headersSent||res.destroyed)return;res.writeHead(status,{...HEADERS,'Content-Type':'text/html; charset=utf-8',...extra});res.end(body);}
function deny(res,status){reply(res,status,'<!doctype html><html lang="en"><meta charset="utf-8"><title>Unavailable</title><p>Banking service unavailable.</p></html>');}
function csrfFor(key,token){return crypto.createHmac('sha256',key).update('facturations-bank-import-v1:').update(token).digest('base64url');}
function readForm(req){return new Promise((resolve,reject)=>{let done=false,size=0,chunks=[];const fail=s=>{if(done)return;done=true;req.resume();reject(s);};const len=req.headers['content-length'];if(len!==undefined&&(!/^[0-9]+$/.test(len)||Number(len)>MAX_FORM))return fail(413);req.on('data',b=>{if(done)return;size+=b.length;if(size>MAX_FORM)return fail(413);chunks.push(b);});req.on('aborted',()=>fail(400));req.on('error',()=>fail(400));req.on('close',()=>{if(!req.complete)fail(400);});req.on('end',()=>{if(done)return;done=true;try{const p=new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));for(const k of p.keys())if(!ALLOWED.has(k)||p.getAll(k).length!==1)return reject(422);resolve(p);}catch{reject(422);}});});}
function renderPage({data,lang='fr',csrf,notice=null}={}){
 const t=COPY[lang];const expenses=data.expenses||[],transactions=data.transactions||[];
 const rows=transactions.map(tx=>{
  const candidates=Number(tx.amount_cents)<0?expenses.filter(e=>suggestBankMatch({businessId:'scope',bankLine:{businessId:'scope',date:tx.date,amountCents:Math.abs(Number(tx.amount_cents)),description:tx.description},expense:{businessId:'scope',date:e.date,totalCents:Number(e.total_cents),vendor:e.vendor}}).suggest):[];
  const options=candidates.map(e=>'<option value="'+escapeHtml(e.id)+'">'+escapeHtml(e.vendor)+' · '+escapeHtml(e.date)+' · '+money(e.total_cents)+'</option>').join('');
  const action=options?'<form method="post" action="/internal/banking?lang='+lang+'"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="intent" value="RECONCILE"><input type="hidden" name="bankTransactionId" value="'+escapeHtml(tx.id)+'"><label>'+t.expenses+'<select name="expenseDraftId" required>'+options+'</select></label><label><input type="checkbox" name="confirm" value="yes" required> '+t.match+'</label><button type="submit">'+t.match+'</button></form>':'<p>'+t.none+'</p>';
  return '<article class="card"><strong>'+escapeHtml(tx.date)+' · '+money(tx.amount_cents)+'</strong><p>'+escapeHtml(tx.description)+'</p>'+action+'</article>';
 }).join('');
 const banner=notice?'<p class="notice" role="status">'+escapeHtml(notice)+'</p>':'';
 const links=['fr','en','es'].map(x=>'<a href="/internal/banking?lang='+x+'">'+x.toUpperCase()+'</a>').join(' · ');
 return '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+t.title+'</title><style>:root{font-family:system-ui,sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0;line-height:1.5}main{max-width:1000px;margin:auto;padding:clamp(18px,4vw,48px)}header{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.card{background:white;border:1px solid #dce5ef;border-radius:14px;padding:18px;margin:16px 0}textarea{display:block;width:100%;min-height:180px;font:13px monospace;padding:12px;border:1px solid #b3c2d6;border-radius:8px}button{background:#164b9b;color:white;border:0;border-radius:8px;padding:11px 16px;font:inherit;font-weight:700}label{display:block;margin:10px 0}select{display:block;max-width:100%;padding:10px;border:1px solid #b3c2d6;border-radius:8px}.notice{background:#eaf1ff;padding:14px;border-left:4px solid #3567b7}a{color:#164b9b;font-weight:700}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #3567b7;outline-offset:3px}</style></head><body><main><header><div><h1>'+t.title+'</h1><p>'+t.notice+'</p></div><nav><a href="/internal/dashboard?lang='+lang+'">'+t.dashboard+'</a> · '+links+'</nav></header>'+banner+'<section class="card"><h2>'+t.importTitle+'</h2><form method="post" action="/internal/banking?lang='+lang+'"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="intent" value="IMPORT_CSV"><label>'+t.csv+'<textarea name="csv" maxlength="'+MAX_IMPORT_BYTES+'" required></textarea></label><button type="submit">'+t.import+'</button></form></section><section><h2>'+t.transactions+'</h2>'+(rows||'<p class="card">'+t.unmatched+'</p>')+'</section></main></body></html>';
}
function attachBrowserBankImport(server,{origin,businessId,encryptionKeyHex,staffAuthStore,bankImportStore}={}){
 let valid=false;try{valid=new URL(origin).origin===origin&&origin.startsWith('https://');}catch{}
 if(!server||typeof server.listeners!=='function'||server.listeners('request').length!==1||!valid||typeof businessId!=='string'||!businessId.trim()||!/^[a-f0-9]{64}$/i.test(encryptionKeyHex||'')||typeof staffAuthStore?.getSession!=='function'||!['importCsv','listForReconciliation','reconcile'].every(k=>typeof bankImportStore?.[k]==='function'))throw new TypeError('Bank import requires private OWNER auth and dedicated PostgreSQL');
 const key=crypto.createHmac('sha256',Buffer.from(encryptionKeyHex,'hex')).update('facturations-bank-import-csrf-key-v1').digest();
 const previous=server.listeners('request')[0];server.removeListener('request',previous);
 server.on('request',async(req,res)=>{
  let url;try{url=new URL(req.url,'http://localhost');}catch{return previous(req,res);}
  if(url.pathname!=='/internal/banking')return previous(req,res);
  if(!['GET','POST'].includes(req.method)||url.hash||[...url.searchParams.keys()].some(k=>!['lang','imported','reconciled'].includes(k)||url.searchParams.getAll(k).length!==1))return deny(res,405);
  const lang=url.searchParams.get('lang')||'fr';if(!Object.hasOwn(COPY,lang))return deny(res,422);
  if(req.headers.authorization!==undefined||req.headers['x-admin-key']!==undefined)return deny(res,401);
  const token=readStaffSessionCookie(req.headers.cookie);if(!token)return deny(res,401);
  if(req.method==='POST'){
   if(req.headers.origin!==origin||req.headers.host!==new URL(origin).host||(req.headers['sec-fetch-site']!==undefined&&req.headers['sec-fetch-site']!=='same-origin'))return deny(res,403);
   if(!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return deny(res,415);
  }
  try{
   const owner=await staffAuthStore.getSession(token);if(!owner||owner.businessId!==businessId)return deny(res,401);if(owner.role!=='OWNER')return deny(res,403);
   const access={sessionToken:token,ownerId:owner.id};
   if(req.method==='GET'){
    const data=await bankImportStore.listForReconciliation(access);
    const notice=url.searchParams.has('imported')?COPY[lang].imported:url.searchParams.has('reconciled')?COPY[lang].reconciled:null;
    return reply(res,200,renderPage({data,lang,csrf:csrfFor(key,token),notice}));
   }
   const form=await readForm(req),expected=csrfFor(key,token),supplied=form.get('csrf');
   if(typeof supplied!=='string'||supplied.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return deny(res,403);
   if(form.get('intent')==='IMPORT_CSV'){
    await bankImportStore.importCsv({...access,csv:form.get('csv')});
    return reply(res,303,'',{'Location':'/internal/banking?lang='+lang+'&imported=1'});
   }
   if(form.get('intent')==='RECONCILE'){
    if(form.get('confirm')!=='yes')return deny(res,422);
    await bankImportStore.reconcile({...access,bankTransactionId:form.get('bankTransactionId'),expenseDraftId:form.get('expenseDraftId')});
    return reply(res,303,'',{'Location':'/internal/banking?lang='+lang+'&reconciled=1'});
   }
   return deny(res,422);
  }catch(error){if(error instanceof BankImportStoreError)return deny(res,error.statusCode);if([400,413,422].includes(error))return deny(res,error);return deny(res,503);}
 });
 return server;
}
module.exports={attachBrowserBankImport,renderPage,csrfFor};
