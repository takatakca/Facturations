'use strict';
const crypto=require('node:crypto');
const {TextDecoder}=require('node:util');
const {readStaffSessionCookie}=require('./staff-session-cookie');
const {escapeHtml,money}=require('./dashboard-view');
const {ExpenseReviewStoreError,CONFIRMED}=require('./expense-review-store');
const {MAX_RECEIPT_BYTES}=require('./receipt-evidence-preflight');
const COPY={
 fr:{
  prior:'Une version antérieure de ce reçu a déjà été approuvée. Vérifiez l’historique avant toute autre intervention.',
  correct:'Corriger le brouillon refusé',upload:'Téléverser un reçu',format:'PDF, JPEG ou PNG',unit:'Mio',
  choose:'Choisissez un reçu.',progress:'Téléversement en cours…',refresh:'Actualiser la liste des reçus',
  created:'Reçu enregistré. Vérifiez-le avant de créer une dépense.',
  duplicate:'Ce reçu est déjà enregistré. Aucune nouvelle copie n’a été créée.',
  error:'Téléversement impossible. Vérifiez le format et la taille du fichier, puis réessayez.',
 },
 en:{
  prior:'An earlier version of this receipt was already approved. Check its history before taking further action.',
  correct:'Correct rejected draft',upload:'Upload receipt',format:'PDF, JPEG or PNG',unit:'MiB',
  choose:'Choose a receipt file.',progress:'Uploading…',refresh:'Refresh receipt list',
  created:'Receipt saved. Review it before creating an expense.',
  duplicate:'This receipt is already saved. No new copy was created.',
  error:'Upload unavailable. Check the file type and size, then try again.',
 },
 es:{
  prior:'Ya se aprobó una versión anterior de este recibo. Revise el historial antes de continuar.',
  correct:'Corregir el borrador rechazado',upload:'Subir recibo',format:'PDF, JPEG o PNG',unit:'MiB',
  choose:'Seleccione un recibo.',progress:'Subiendo…',refresh:'Actualizar la lista de recibos',
  created:'Recibo guardado. Revíselo antes de crear un gasto.',
  duplicate:'Este recibo ya está guardado. No se creó otra copia.',
  error:'No se pudo subir el recibo. Verifique el formato y el tamaño del archivo e inténtelo de nuevo.',
 },
};
const UPLOAD_SCRIPT = `'use strict';
const form = document.getElementById('receipt-upload');
if (form) {
 const text = ${JSON.stringify(COPY)}[document.documentElement.lang];
 const status = document.getElementById('upload-status');
 const refresh = document.getElementById('receipt-refresh');
 const button = document.getElementById('receipt-submit');
 button.disabled = false;
 form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const input = form.elements.receipt;
  if (input.disabled) return;
  const file = input.files[0];
  if (!file) { status.textContent = text.choose; return; }
  input.disabled = true;
  button.disabled = true;
  refresh.hidden = true;
  status.textContent = text.progress;
  try {
   const options = { credentials: 'same-origin', cache: 'no-store', redirect: 'error' };
   const metaResponse = await fetch('/internal/receipts', options);
   if (!metaResponse.ok) throw new Error('UNAVAILABLE');
   const meta = await metaResponse.json();
   if (file.size < 8 || file.size > meta.maxBytes || !meta.mimeTypes.includes(file.type)) throw new Error('INVALID_FILE');
   // Keep the original extension and let the server check it against the MIME type and bytes.
   if (file.name.length > 180 || file.name.trim() !== file.name || /[\\/\\\\\\x00-\\x1f\\x7f\\u202a-\\u202e]/u.test(file.name)) throw new Error('INVALID_NAME');
   const filename = file.name.replace(/[^ -~]/g, '_');
   const response = await fetch('/internal/receipts', {
    ...options, method: 'POST', body: file,
    headers: { 'Content-Type': file.type, 'X-Receipt-Filename': filename, 'X-CSRF-Token': meta.csrf },
   });
   if (!response.ok) throw new Error('UPLOAD_FAILED');
   const result = await response.json();
   const created = response.status === 201 && result.duplicate === false;
   const duplicate = response.status === 200 && result.duplicate === true;
   if ((!created && !duplicate) || result.status !== 'REVIEW_REQUIRED' || result.accountingPosted !== false ||
       result.customerMessageSent !== false || result.paymentTriggered !== false || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result.id)) {
    throw new Error('UNEXPECTED_RECEIPT_RESULT');
   }
   status.textContent = duplicate ? text.duplicate : text.created;
   input.value = '';
   const empty = document.getElementById('receipt-empty');
   if (empty) empty.hidden = true;
   const summary = document.getElementById('receipt-summary');
   if (summary) summary.hidden = true;
   refresh.hidden = false;
  } catch {
   status.textContent = text.error;
  } finally {
   input.disabled = false;
   button.disabled = false;
  }
 });
}`;
const LANGS={
 fr:{title:'Revue des reçus et dépenses',dashboard:'Tableau de bord',empty:'Aucun reçu enregistré.',download:'Télécharger le reçu',received:'Reçu le',type:'Type',size:'Taille',draft:'Brouillon de dépense',date:'Date',vendor:'Fournisseur',subtotal:'Sous-total CAD',tps:'TPS',tvq:'TVQ',total:'Total CAD',save:'Enregistrer le brouillon',pending:'À réviser',approved:'Approuvé pour revue comptable',rejected:'Refusé',approve:'Approuver pour revue comptable',reject:'Refuser le brouillon',notice:'Aucune écriture comptable, facture, communication client ou paiement n’est créé ici.',saved:'Brouillon enregistré.',reviewed:'Décision enregistrée.',fields:['Date vérifiée','Fournisseur vérifié','Sous-total vérifié','Taxes vérifiées','Total vérifié'],ack:'J’ai reconnu les avertissements fiscaux.',new:'Créer un brouillon'},
 en:{title:'Receipt and expense review',dashboard:'Dashboard',empty:'No receipts have been recorded.',download:'Download receipt',received:'Received',type:'Type',size:'Size',draft:'Expense draft',date:'Date',vendor:'Vendor',subtotal:'Subtotal CAD',tps:'GST',tvq:'QST',total:'Total CAD',save:'Save draft',pending:'Pending review',approved:'Approved for accounting review',rejected:'Rejected',approve:'Approve for accounting review',reject:'Reject draft',notice:'No accounting entry, invoice, customer communication or payment is created here.',saved:'Draft saved.',reviewed:'Decision saved.',fields:['Date confirmed','Vendor confirmed','Subtotal confirmed','Taxes confirmed','Total confirmed'],ack:'I acknowledge the tax warnings.',new:'Create draft'},
 es:{title:'Revisión de recibos y gastos',dashboard:'Panel',empty:'No hay recibos registrados.',download:'Descargar recibo',received:'Recibido',type:'Tipo',size:'Tamaño',draft:'Borrador de gasto',date:'Fecha',vendor:'Proveedor',subtotal:'Subtotal CAD',tps:'TPS',tvq:'TVQ',total:'Total CAD',save:'Guardar borrador',pending:'Pendiente',approved:'Aprobado para revisión contable',rejected:'Rechazado',approve:'Aprobar para revisión contable',reject:'Rechazar borrador',notice:'No se crea ningún asiento contable, factura, comunicación ni pago.',saved:'Borrador guardado.',reviewed:'Decisión guardada.',fields:['Fecha confirmada','Proveedor confirmado','Subtotal confirmado','Impuestos confirmados','Total confirmado'],ack:'Reconozco las advertencias fiscales.',new:'Crear borrador'}
};
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'"};
const MAX=8192,ALLOWED=new Set(['csrf','intent','receiptId','previousDraftId','date','vendor','subtotal','tps','tvq','total','draftId','decision','confirmed','warningsAck']);
function reply(res,status,body,extra={}){if(res.headersSent||res.destroyed)return;res.writeHead(status,{...HEADERS,'Content-Type':'text/html; charset=utf-8',...extra});res.end(body);}
function deny(res,status){reply(res,status,'<!doctype html><html lang="en"><meta charset="utf-8"><title>Unavailable</title><p>Receipt review unavailable.</p></html>');}
function conflict(res,lang){
 const [title,link]={
  fr:['Ce reçu a déjà été traité ou modifié.','Actualiser la liste des reçus'],
  en:['This receipt was already reviewed or changed.','Refresh the receipt list'],
  es:['Este recibo ya se revisó o se modificó.','Actualizar la lista de recibos'],
 }[lang];
 return reply(res,409,'<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+
  '</title><main><h1>'+title+'</h1><a href="/internal/receipts/review?lang='+lang+'">'+link+'</a></main></html>');
}
function csrfFor(key,token){return crypto.createHmac('sha256',key).update('facturations-expense-review-v1:').update(token).digest('base64url');}
function parseMoney(v){if(typeof v!=='string'||!/^[0-9]{1,10}(?:[.,][0-9]{1,2})?$/.test(v))throw new ExpenseReviewStoreError('INVALID_AMOUNT');const p=v.replace(',','.').split('.');const n=Number(BigInt(p[0])*100n+BigInt((p[1]||'').padEnd(2,'0')));if(!Number.isSafeInteger(n))throw new ExpenseReviewStoreError('INVALID_AMOUNT');return n;}
function readForm(req){return new Promise((resolve,reject)=>{let done=false,size=0,chunks=[];const fail=s=>{if(done)return;done=true;req.resume();reject(s);};const len=req.headers['content-length'];if(len!==undefined&&(!/^[0-9]+$/.test(len)||Number(len)>MAX))return fail(413);req.on('data',b=>{if(done)return;size+=b.length;if(size>MAX)return fail(413);chunks.push(b);});req.on('aborted',()=>fail(400));req.on('error',()=>fail(400));req.on('close',()=>{if(!req.complete)fail(400);});req.on('end',()=>{if(done)return;done=true;try{const p=new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));for(const k of p.keys())if(!ALLOWED.has(k))return reject(422);for(const k of ALLOWED)if(k!=='confirmed'&&p.getAll(k).length>1)return reject(422);resolve(p);}catch{reject(422);}});});}
function idFor(v){const s=String(v||'');return /^[a-f0-9-]{36}$/i.test(s)?s:'';}
function decimalInput(cents) {
 const raw=String(cents);
 if(!/^[0-9]{1,12}$/.test(raw))return '';
 const value=BigInt(raw);
 return String(value/100n)+'.'+String(value%100n).padStart(2,'0');
}
function draftForm({row,lang,csrf,id,draftId}){
 const t=LANGS[lang], correction=Boolean(draftId);
 const amount=(name,label,cents,initial='')=>'<label>'+label+'<input name="'+name+'" inputmode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" value="'+(correction?decimalInput(cents):initial)+'" required></label>';
 return '<section class="expense"><h3>'+(correction?COPY[lang].correct:t.new)+'</h3>'+
  '<form method="post" action="/internal/receipts/review?lang='+lang+'">'+
  '<input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="intent" value="CREATE_EXPENSE_DRAFT">'+
  '<input type="hidden" name="receiptId" value="'+id+'">'+
  (correction?'<input type="hidden" name="previousDraftId" value="'+draftId+'">':'')+
  '<div class="grid"><label>'+t.date+'<input name="date" type="date" value="'+(correction?escapeHtml(row.expense_date):'')+'" required></label>'+
  '<label>'+t.vendor+'<input name="vendor" maxlength="120" value="'+(correction?escapeHtml(row.vendor):'')+'" required></label>'+
  amount('subtotal',t.subtotal,row.subtotal_cents)+amount('tps',t.tps,row.tps_cents,'0.00')+
  amount('tvq',t.tvq,row.tvq_cents,'0.00')+amount('total',t.total,row.total_cents)+
  '</div><button>'+t.save+'</button></form></section>';
}
const SUMMARY_COPY = {
 fr: {
  title: 'À vérifier dans toute l’entreprise',
  unmatchedDebits: 'Débits bancaires non rapprochés',
  unreviewedReceipts: 'Reçus à traiter',
  duplicateGroups: 'Groupes de doublons possibles',
  multipleApprovals: 'Reçus approuvés plusieurs fois',
  caution: 'Un débit non rapproché ne prouve pas qu’un reçu manque. Aucune action automatique.',
  details: 'Comment lire ces chiffres',
  pending: 'Les reçus à traiter attendent une première saisie, une décision ou une correction après refus.',
  matching: 'Chaque groupe réunit des reçus distincts dont les derniers brouillons, sans refus, ont le même fournisseur, la même date, la même devise et le même total. La comparaison du fournisseur ignore les majuscules et les espaces en début et en fin de nom.',
  history: 'Un reçu approuvé plusieurs fois dans son historique compte une seule fois.',
 },
 en: {
  title: 'Items to check across the business',
  unmatchedDebits: 'Unmatched bank debits',
  unreviewedReceipts: 'Receipts awaiting review',
  duplicateGroups: 'Possible duplicate groups',
  multipleApprovals: 'Receipts approved more than once',
  caution: 'An unmatched debit does not prove that a receipt is missing. No action is taken automatically.',
  details: 'How to read these counts',
  pending: 'Receipts awaiting review need a first draft, a decision or a correction after rejection.',
  matching: 'Each group contains distinct receipts whose latest drafts have not been rejected and share the same vendor, date, currency and total. Vendor names are compared without regard to case or leading and trailing spaces.',
  history: 'Each receipt with more than one approval in its history counts once.',
 },
 es: {
  title: 'Revisión de toda la empresa',
  unmatchedDebits: 'Débitos bancarios sin conciliar',
  unreviewedReceipts: 'Recibos pendientes de revisión',
  duplicateGroups: 'Grupos de posibles duplicados',
  multipleApprovals: 'Recibos aprobados más de una vez',
  caution: 'Un débito sin conciliar no demuestra que falte un recibo. No se realiza ninguna acción automática.',
  details: 'Cómo interpretar las cifras',
  pending: 'Los recibos pendientes requieren un primer borrador, una decisión o una corrección tras un rechazo.',
  matching: 'Cada grupo reúne recibos distintos cuyos últimos borradores no se han rechazado y coinciden en proveedor, fecha, moneda y total. Al comparar los nombres de los proveedores se ignoran las mayúsculas y los espacios al principio y al final.',
  history: 'Cada recibo con varias aprobaciones en su historial se cuenta una sola vez.',
 },
};
function renderSummary(summary, lang) {
 if (summary === undefined) return '';
 const t = SUMMARY_COPY[lang];
 const items = ['unmatchedDebits', 'unreviewedReceipts', 'duplicateGroups', 'multipleApprovals'].map(key => {
  const count = summary[key];
  if (!Number.isSafeInteger(count) || count < 0) throw new TypeError('Invalid receipt count');
  return '<div><dt>' + t[key] + '</dt><dd>' + count + '</dd></div>';
 });
 return '<section class="card" id="receipt-summary" aria-labelledby="receipt-summary-title">' +
  '<h2 id="receipt-summary-title">' + t.title + '</h2><dl>' + items.join('') + '</dl>' +
  '<p>' + t.caution + '</p><details><summary>' + t.details + '</summary>' +
  '<p>' + t.pending + '</p><p>' + t.matching + '</p><p>' + t.history + '</p></details></section>';
}
function renderPage({rows,lang,csrf,notice,uploadEnabled=false,summary}){
 const t=LANGS[lang];const cards=rows.map(row=>{
  const id=idFor(row.id),draftId=idFor(row.draft_id),warnings=Array.isArray(row.warnings)?row.warnings:[];
  let expense='';
  if(draftId){
   const state=row.review_decision==='APPROVED_FOR_ENTRY_REVIEW'?t.approved:row.review_decision==='REJECTED'?t.rejected:t.pending;
   expense='<section class="expense"><h3>'+t.draft+' · '+state+'</h3><dl><dt>'+t.date+'</dt><dd>'+escapeHtml(row.expense_date)+'</dd><dt>'+t.vendor+'</dt><dd>'+escapeHtml(row.vendor)+'</dd><dt>'+t.subtotal+'</dt><dd>'+escapeHtml(money(String(row.subtotal_cents),lang))+'</dd><dt>'+t.tps+'</dt><dd>'+escapeHtml(money(String(row.tps_cents),lang))+'</dd><dt>'+t.tvq+'</dt><dd>'+escapeHtml(money(String(row.tvq_cents),lang))+'</dd><dt>'+t.total+'</dt><dd>'+escapeHtml(money(String(row.total_cents),lang))+'</dd></dl>';
   if(row.prior_approval){
    expense+='<p class="notice">'+COPY[lang].prior+'</p>';
   }else if(!row.review_decision){
    const checks=CONFIRMED.map((f,i)=>'<label class="check"><input type="checkbox" name="confirmed" value="'+f+'" required> '+t.fields[i]+'</label>').join('');
    const ack=warnings.length?'<label class="check"><input type="checkbox" name="warningsAck" value="1"> '+t.ack+'</label>':'';
    expense+='<form method="post" action="/internal/receipts/review?lang='+lang+'"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="intent" value="REVIEW_EXPENSE"><input type="hidden" name="draftId" value="'+draftId+'"><input type="hidden" name="decision" value="APPROVED_FOR_ENTRY_REVIEW">'+checks+ack+'<button>'+t.approve+'</button></form><form method="post" action="/internal/receipts/review?lang='+lang+'"><input type="hidden" name="csrf" value="'+csrf+'"><input type="hidden" name="intent" value="REVIEW_EXPENSE"><input type="hidden" name="draftId" value="'+draftId+'"><input type="hidden" name="decision" value="REJECTED"><button class="secondary">'+t.reject+'</button></form>';
   }
   expense+='</section>';
  }
  if(!row.prior_approval&&(!draftId||row.review_decision==='REJECTED')){
   expense+=draftForm({row,lang,csrf,id,draftId});
  }
  const when=row.received_at instanceof Date?row.received_at.toISOString():String(row.received_at||'');
  return '<article class="card"><div class="receipt-head"><div><strong>'+t.received+': '+escapeHtml(when.slice(0,19).replace('T',' '))+'</strong><p>'+t.type+': '+escapeHtml(row.mime_type)+' · '+escapeHtml(row.size_bytes)+' '+t.size+'</p></div><a href="/internal/receipts/'+id+'/content">'+t.download+'</a></div>'+expense+'</article>';
 }).join('');
 const links=['fr','en','es'].map(x=>'<a href="/internal/receipts/review?lang='+x+'">'+x.toUpperCase()+'</a>').join(' · ');
 const banner=notice?'<p class="notice" role="status">'+escapeHtml(notice)+'</p>':'';
 const copy=COPY[lang];
 const upload=uploadEnabled?'<section class="card"><h2>'+copy.upload+'</h2>'+
  '<form id="receipt-upload" method="post"><label for="receipt-file">'+copy.format+' · '+(MAX_RECEIPT_BYTES/1024/1024)+' '+copy.unit+' max</label>'+
  '<input id="receipt-file" name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" required>'+
  '<button id="receipt-submit" type="submit" disabled>'+copy.upload+'</button></form>'+
  '<p id="upload-status" role="status" aria-live="polite"></p>'+
  '<a id="receipt-refresh" href="/internal/receipts/review?lang='+lang+'" hidden>'+copy.refresh+'</a></section>':'';
 const scriptTag=uploadEnabled?'<script src="/internal/receipts/upload.js" defer></script>':'';
 return '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+t.title+'</title><style>'+
 '#receipt-summary h2{font-size:1.2rem;margin:0}#receipt-summary dl{grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:1rem}'+
 '#receipt-summary dl div{display:flex;flex-direction:column;justify-content:space-between;overflow-wrap:anywhere}'+
 '#receipt-summary dd{color:#0b1b3d;font-size:1.5rem;font-variant-numeric:tabular-nums}'+
 '#receipt-summary summary{color:#1565d8;font-weight:650;cursor:pointer}#receipt-summary summary:focus-visible{outline:3px solid #1565d8;outline-offset:3px}'+
 ':root{font-family:system-ui,sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0;line-height:1.5}main{max-width:1000px;margin:auto;padding:clamp(18px,4vw,48px)}header{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.brand{font-weight:800;color:#14536b}a{color:#164b9b;font-weight:700}h1{font-size:clamp(1.8rem,4vw,2.6rem)}.notice{background:#eaf1ff;border-left:4px solid #3567b7;padding:14px}.card{background:#fff;border:1px solid #dce5ef;border-radius:16px;padding:20px;margin:18px 0}.receipt-head{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}.expense{border-top:1px solid #e2e9f2;margin-top:18px;padding-top:14px}dl{display:grid;grid-template-columns:180px 1fr;gap:5px 12px}dt{color:#52647c}dd{margin:0;font-weight:650}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}label{display:block;font-weight:650;margin:8px 0}input:not([type=checkbox]){display:block;width:100%;padding:10px;border:1px solid #b3c2d6;border-radius:8px;font:inherit}.check{display:flex;align-items:center;gap:8px;font-weight:500}.check input{width:18px;height:18px}button{background:#164b9b;color:white;border:0;border-radius:8px;padding:11px 16px;margin-top:12px;font:inherit;font-weight:700}.secondary{background:#fff;color:#8a2530;border:1px solid #c68b91}a:focus-visible,input:focus-visible,button:focus-visible{outline:3px solid #3567b7;outline-offset:3px}@media(max-width:620px){.grid{grid-template-columns:1fr}dl{grid-template-columns:1fr}}</style></head><body><main><header><div><p class="brand">GROUPE TAKATAK</p><h1>'+t.title+'</h1></div><nav><a href="/internal/dashboard?lang='+lang+'">'+t.dashboard+'</a> · '+links+'</nav></header><p class="notice">'+t.notice+'</p>'+banner+renderSummary(summary,lang)+upload+(cards||'<article id="receipt-empty" class="card">'+t.empty+'</article>')+'</main>'+scriptTag+'</body></html>';
}
function attachBrowserExpenseReview(server,{origin,businessId,encryptionKeyHex,staffAuthStore,expenseReviewStore,uploadEnabled=false}={}){
 let valid=false;try{valid=new URL(origin).origin===origin&&origin.startsWith('https://');}catch{}
 if(!server||typeof server.listeners!=='function'||server.listeners('request').length!==1||!valid||typeof businessId!=='string'||!businessId.trim()||!/^[a-f0-9]{64}$/i.test(encryptionKeyHex||'')||typeof staffAuthStore?.getSession!=='function'||!['listReceipts','createDraft','recordReview'].every(k=>typeof expenseReviewStore?.[k]==='function'))throw new TypeError('Receipt review requires private OWNER auth and dedicated DB');
 const key=crypto.createHmac('sha256',Buffer.from(encryptionKeyHex,'hex')).update('facturations-expense-review-csrf-v1').digest();
 const previous=server.listeners('request')[0];server.removeListener('request',previous);
 server.on('request',async(req,res)=>{
  let url;try{url=new URL(req.url,'http://localhost');}catch{return previous(req,res);}
  if(url.pathname==='/internal/receipts/upload.js'){
   if(req.method!=='GET'||url.search||url.hash||!uploadEnabled)return deny(res,404);
   if(req.headers.authorization!==undefined||req.headers['x-admin-key']!==undefined)return deny(res,401);
   const uploadToken=readStaffSessionCookie(req.headers.cookie);if(!uploadToken)return deny(res,401);
   try{const owner=await staffAuthStore.getSession(uploadToken);if(!owner||owner.businessId!==businessId)return deny(res,401);if(owner.role!=='OWNER')return deny(res,403);res.writeHead(200,{...HEADERS,'Content-Type':'application/javascript; charset=utf-8'});return res.end(UPLOAD_SCRIPT);}catch{return deny(res,503);}
  }
  if(url.pathname!=='/internal/receipts/review')return previous(req,res);
  if(!['GET','POST'].includes(req.method)||url.hash||[...url.searchParams.keys()].some(k=>!['lang','saved','reviewed'].includes(k)||url.searchParams.getAll(k).length!==1))return deny(res,422);
  const lang=url.searchParams.get('lang')||'fr';if(!Object.hasOwn(LANGS,lang))return deny(res,422);
  if(req.headers.authorization!==undefined||req.headers['x-admin-key']!==undefined)return deny(res,401);
  const token=readStaffSessionCookie(req.headers.cookie);if(!token)return deny(res,401);
  if(req.method==='POST'&&(req.headers.origin!==origin||req.headers.host!==new URL(origin).host||(req.headers['sec-fetch-site']!==undefined&&req.headers['sec-fetch-site']!=='same-origin')))return deny(res,403);
  if(req.method==='POST'&&!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return deny(res,415);
  try{
   const owner=await staffAuthStore.getSession(token);if(!owner||owner.businessId!==businessId)return deny(res,401);if(owner.role!=='OWNER')return deny(res,403);
   const access={sessionToken:token,ownerId:owner.id};
   if(req.method==='GET'){
    const rows=await expenseReviewStore.listReceipts(access);
    const summary=await expenseReviewStore.receiptSummary?.(access);
    const notice=url.searchParams.has('saved')?LANGS[lang].saved:url.searchParams.has('reviewed')?LANGS[lang].reviewed:null;
    const policy=HEADERS['Content-Security-Policy']+(uploadEnabled?"; connect-src 'self'":'');
    return reply(res,200,renderPage({rows,lang,csrf:csrfFor(key,token),notice,uploadEnabled,summary}),{'Content-Security-Policy':policy});
   }
   const form=await readForm(req),expected=csrfFor(key,token),supplied=form.get('csrf');
   if(typeof supplied!=='string'||Buffer.byteLength(supplied)!==expected.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return deny(res,403);
   if(form.get('intent')==='CREATE_EXPENSE_DRAFT'){
    const tps=parseMoney(form.get('tps')),tvq=parseMoney(form.get('tvq')),taxes=[];
    if(tps>0)taxes.push({code:'TPS',cents:tps});if(tvq>0)taxes.push({code:'TVQ',cents:tvq});
    await expenseReviewStore.createDraft({...access,receiptId:form.get('receiptId'),previousDraftId:form.get('previousDraftId'),fields:{date:form.get('date'),vendor:form.get('vendor'),currency:'CAD',subtotalCents:parseMoney(form.get('subtotal')),taxes,totalCents:parseMoney(form.get('total'))}});
    return reply(res,303,'',{'Location':'/internal/receipts/review?lang='+lang+'&saved=1'});
   }
   if(form.get('intent')==='REVIEW_EXPENSE'&&!form.has('previousDraftId')){
    await expenseReviewStore.recordReview({...access,draftId:form.get('draftId'),decision:form.get('decision'),confirmedFields:form.getAll('confirmed'),acknowledgedWarnings:form.get('warningsAck')==='1'});
    return reply(res,303,'',{'Location':'/internal/receipts/review?lang='+lang+'&reviewed=1'});
   }
   return deny(res,422);
  }catch(error){
   if(error instanceof ExpenseReviewStoreError)return error.statusCode===409?conflict(res,lang):deny(res,error.statusCode);
   if([400,413,422].includes(error))return deny(res,error);
   return deny(res,503);
  }
 });
 return server;
}
module.exports={attachBrowserExpenseReview,renderPage,csrfFor,parseMoney};
