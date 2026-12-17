'use strict';

const { TextDecoder } = require('node:util');
const {
  createClientSessionCookie,
  clearClientSessionCookie,
  readClientSessionCookie,
} = require('./client-session-cookie');
const { ClientPortalAuthError } = require('./client-portal-auth-store');

const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const UUID='[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const INVOICE_PATH=new RegExp('^/portal/invoices/('+UUID+')$','i');
const PDF_PATH=new RegExp('^/portal/documents/('+UUID+')\\.pdf$','i');
const MAX_FORM_BYTES=1024;

const HEADERS=Object.freeze({
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'same-origin',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; connect-src 'none'",
});

const COPY=Object.freeze({
  fr:Object.freeze({
    portal:'Portail client', welcome:'Vos factures', subtitle:'Accès sécurisé · GROUPE TAKATAK',
    accessTitle:'Ouvrir votre portail', accessText:'Confirmez pour utiliser ce lien sécurisé à usage unique.',
    continue:'Continuer vers mes factures', signedOut:'Accès sécurisé requis',
    signedOutText:'Utilisez le lien privé reçu pour accéder à vos factures. Aucun numéro de facture ne permet de contourner la connexion.',
    invoices:'Factures publiées', empty:'Aucune facture publiée pour le moment.',
    number:'Facture', date:'Date', due:'Échéance', total:'Total', balance:'Solde',
    state:'État financier', proof:'Portée de preuve', details:'Voir les détails', more:'Voir plus de factures',
    paid:'Payé', refunded:'Remboursé', net:'Net payé', published:'Publiée',
    pdf:'Voir le PDF officiel', back:'Retour aux factures', logout:'Se déconnecter',
    proofSynthetic:'Les données financières affichées proviennent uniquement de preuves de test synthétiques.',
    proofNone:'Aucune preuve financière externe n’est enregistrée.',
    proofVerified:'Une preuve fournisseur vérifiée est présente dans le ledger.',
    sessionError:'Votre session est expirée ou invalide. Utilisez un nouveau lien sécurisé.',
    accessError:'Ce lien est invalide, expiré ou déjà utilisé. Il ne peut pas être soumis de nouveau.',
    accessInvalidTitle:'Lien sécurisé indisponible',
    invalidTitle:'Demande non valide', invalidRequest:'La demande du portail n’est pas valide.',
    unavailableTitle:'Portail temporairement indisponible', unavailable:'Le portail est temporairement indisponible. Réessayez plus tard.',
    notFoundTitle:'Introuvable', notFound:'La ressource demandée est introuvable ou n’est plus publiée.',
    fingerprint:'Empreinte technique du document',
    financial:Object.freeze({
      NO_EVIDENCE:'Aucune preuve',UNPAID:'Non payée',PARTIALLY_PAID:'Partiellement payée',
      PAID:'Payée',OVERPAID:'Surpayée',FULLY_REFUNDED:'Entièrement remboursée',
      REFUND_EXCEEDS_PAYMENTS:'Remboursement supérieur aux paiements',
    }),
  }),
  en:Object.freeze({
    portal:'Client portal', welcome:'Your invoices', subtitle:'Secure access · GROUPE TAKATAK',
    accessTitle:'Open your portal', accessText:'Confirm to use this secure one-time link.',
    continue:'Continue to my invoices', signedOut:'Secure access required',
    signedOutText:'Use the private link you received to access your invoices. An invoice number alone never bypasses sign-in.',
    invoices:'Published invoices', empty:'No published invoices yet.',
    number:'Invoice', date:'Date', due:'Due', total:'Total', balance:'Balance',
    state:'Financial status', proof:'Evidence scope', details:'View details', more:'View more invoices',
    paid:'Paid', refunded:'Refunded', net:'Net paid', published:'Published',
    pdf:'View official PDF', back:'Back to invoices', logout:'Sign out',
    proofSynthetic:'Financial data shown here comes only from synthetic test evidence.',
    proofNone:'No external financial evidence is recorded.',
    proofVerified:'Verified provider evidence is present in the ledger.',
    sessionError:'Your session expired or is invalid. Use a new secure link.',
    accessError:'This link is invalid, expired, or already used. It cannot be submitted again.',
    accessInvalidTitle:'Secure link unavailable',
    invalidTitle:'Invalid request', invalidRequest:'The portal request is not valid.',
    unavailableTitle:'Portal temporarily unavailable', unavailable:'The portal is temporarily unavailable. Try again later.',
    notFoundTitle:'Not found', notFound:'The requested resource was not found or is no longer published.',
    fingerprint:'Technical document fingerprint',
    financial:Object.freeze({
      NO_EVIDENCE:'No evidence',UNPAID:'Unpaid',PARTIALLY_PAID:'Partially paid',
      PAID:'Paid',OVERPAID:'Overpaid',FULLY_REFUNDED:'Fully refunded',
      REFUND_EXCEEDS_PAYMENTS:'Refund exceeds payments',
    }),
  }),
  es:Object.freeze({
    portal:'Portal del cliente', welcome:'Sus facturas', subtitle:'Acceso seguro · GROUPE TAKATAK',
    accessTitle:'Abrir su portal', accessText:'Confirme para usar este enlace seguro de un solo uso.',
    continue:'Continuar a mis facturas', signedOut:'Se requiere acceso seguro',
    signedOutText:'Utilice el enlace privado que recibió para acceder a sus facturas. Un número de factura por sí solo nunca permite eludir el inicio de sesión.',
    invoices:'Facturas publicadas', empty:'Aún no hay facturas publicadas.',
    number:'Factura', date:'Fecha', due:'Vencimiento', total:'Total', balance:'Saldo',
    state:'Estado financiero', proof:'Alcance de la prueba', details:'Ver los detalles', more:'Ver más facturas',
    paid:'Pagado', refunded:'Reembolsado', net:'Neto pagado', published:'Publicada',
    pdf:'Ver el PDF oficial', back:'Volver a las facturas', logout:'Cerrar sesión',
    proofSynthetic:'Los datos financieros mostrados provienen únicamente de pruebas sintéticas de ensayo.',
    proofNone:'No hay ninguna prueba financiera externa registrada.',
    proofVerified:'Hay una prueba verificada del proveedor en el libro mayor.',
    sessionError:'Su sesión ha caducado o no es válida. Utilice un nuevo enlace seguro.',
    accessError:'Este enlace no es válido, ha caducado o ya se ha utilizado. No se puede volver a enviar.',
    accessInvalidTitle:'Enlace seguro no disponible',
    invalidTitle:'Solicitud no válida', invalidRequest:'La solicitud del portal no es válida.',
    unavailableTitle:'Portal temporalmente no disponible', unavailable:'El portal no está disponible temporalmente. Inténtelo más tarde.',
    notFoundTitle:'No encontrado', notFound:'El recurso solicitado no se encontró o ya no está publicado.',
    fingerprint:'Huella técnica del documento',
    financial:Object.freeze({
      NO_EVIDENCE:'Sin prueba',UNPAID:'No pagada',PARTIALLY_PAID:'Pagada parcialmente',
      PAID:'Pagada',OVERPAID:'Pagada en exceso',FULLY_REFUNDED:'Reembolsada por completo',
      REFUND_EXCEEDS_PAYMENTS:'Reembolso superior a los pagos',
    }),
  }),
});

