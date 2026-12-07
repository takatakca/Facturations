'use strict';
const { languageNav } = require('./browser-language');

const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml, money } = require('./dashboard-view');
const { CatalogError } = require('./product-catalog-store');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CSRF = /^[A-Za-z0-9_-]{43}$/;
const FIELDS = ['csrf','intent','revision','name','sku','price','tps','tvq','active'];
const MAX_BYTES = 4096;
const COPY = Object.freeze({
  fr: Object.freeze({
    title:'Produits et services', dashboard:'Tableau de bord', language:'English', other:'en',
    name:'Nom du produit/service', sku:'Code interne (facultatif)', price:'Prix unitaire en CAD',
    tps:'TPS 5 % (si applicable)', tvq:'TVQ 9,975 % (si applicable)',
    active:'État', yes:'Actif', no:'Inactif', new:'Ajouter un produit',
    edit:'Modifier', save:'Enregistrer dans le catalogue', list:'Catalogue privé',
    none:'Aucun produit enregistré.', currency:'CAD',
    notice:'Les taux sont fixés légalement, mais leur applicabilité doit être vérifiée pour chaque transaction. Enregistrer un produit ne crée ni facture ni paiement.',
  }),
  en: Object.freeze({
    title:'Products and services', dashboard:'Dashboard', language:'Français', other:'fr',
    name:'Product/service name', sku:'Internal code (optional)', price:'Unit price in CAD',
    tps:'GST 5% (if applicable)', tvq:'QST 9.975% (if applicable)',
    active:'Status', yes:'Active', no:'Inactive', new:'Add a product',
    edit:'Edit', save:'Save in catalog', list:'Private catalog',
    none:'No products have been saved.', currency:'CAD',
    notice:'Rates are fixed by law, but applicability must be verified for each transaction. Saving a product does not create invoices or payments.',
  }),
  es: Object.freeze({
    title:'Productos y servicios', dashboard:'Panel de control',
    name:'Nombre del producto/servicio', sku:'Código interno (opcional)', price:'Precio unitario en CAD',
    tps:'TPS 5 % (si aplica)', tvq:'TVQ 9,975 % (si aplica)',
    active:'Estado', yes:'Activo', no:'Inactivo', new:'Añadir un producto',
    edit:'Modificar', save:'Guardar en el catálogo', list:'Catálogo privado',
    none:'No hay ningún producto guardado.', currency:'CAD',
    notice:'Las tasas están fijadas por ley, pero su aplicabilidad debe verificarse en cada transacción. Guardar un producto no crea facturas ni pagos.',
  }),
});
const HEADERS = Object.freeze({
  'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY', 'Referrer-Policy':'same-origin',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
});
function reply(res,status,type,body,extra={}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status,{...HEADERS,...extra,'Content-Type':type});res.end(body);
}
function deny(res,status) { reply(res,status,'text/plain; charset=utf-8','Product catalog unavailable'); }

function csrfFor(key,token,id) {
  return crypto.createHmac('sha256',key).update('facturations-products-v1:')
    .update(token).update(':').update(id || 'new').digest('base64url');
}
function formatPrice(cents) {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new TypeError('Invalid price');
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2,'0')}`;
}
function parsePrice(value) {
  if (typeof value !== 'string' || !/^[0-9]{1,10}(?:\.[0-9]{1,2})?$/.test(value)) {
    throw new CatalogError('INVALID_PRICE');
  }
  const [whole,cents=''] = value.split('.');
  const price=Number(BigInt(whole)*100n+BigInt(cents.padEnd(2,'0')));
  if (!Number.isSafeInteger(price) || price > 999999999999) throw new CatalogError('INVALID_PRICE');
  return price;
}
function renderCatalog({products,product=null,lang='fr',csrf}) {
  if (!Object.hasOwn(COPY,lang) || !Array.isArray(products) || products.length>100 ||
      !CSRF.test(csrf || '')) throw new TypeError('Private catalog page required');
  const t=COPY[lang];
  const id=product?.id || null;
  const params=id ? `&amp;id=${id}` : '';
  const formUrl=`/internal/products?lang=${lang}${params}`;
  const rows=products.map(item=>{
    if (!UUID.test(item.id) || !Array.isArray(item.taxCodes)) throw new TypeError('Invalid catalog row');
    const taxes=item.taxCodes.map(x=>escapeHtml(x)).join(' + ') || '—';
    return `<tr><th scope="row">${escapeHtml(item.name)}</th><td>${escapeHtml(item.sku||'—')}</td><td>${escapeHtml(money(String(item.unitPriceCents),lang))}</td><td>${taxes}</td><td>${item.active?t.yes:t.no}</td><td><a href="/internal/products?lang=${lang}&amp;id=${item.id}">${t.edit}</a></td></tr>`;
  }).join('');
  const selected=product || {};
  const opt=(value,label,chosen)=>`<option value="${value}"${chosen?' selected':''}>${label}</option>`;
  const taxChoice=(code,label)=>`<label>${label}<select name="${code.toLowerCase()}">${opt('no',t.no,!selected.taxCodes?.includes(code))}${opt('yes',t.yes,selected.taxCodes?.includes(code))}</select></label>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title} — GROUPE TAKATAK</title><style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0}main{max-width:1040px;margin:auto;padding:clamp(18px,4vw,50px)}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px}.brand{font-weight:800;color:#164b9b;letter-spacing:.1em}nav{display:flex;gap:18px}a{color:#164b9b;font-weight:700}h1{font-size:clamp(1.8rem,4vw,2.7rem)}.panel{background:#fff;border:1px solid #dce5ef;border-radius:16px;padding:clamp(18px,3vw,30px);margin:20px 0}.notice{border-left:4px solid #164b9b;background:#eaf1ff;padding:16px;border-radius:8px;line-height:1.5}label{font-weight:650;display:block;margin-top:16px}input,select{display:block;width:100%;padding:11px;margin-top:5px;border:1px solid #b3c2d6;border-radius:8px;font:inherit}button{background:#164b9b;color:#fff;border:0;border-radius:9px;padding:12px 18px;margin-top:20px;font:inherit;font-weight:700;cursor:pointer}a:focus-visible,input:focus-visible,button:focus-visible,select:focus-visible{outline:3px solid #3567b7;outline-offset:3px}table{border-collapse:collapse;width:100%;min-width:670px}th,td{text-align:left;border-bottom:1px solid #e2e9f2;padding:12px}.scroll{overflow-x:auto}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}@media(max-width:650px){.grid{grid-template-columns:1fr}}
</style></head><body><main><header><div class="brand">GROUPE TAKATAK</div><nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a>${languageNav('/internal/products', lang, id)}</nav></header><h1>${t.title}</h1><p class="notice">${t.notice}</p>
<section class="panel"><h2>${id?t.edit:t.new}</h2><form method="post" action="${formUrl}" autocomplete="off">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="SAVE_PRODUCT_ONLY"><input type="hidden" name="revision" value="${selected.revision||''}">
<div class="grid"><label>${t.name}<input name="name" maxlength="160" required value="${escapeHtml(selected.name||'')}"></label><label>${t.sku}<input name="sku" maxlength="64" value="${escapeHtml(selected.sku||'')}"></label></div>
<div class="grid"><label>${t.price}<input name="price" type="text" inputmode="decimal" required pattern="[0-9]+(\\.[0-9]{1,2})?" value="${formatPrice(selected.unitPriceCents||0)}"></label><label>${t.active}<select name="active">${opt('1',t.yes,selected.active!==false)}${opt('0',t.no,selected.active===false)}</select></label></div>
<div class="grid">${taxChoice('TPS',t.tps)}${taxChoice('TVQ',t.tvq)}</div><button type="submit">${t.save}</button></form></section>
<section class="panel"><h2>${t.list}</h2><div class="scroll"><table><thead><tr><th>${t.name}</th><th>${t.sku}</th><th>${t.price}</th><th>Taxes</th><th>${t.active}</th><th></th></tr></thead><tbody>${rows||`<tr><td colspan="6">${t.none}</td></tr>`}</tbody></table></div></section></main></body></html>`;
}
function sameOrigin(req,origin) {
  return req.headers.origin===origin && req.headers.host===new URL(origin).host &&
    (req.headers['sec-fetch-site']===undefined || req.headers['sec-fetch-site']==='same-origin');
}
function readForm(req) {
  return new Promise((resolve,reject)=>{
    let done=false,size=0;const chunks=[];
    const fail=status=>{if(done)return;done=true;req.resume();reject(status);};
    const len=req.headers['content-length'];
    if(len!==undefined&&(!/^[0-9]+$/.test(len)||Number(len)>MAX_BYTES))return fail(413);
    req.on('data',chunk=>{if(done)return;size+=chunk.length;if(size>MAX_BYTES)return fail(413);chunks.push(chunk);});
    req.on('aborted',()=>fail(400));req.on('error',()=>fail(400));
    req.on('close',()=>{if(!req.complete)fail(400);});
    req.on('end',()=>{if(done)return;done=true;try {
      const str=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
      const params=new URLSearchParams(str);
      if([...params.keys()].length!==FIELDS.length||FIELDS.some(k=>params.getAll(k).length!==1)||
          [...params.keys()].some(k=>!FIELDS.includes(k)))return reject(422);
      resolve(params);
    }catch{reject(422);}});
  });
}
function attachBrowserProductCatalog(server,{origin,businessId,encryptionKeyHex,staffAuthStore,catalogStore}) {
  let valid=false;try{valid=new URL(origin).origin===origin&&origin.startsWith('https://');}catch{}
  if(!server||typeof server.listeners!=='function'||server.listeners('request').length!==1||
     !valid||!businessId||!(/^[a-f0-9]{64}$/i).test(encryptionKeyHex||'')||
     !staffAuthStore||typeof staffAuthStore.getSession!=='function'||
     !catalogStore||!['listProducts','getProduct','saveProduct'].every(x=>typeof catalogStore[x]==='function')) {
    throw new TypeError('Private catalog requires dedicated owner and DB configuration');
  }
  const key=crypto.createHmac('sha256',Buffer.from(encryptionKeyHex,'hex'))
    .update('facturations-catalog-csrf-key-v1').digest();
  const previous=server.listeners('request')[0];
  server.removeListener('request',previous);
  server.on('request',async(req,res)=>{
    let url;try{url=new URL(req.url,'http://localhost');}catch{return previous(req,res);}
    if(url.pathname!=='/internal/products')return previous(req,res);
    if(!['GET','POST'].includes(req.method))return deny(res,405);
    if(url.hash||[...url.searchParams.keys()].some(k=>!['lang','id'].includes(k)||url.searchParams.getAll(k).length!==1))return deny(res,422);
    const lang=url.searchParams.get('lang')||'fr',id=url.searchParams.get('id');
    if(!Object.hasOwn(COPY,lang)||(id!==null&&!UUID.test(id)))return deny(res,422);
    if(req.headers.authorization!==undefined||req.headers['x-admin-key']!==undefined)return deny(res,401);
    const token=readStaffSessionCookie(req.headers.cookie);
    if(!token)return deny(res,401);
    if(req.method==='POST'){
      if(!sameOrigin(req,origin))return deny(res,403);
      if(!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return deny(res,415);
    }
    try{
      const owner=await staffAuthStore.getSession(token);
      if(!owner||owner.businessId!==businessId)return deny(res,401);
      if(owner.role!=='OWNER')return deny(res,403);
      const access={sessionToken:token,ownerId:owner.id};
      if(req.method==='GET'){
        const products=await catalogStore.listProducts(access);
        const product=id===null?null:await catalogStore.getProduct({...access,id});
        return reply(res,200,'text/html; charset=utf-8',renderCatalog({products,product,lang,csrf:csrfFor(key,token,id)}));
      }
      const form=await readForm(req),expected=csrfFor(key,token,id),supplied=form.get('csrf');
      if(!CSRF.test(supplied||'')||
         !crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return deny(res,403);
      if(form.get('intent')!=='SAVE_PRODUCT_ONLY')return deny(res,422);
      const rawRevision=form.get('revision');
      if((id===null&&rawRevision!=='')||
         (id!==null&&!/^[1-9][0-9]{0,9}$/.test(rawRevision||'')))return deny(res,422);
      const rawSku=form.get('sku');
      const input={
        name:form.get('name'),sku:rawSku===''?null:rawSku,
        unitPriceCents:parsePrice(form.get('price')),
        taxCodes:['TPS','TVQ'].filter(x=>form.get(x.toLowerCase())==='yes'),
        active:form.get('active')==='1',
      };
      if(!['1','0'].includes(form.get('active'))||
         !['yes','no'].includes(form.get('tps'))||!['yes','no'].includes(form.get('tvq')))return deny(res,422);
      const saved=await catalogStore.saveProduct({
        ...access,id,expectedRevision:id===null?null:Number(rawRevision),input,
      });
      return reply(res,303,'text/plain; charset=utf-8','',{
        Location:`/internal/products?lang=${lang}&id=${saved.id}`,
      });
    }catch(error){
      if(error instanceof CatalogError&&[403,404,409,422].includes(error.statusCode))return deny(res,error.statusCode);
      if([400,413,422].includes(error))return deny(res,error);
      return deny(res,503);
    }
  });
  return server;
}
module.exports={attachBrowserProductCatalog,renderCatalog,csrfFor,parsePrice};