function escapeHtml(value){
  return String(value??'').replace(/[&<>"']/g,char=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
  })[char]);
}
function money(cents,language){
  if(!Number.isSafeInteger(cents)) return '—';
  const negative=cents<0;
  const absolute=BigInt(Math.abs(cents));
  const whole=(absolute/100n).toString();
  const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,language==='fr'?'\u202f':',');
  const fraction=(absolute%100n).toString().padStart(2,'0');
  const amount=language==='fr'?grouped+','+fraction+'\u00a0$ CA':'CA$'+grouped+'.'+fraction;
  return negative?'−'+amount:amount;
}
function languageOf(url){
  if([...url.searchParams.keys()].some(key=>key!=='lang') || url.searchParams.getAll('lang').length>1) return null;
  const language=url.searchParams.get('lang')??'fr';
  return Object.hasOwn(COPY,language)?language:null;
}
function portalListQuery(url){
  if([...url.searchParams.keys()].some(key=>!['lang','cursor'].includes(key)) ||
     url.searchParams.getAll('lang').length>1 || url.searchParams.getAll('cursor').length>1) return null;
  const language=url.searchParams.get('lang')??'fr';
  if(!Object.hasOwn(COPY,language)) return null;
  const cursor=url.searchParams.get('cursor');
  if(cursor!==null && (cursor.length<1 || cursor.length>512 || !/^[A-Za-z0-9_-]+$/u.test(cursor))) return null;
  return Object.freeze({language,cursor});
}
function languageWithToken(url){
  if([...url.searchParams.keys()].some(key=>!['lang','token'].includes(key)) ||
     url.searchParams.getAll('lang').length>1 || url.searchParams.getAll('token').length!==1) return null;
  const language=url.searchParams.get('lang')??'fr';
  const token=url.searchParams.get('token');
  return Object.hasOwn(COPY,language) && TOKEN.test(token)?{language,token}:null;
}
function sameOrigin(request,origin){
  const host=new URL(origin).host;
  return request.headers.origin===origin && request.headers.host===host &&
    (request.headers['sec-fetch-site']===undefined || request.headers['sec-fetch-site']==='same-origin') &&
    request.headers.authorization===undefined && request.headers['x-admin-key']===undefined;
}
function safeGet(request,origin){
  return request.headers.host===new URL(origin).host &&
    request.headers.authorization===undefined && request.headers['x-admin-key']===undefined;
}
function reply(response,status,extra={},body=''){
  if(response.headersSent || response.destroyed) return;
  response.writeHead(status,{...HEADERS,...extra});
  response.end(body);
}
function page(language,title,body,hrefFor=null){
  const t=COPY[language];
  const LABELS={fr:'Français',en:'English',es:'Español'};
  const href=hrefFor??(code=>'/portal?lang='+code);
  const langNav=Object.keys(LABELS).map(code=>code===language?`<span class="lang" lang="${code}" aria-current="true">${LABELS[code]}</span>`:`<a class="lang" href="${escapeHtml(href(code))}" lang="${code}">${LABELS[code]}</a>`).join(' · ');
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — GROUPE TAKATAK</title><style>
:root{color-scheme:light;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f3f6fa;color:#152338}*{box-sizing:border-box}body{margin:0;line-height:1.5;overflow-wrap:anywhere}main{max-width:980px;margin:auto;padding:clamp(18px,4vw,52px)}header{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;margin-bottom:30px}header>div,.row>div{min-width:0}header nav{flex:none;max-width:100%}.brand{font-size:.78rem;font-weight:850;letter-spacing:.12em;color:#14536b}.lang{display:inline-block;padding-block:6px;font-weight:750;color:#164b9b;text-decoration:none}.lang:focus-visible,a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #3567b7;outline-offset:3px}h1{font-size:clamp(2rem,6vw,3.1rem);line-height:1.08;margin:.35rem 0}h2,h3{line-height:1.25}.muted{color:#52647c}.panel,.card{background:#fff;border:1px solid #dce5ef;border-radius:18px;box-shadow:0 4px 18px rgba(12,28,48,.04)}.panel{padding:clamp(20px,4vw,38px)}.cards{display:grid;gap:14px}.card{padding:20px}.row{display:flex;flex-wrap:wrap;justify-content:space-between;gap:14px}.number{font-weight:850;font-size:1.1rem;margin:0}.money{font-weight:850;font-variant-numeric:tabular-nums}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:22px 0;padding:0}.metric{padding:16px;border-radius:12px;background:#f6f8fb}.metric dt{color:#52647c;font-size:.84rem}.metric dd{font-weight:800;margin:4px 0 0;overflow-wrap:anywhere}.button,button{display:inline-block;border:0;border-radius:10px;padding:12px 16px;background:#164b9b;color:#fff;font:inherit;font-weight:800;text-decoration:none;cursor:pointer}.secondary{background:#fff;color:#173e76;border:2px solid #64748b}.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px}.actions form{margin:0}.notice{border-left:4px solid #3567b7;background:#eaf1ff;color:#234576;padding:13px 15px;border-radius:8px;margin:16px 0}.danger{border-left-color:#9a3030;background:#fff1f1;color:#702020}.empty{text-align:center;color:#52647c;padding:38px 12px}.hash{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.82rem;overflow-wrap:anywhere}.hash summary{font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-weight:700;cursor:pointer}.hash code{display:block;margin-top:8px}.status{display:inline-block;border-radius:999px;padding:4px 10px;font-weight:800;font-size:.82rem;border:1px solid currentColor}.status-neutral{background:#eef2f7;color:#334155}.status-warning{background:#fff7ed;color:#7c2d12}.status-paid{background:#dcfce7;color:#14532d}.status-info{background:#dbeafe;color:#1e3a8a}.status-danger{background:#fee2e2;color:#7f1d1d}footer{margin-top:30px;color:#52647c;font-size:.8rem}@media(max-width:650px){header{flex-direction:column;gap:0;margin-bottom:18px}.grid{grid-template-columns:1fr}.row{display:block}.row .money{margin-top:8px}}@media(prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important;animation:none!important}}
</style></head><body><main><header><div><div class="brand">GROUPE TAKATAK</div><h1>${escapeHtml(title)}</h1><p class="muted">${escapeHtml(t.subtitle)}</p></div><nav aria-label="Language / Langue / Idioma">${langNav}</nav></header>${body}<footer>${escapeHtml(t.portal)} · GROUPE TAKATAK</footer></main></body></html>`;
}
function languageHint(url){
  const candidate=url.searchParams.get('lang');
  return candidate && Object.hasOwn(COPY,candidate)?candidate:'fr';
}
function renderError(language,kind){
  const t=COPY[language];
  const copy=kind==='notFound'?[t.notFoundTitle,t.notFound]:
    kind==='unavailable'?[t.unavailableTitle,t.unavailable]:[t.invalidTitle,t.invalidRequest];
  return page(language,copy[0],`<section class="panel"><p class="notice danger" role="alert">${escapeHtml(copy[1])}</p></section>`);
}
function renderAccess(language,token){
  const t=COPY[language];
  return page(language,t.accessTitle,`<section class="panel"><p>${escapeHtml(t.accessText)}</p><form method="post" action="/portal/access?lang=${language}"><input type="hidden" name="token" value="${escapeHtml(token)}"><button type="submit">${escapeHtml(t.continue)}</button></form></section>`,code=>`/portal/access?lang=${code}&token=${encodeURIComponent(token)}`);
}
function renderAccessError(language){
  const t=COPY[language];
  return page(language,t.accessInvalidTitle,`<section class="panel"><p class="notice danger" role="alert">${escapeHtml(t.accessError)}</p><p>${escapeHtml(t.signedOutText)}</p></section>`);
}
function renderSignedOut(language){
  const t=COPY[language];
  return page(language,t.signedOut,`<section class="panel"><p class="notice danger" role="alert">${escapeHtml(t.sessionError)}</p><p>${escapeHtml(t.signedOutText)}</p></section>`);
}
function proofNotice(payment,language){
  const t=COPY[language];
  if(payment.proofScope==='VERIFIED_PROVIDER_PRESENT' && payment.externallyVerified===true) return t.proofVerified;
  if(payment.proofScope==='SYNTHETIC_ONLY' && payment.externallyVerified===false) return t.proofSynthetic;
  if(payment.proofScope==='NONE' && payment.externallyVerified===false) return t.proofNone;
  throw new TypeError('Unsupported payment evidence state');
}
const STATUS_CLASS=Object.freeze({
  NO_EVIDENCE:'status-neutral',
  UNPAID:'status-warning',
  PARTIALLY_PAID:'status-warning',
  PAID:'status-paid',
  OVERPAID:'status-info',
  FULLY_REFUNDED:'status-neutral',
  REFUND_EXCEEDS_PAYMENTS:'status-danger',
});
function statusView(payment,language){
  const label=COPY[language].financial[payment.financialState];
  const className=STATUS_CLASS[payment.financialState];
  if(!label || !className) throw new TypeError('Unsupported financial state');
  return Object.freeze({label,className});
}
function renderList(input,language,currentCursor=null){
  const t=COPY[language];
  const pageData=Array.isArray(input)?{invoices:input,nextCursor:null}:input;
  if(!pageData || !Array.isArray(pageData.invoices)) throw new TypeError('Portal invoice page required');
  const invoices=pageData.invoices;
  const cards=invoices.map(item=>{
    const status=statusView(item.payment,language);
    const headingId='invoice-'+String(item.issuedInvoiceId).replace(/[^A-Za-z0-9_-]/g,'');
    const invoiceLabel=t.number+' '+item.officialInvoiceNumber;
    return `<article class="card" aria-labelledby="${escapeHtml(headingId)}"><div class="row"><div><h3 id="${escapeHtml(headingId)}" class="number">${escapeHtml(invoiceLabel)}</h3><div class="muted">${escapeHtml(t.date)}: ${escapeHtml(item.invoiceDate)} · ${escapeHtml(t.due)}: ${escapeHtml(item.dueDate)}</div></div><div class="money">${escapeHtml(money(item.totalCents,language))}</div></div><dl class="grid"><div class="metric"><dt>${escapeHtml(t.state)}</dt><dd><span class="status ${status.className}">${escapeHtml(status.label)}</span></dd></div><div class="metric"><dt>${escapeHtml(t.balance)}</dt><dd>${escapeHtml(money(item.payment.balanceCents,language))}</dd></div></dl><p class="notice" role="note">${escapeHtml(proofNotice(item.payment,language))}</p><a class="button secondary" href="/portal/invoices/${encodeURIComponent(item.issuedInvoiceId)}?lang=${language}">${escapeHtml(t.details+': '+invoiceLabel)}</a></article>`;
  }).join('');
  const next=pageData.nextCursor?`<p class="actions"><a class="button secondary" rel="next" href="/portal?lang=${language}&amp;cursor=${encodeURIComponent(pageData.nextCursor)}">${escapeHtml(t.more)}</a></p>`:'';
  const hrefFor=code=>'/portal?lang='+code+(currentCursor?'&cursor='+encodeURIComponent(currentCursor):'');
  return page(language,t.welcome,`<section aria-labelledby="published-title"><h2 id="published-title">${escapeHtml(t.invoices)}</h2><div class="cards">${cards||`<div class="panel empty">${escapeHtml(t.empty)}</div>`}</div>${next}</section><div class="actions"><form method="post" action="/portal/logout?lang=${language}"><button class="secondary" type="submit">${escapeHtml(t.logout)}</button></form></div>`,hrefFor);
}
function renderDetail(item,language){
  const t=COPY[language];
  const status=statusView(item.payment,language);
  const hrefFor=code=>`/portal/invoices/${encodeURIComponent(item.issuedInvoiceId)}?lang=${code}`;
  return page(language,t.number+' '+item.officialInvoiceNumber,`<article class="panel" aria-labelledby="invoice-detail-title"><div class="row"><div><h2 id="invoice-detail-title" class="number">${escapeHtml(t.number)} ${escapeHtml(item.officialInvoiceNumber)}</h2><div class="muted">${escapeHtml(t.date)}: ${escapeHtml(item.invoiceDate)} · ${escapeHtml(t.due)}: ${escapeHtml(item.dueDate)}</div></div><div class="money">${escapeHtml(money(item.totalCents,language))}</div></div><dl class="grid"><div class="metric"><dt>${escapeHtml(t.paid)}</dt><dd>${escapeHtml(money(item.payment.paidCents,language))}</dd></div><div class="metric"><dt>${escapeHtml(t.refunded)}</dt><dd>${escapeHtml(money(item.payment.refundedCents,language))}</dd></div><div class="metric"><dt>${escapeHtml(t.net)}</dt><dd>${escapeHtml(money(item.payment.netPaidCents,language))}</dd></div><div class="metric"><dt>${escapeHtml(t.balance)}</dt><dd>${escapeHtml(money(item.payment.balanceCents,language))}</dd></div></dl><p><span class="status ${status.className}">${escapeHtml(status.label)}</span></p><p class="notice" role="note">${escapeHtml(proofNotice(item.payment,language))}</p><details class="hash"><summary>${escapeHtml(t.fingerprint)}</summary><code>SHA-256: ${escapeHtml(item.qualifiedDocumentSha256)}</code></details><div class="actions"><a class="button" href="/portal/documents/${item.qualifiedDocumentId}.pdf">${escapeHtml(t.pdf)}</a><a class="button secondary" href="/portal?lang=${language}">${escapeHtml(t.back)}</a></div></article>`,hrefFor);
}
// The return URL is public and forgeable. Never treat a query value as a payment event.
function checkoutReturn(request,response,url,origin,resolveLanguage){
  if(request.method!=='GET') return reply(response,405,{Allow:'GET'});
  if(!safeGet(request,origin)) return reply(response,403);
  const params=url.searchParams;
  const language=resolveLanguage(params.get('lang'),request.headers.cookie,request.headers['accept-language']);
  if(!Object.hasOwn(COPY,language) || params.getAll('lang').length>1 || params.getAll('status').length>1 ||
      [...params.keys()].some(k=>k!=='status' && k!=='lang') ||
      (params.has('status') && !['success','cancel'].includes(params.get('status')))){
    return reply(response,422);
  }
  const message={
    fr:'Cette page ne confirme aucun paiement. Consultez le solde de votre facture dans le portail avant de réessayer. La mise à jour peut prendre quelques minutes.',
    en:'This page does not confirm a payment. Check your invoice balance in the portal before trying again. An update can take a few minutes.',
    es:'Esta página no confirma ningún pago. Consulte el saldo de su factura en el portal antes de volver a intentarlo. La actualización puede tardar unos minutos.',
  }[language];
  const t=COPY[language];
  const html=page(language,t.portal,
    `<section class="panel"><p class="notice">${escapeHtml(message)}</p><a class="button" href="/portal?lang=${language}">${escapeHtml(t.back)}</a></section>`,
    code=>'/pay/return?lang='+code);
  return reply(response,200,{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow'},html);
}

function readTokenForm(request){
  return new Promise((resolve,reject)=>{
    let length=0; const chunks=[]; let done=false;
    const declared=request.headers['content-length'];
    if(declared!==undefined && (!/^\d+$/.test(declared)||Number(declared)>MAX_FORM_BYTES)){
      request.resume(); return reject(413);
    }
    request.on('data',chunk=>{
      if(done) return;
      length+=chunk.length;
      if(length>MAX_FORM_BYTES){done=true;request.resume();return reject(413);}
      chunks.push(chunk);
    });
    request.on('error',()=>{if(!done){done=true;reject(400);}});
    request.on('end',()=>{
      if(done) return; done=true;
      try{
        const decoded=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
        const params=new URLSearchParams(decoded);
        if(params.size!==1 || params.getAll('token').length!==1 || !TOKEN.test(params.get('token'))) return reject(422);
        resolve(params.get('token'));
      }catch{reject(400);}
    });
  });
}

function attachBrowserClientPortal(server,{origin,authStore,readStore,resolveLanguage}={}){
  if(!server || typeof server.listeners!=='function' || server.listeners('request').length!==1 ||
     typeof origin!=='string' || !/^https:\/\//u.test(origin) || new URL(origin).origin!==origin ||
     !authStore || typeof authStore.redeemAccessLink!=='function' ||
     typeof authStore.revokeSession!=='function' ||
     !readStore || (typeof readStore.listInvoicePage!=='function' && typeof readStore.listInvoices!=='function') ||
     typeof readStore.getInvoice!=='function' || typeof readStore.getQualifiedPdf!=='function'){
    throw new TypeError('HTTPS client portal dependencies required');
  }
  const previous=server.listeners('request')[0];
  server.removeListener('request',previous);
  server.on('request',async(request,response)=>{
    let url;
    try{url=new URL(request.url,'http://localhost');}catch{return previous(request,response);}
    const invoiceMatch=INVOICE_PATH.exec(url.pathname);
    const pdfMatch=PDF_PATH.exec(url.pathname);
    const portalRoute=url.pathname==='/portal';
    const accessRoute=url.pathname==='/portal/access';
    const logoutRoute=url.pathname==='/portal/logout';
    const returnRoute=url.pathname==='/pay/return' && typeof resolveLanguage==='function';
    if(!portalRoute && !accessRoute && !logoutRoute && !invoiceMatch && !pdfMatch && !returnRoute){
      return previous(request,response);
    }
    const hint=languageHint(url);
    if(request.headers.authorization!==undefined || request.headers['x-admin-key']!==undefined){
      return reply(response,401,{'Content-Type':'text/html; charset=utf-8'},renderError(hint,'unavailable'));
    }

    if(returnRoute) return checkoutReturn(request,response,url,origin,resolveLanguage);

    if(accessRoute && request.method==='GET'){
      const parsed=languageWithToken(url);
      if(!parsed || !safeGet(request,origin)){
        return reply(response,422,{'Content-Type':'text/html; charset=utf-8'},renderError(hint,'invalid'));
      }
      return reply(response,200,{'Content-Type':'text/html; charset=utf-8'},renderAccess(parsed.language,parsed.token));
    }

    const listQuery=portalRoute?portalListQuery(url):null;
    const language=portalRoute?listQuery?.language:languageOf(url);
    if(!language) return reply(response,422,{'Content-Type':'text/html; charset=utf-8'},renderError(hint,'invalid'));

    if(accessRoute){
      if(request.method!=='POST') return reply(response,405,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
      if(!sameOrigin(request,origin)) return reply(response,403,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
      if(!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers['content-type']||'')){
        return reply(response,415,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
      }
      let token;
      try{token=await readTokenForm(request);}catch(status){
        return reply(response,status===413?413:status===422?422:400,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
      }
      try{
        const session=await authStore.redeemAccessLink({token});
        return reply(response,303,{
          Location:'/portal?lang='+language,
          'Set-Cookie':createClientSessionCookie(session.token),
        });
      }catch(error){
        if(error instanceof ClientPortalAuthError && error.statusCode===401){
          return reply(response,401,{'Content-Type':'text/html; charset=utf-8'},renderAccessError(language));
        }
        return reply(response,503,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'unavailable'));
      }
    }

    const sessionToken=readClientSessionCookie(request.headers.cookie);
    if(logoutRoute){
      if(request.method!=='POST') return reply(response,405,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
      if(!sameOrigin(request,origin)) return reply(response,403,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
      try{if(sessionToken) await authStore.revokeSession(sessionToken);}catch{
        return reply(response,503,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'unavailable'));
      }
      return reply(response,303,{
        Location:'/portal?lang='+language,
        'Set-Cookie':clearClientSessionCookie(),
      });
    }

    if(request.method!=='GET') return reply(response,405,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
    if(!safeGet(request,origin)) return reply(response,403,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'invalid'));
    if(!sessionToken) return reply(response,401,{'Content-Type':'text/html; charset=utf-8'},renderSignedOut(language));

    try{
      if(portalRoute){
        const pageResult=typeof readStore.listInvoicePage==='function'
          ? await readStore.listInvoicePage({sessionToken,cursor:listQuery.cursor})
          : {invoices:await readStore.listInvoices({sessionToken}),nextCursor:null};
        return reply(response,200,{'Content-Type':'text/html; charset=utf-8'},renderList(pageResult,language,listQuery.cursor));
      }
      if(invoiceMatch){
        const invoice=await readStore.getInvoice({sessionToken,issuedInvoiceId:invoiceMatch[1]});
        return reply(response,200,{'Content-Type':'text/html; charset=utf-8'},renderDetail(invoice,language));
      }
      if(pdfMatch){
        const pdf=await readStore.getQualifiedPdf({sessionToken,qualifiedDocumentId:pdfMatch[1]});
        return reply(response,200,{
          'Content-Type':'application/pdf',
          'Content-Length':String(pdf.byteLength),
          'Content-Disposition':'inline; filename="invoice.pdf"',
        },pdf.pdfBytes);
      }
    }catch(error){
      const status=error && Number.isInteger(error.statusCode) ? error.statusCode : 503;
      if(status===401) return reply(response,401,{'Content-Type':'text/html; charset=utf-8','Set-Cookie':clearClientSessionCookie()},renderSignedOut(language));
      if(status===404) return reply(response,404,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'notFound'));
      return reply(response,503,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'unavailable'));
    }
    return reply(response,404,{'Content-Type':'text/html; charset=utf-8'},renderError(language,'notFound'));
  });
  return server;
}

module.exports={
  attachBrowserClientPortal,renderAccess,renderAccessError,renderSignedOut,renderError,renderList,renderDetail,
  readTokenForm,sameOrigin,
};
