'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');

const {resolveLanguage}=require('../src/browser-language');
const {attachBrowserClientPortal}=require('../src/browser-client-portal');
const {ClientPortalAuthError}=require('../src/client-portal-auth-store');

const ORIGIN='https://portal.example.test';
const ACCESS_TOKEN='T'.repeat(43);
const SESSION_TOKEN='S'.repeat(43);
const INVOICE_ID='11111111-1111-4111-8111-111111111111';
const DOCUMENT_ID='22222222-2222-4222-8222-222222222222';

function request(port,{method='GET',path='/',headers={},body=''}={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({
      host:'127.0.0.1',port,method,path,
      headers:{Host:'portal.example.test',...headers},
    },res=>{
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve({
        status:res.statusCode,
        headers:res.headers,
        body:Buffer.concat(chunks),
      }));
    });
    req.on('error',reject);
    if(body) req.write(body);
    req.end();
  });
}

test('Checkout return is multilingual, neutral and never a receipt, redirect or data lookup', async () => {
  let calls = 0;
  const unexpected = async () => { calls++; throw new Error('Unexpected read or write'); };
  const server = http.createServer((req,res) => { res.writeHead(404); res.end(); });
  attachBrowserClientPortal(server, {
    origin: ORIGIN, resolveLanguage, authStore: { redeemAccessLink: unexpected, revokeSession: unexpected },
    readStore: { listInvoices: unexpected, getInvoice: unexpected, getQualifiedPdf: unexpected },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const copy = {
      fr: 'Cette page ne confirme aucun paiement.',
      en: 'This page does not confirm a payment.',
      es: 'Esta página no confirma ningún pago.',
    };
    for (const lang of Object.keys(copy)) {
      const variants = [];
      for (const status of ['success', 'cancel']) {
        const path = '/pay/return?status=' + status + '&lang=' + lang;
        const response = await request(port, { path, headers: { Cookie: '__Host-facturations_client_session=' + SESSION_TOKEN } });
        assert.equal(response.status, 200);
        assert.equal(response.headers.location, undefined);
        assert.equal(response.headers['set-cookie'], undefined);
        assert.match(response.headers['cache-control'], /no-store/);
        assert.match(response.headers['content-security-policy'], /default-src 'none'/);
        const html = response.body.toString();
        assert.ok(html.includes('<html lang="' + lang + '"'));
        assert.ok(html.includes(copy[lang]));
        assert.ok(html.includes('href="/portal?lang=' + lang + '"'));
        for (const other of Object.keys(copy).filter(code => code !== lang)) {
          assert.ok(html.includes('href="/pay/return?lang=' + other + '"'));
        }
        assert.doesNotMatch(html, /<form|<script|https?:|status=|token=|<iframe/i);
        assert.ok(!html.includes(SESSION_TOKEN));
        variants.push(html);
      }
      assert.equal(variants[0], variants[1]);
    }
    const picked = await request(port, { path: '/pay/return?status=success', headers: { 'Accept-Language': 'es-CA' } });
    assert.match(picked.body.toString(), /<html lang="es"/);
    assert.equal((await request(port, { path: '/pay/return?lang=en' })).status, 200);
    for (const query of ['status=paid', 'status=', 'status=success&status=cancel', 'next=https://evil.example.test',
      'lang=fr&lang=en', 'lang=de', 'token=unsafe', 'status=success&invoice=1']) {
      const invalid = await request(port, { path: '/pay/return?' + query });
      assert.equal(invalid.status, 422);
      assert.doesNotMatch(invalid.body.toString(), /unsafe|evil/);
    }
    const path = '/pay/return?status=success';
    assert.equal((await request(port, { method: 'POST', path })).status, 405);
    assert.equal((await request(port, { path, headers: { Host: 'other.example.test' } })).status, 403);
    assert.equal((await request(port, { path, headers: { Authorization: 'Bearer fictitious' } })).status, 401);
    assert.equal((await request(port, { path, headers: { 'X-Admin-Key': 'fictitious' } })).status, 401);
    assert.equal(calls, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('client portal browser flow confirms link, uses secure cookie, lists scoped invoices and serves PDF',async()=>{
  let redeemed=0;
  let revoked=0;
  const authStore={
    async redeemAccessLink({token}){
      redeemed+=1;
      assert.equal(token,ACCESS_TOKEN);
      return {token:SESSION_TOKEN,customer:{id:'c1'},expiresAt:new Date(Date.now()+3600000).toISOString()};
    },
    async revokeSession(token){
      assert.equal(token,SESSION_TOKEN);
      revoked+=1;
      return true;
    },
  };
  const invoice={
    issuedInvoiceId:INVOICE_ID,
    qualifiedDocumentId:DOCUMENT_ID,
    officialInvoiceNumber:'INV-2026-0001',
    invoiceDate:'2026-09-26',
    dueDate:'2026-10-26',
    currency:'CAD',
    totalCents:12345,
    qualifiedDocumentSha256:'a'.repeat(64),
    publishedAt:'2026-09-26T12:00:00.000Z',
    payment:{
      paidCents:5000,refundedCents:0,netPaidCents:5000,balanceCents:7345,
      financialState:'PARTIALLY_PAID',proofScope:'SYNTHETIC_ONLY',externallyVerified:false,
    },
  };
  const readStore={
    async listInvoices({sessionToken}){assert.equal(sessionToken,SESSION_TOKEN);return [invoice];},
    async getInvoice({sessionToken,issuedInvoiceId}){
      assert.equal(sessionToken,SESSION_TOKEN);
      assert.equal(issuedInvoiceId,INVOICE_ID);
      return invoice;
    },
    async getQualifiedPdf({sessionToken,qualifiedDocumentId}){
      assert.equal(sessionToken,SESSION_TOKEN);
      assert.equal(qualifiedDocumentId,DOCUMENT_ID);
      const pdf=Buffer.from('%PDF-1.4\nsynthetic\n%%EOF\n','ascii');
      return {qualifiedDocumentId,issuedInvoiceId:INVOICE_ID,contentType:'application/pdf',
        contentSha256:'b'.repeat(64),byteLength:pdf.length,pdfBytes:pdf};
    },
  };

  const server=http.createServer((req,res)=>{res.writeHead(404);res.end('fallback');});
  attachBrowserClientPortal(server,{origin:ORIGIN,authStore,readStore});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  try{
    const access=await request(port,{path:'/portal/access?lang=fr&token='+ACCESS_TOKEN});
    assert.equal(access.status,200);
    assert.equal(redeemed,0,'GET must not consume a magic link');
    assert.match(access.body.toString(),/Continuer vers mes factures/);
    assert.match(access.body.toString(),new RegExp('/portal/access\\?lang=en&amp;token='+ACCESS_TOKEN));

    const body='token='+ACCESS_TOKEN;
    const redeem=await request(port,{
      method:'POST',path:'/portal/access?lang=fr',
      headers:{
        Origin:ORIGIN,
        'Sec-Fetch-Site':'same-origin',
        'Content-Type':'application/x-www-form-urlencoded',
        'Content-Length':Buffer.byteLength(body),
      },body,
    });
    assert.equal(redeem.status,303);
    assert.equal(redeemed,1);
    assert.equal(redeem.headers.location,'/portal?lang=fr');
    const cookie=redeem.headers['set-cookie'][0].split(';')[0];

    const list=await request(port,{path:'/portal?lang=fr',headers:{Cookie:cookie}});
    assert.equal(list.status,200);
    assert.match(list.body.toString(),/INV-2026-0001/);
    assert.match(list.body.toString(),/Partiellement payée/);
    assert.match(list.body.toString(),/preuves de test synthétiques/);

    const detail=await request(port,{path:'/portal/invoices/'+INVOICE_ID+'?lang=en',headers:{Cookie:cookie}});
    assert.equal(detail.status,200);
    assert.match(detail.body.toString(),/Partially paid/);
    assert.match(detail.body.toString(),/CA\$123\.45/);

    const pdf=await request(port,{path:'/portal/documents/'+DOCUMENT_ID+'.pdf',headers:{Cookie:cookie}});
    assert.equal(pdf.status,200);
    assert.equal(pdf.headers['content-type'],'application/pdf');
    assert.equal(pdf.body.subarray(0,5).toString(),'%PDF-');

    const logout=await request(port,{
      method:'POST',path:'/portal/logout?lang=fr',
      headers:{Cookie:cookie,Origin:ORIGIN,'Sec-Fetch-Site':'same-origin'},
    });
    assert.equal(logout.status,303);
    assert.equal(revoked,1);
    assert.match(logout.headers['set-cookie'][0],/Max-Age=0/);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});

test('client portal distinguishes invalid magic link from auth-store outage',async()=>{
  const readStore={
    async listInvoices(){return [];},
    async getInvoice(){throw new Error('must not be called');},
    async getQualifiedPdf(){throw new Error('must not be called');},
  };

  async function redeemWith(error){
    const authStore={
      async redeemAccessLink(){throw error;},
      async revokeSession(){return false;},
    };
    const server=http.createServer((req,res)=>{res.writeHead(404);res.end('fallback');});
    attachBrowserClientPortal(server,{origin:ORIGIN,authStore,readStore});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const port=server.address().port;
    try{
      const body='token='+ACCESS_TOKEN;
      return await request(port,{
        method:'POST',path:'/portal/access?lang=fr',
        headers:{
          Origin:ORIGIN,
          'Sec-Fetch-Site':'same-origin',
          'Content-Type':'application/x-www-form-urlencoded',
          'Content-Length':Buffer.byteLength(body),
        },body,
      });
    }finally{
      await new Promise(resolve=>server.close(resolve));
    }
  }

  const invalid=await redeemWith(new ClientPortalAuthError('INVALID_CLIENT_ACCESS_LINK',401));
  assert.equal(invalid.status,401);
  assert.match(invalid.body.toString(),/invalide, expiré ou déjà utilisé/);
  assert.doesNotMatch(invalid.body.toString(),/<form\b/);
  assert.doesNotMatch(invalid.body.toString(),new RegExp(ACCESS_TOKEN));

  const unavailable=await redeemWith(new Error('synthetic database outage secret-detail'));
  assert.equal(unavailable.status,503);
  assert.match(unavailable.body.toString(),/Portail temporairement indisponible/);
  assert.match(unavailable.body.toString(),/role="alert"/);
  assert.equal(unavailable.body.toString().includes('secret-detail'),false);
});

test('client portal rejects direct sessionless access and cross-origin redemption',async()=>{
  const authStore={
    async redeemAccessLink(){throw new Error('must not be called');},
    async revokeSession(){return false;},
  };
  const readStore={
    async listInvoices(){throw new Error('must not be called');},
    async getInvoice(){throw new Error('must not be called');},
    async getQualifiedPdf(){throw new Error('must not be called');},
  };
  const server=http.createServer((req,res)=>{res.writeHead(404);res.end('fallback');});
  attachBrowserClientPortal(server,{origin:ORIGIN,authStore,readStore});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  try{
    const noSession=await request(port,{path:'/portal?lang=en'});
    assert.equal(noSession.status,401);
    assert.match(noSession.body.toString(),/Secure access required/);

    const body='token='+ACCESS_TOKEN;
    const cross=await request(port,{
      method:'POST',path:'/portal/access?lang=en',
      headers:{
        Origin:'https://evil.example.test',
        'Content-Type':'application/x-www-form-urlencoded',
        'Content-Length':Buffer.byteLength(body),
      },body,
    });
    assert.equal(cross.status,403);

    const injected=await request(port,{path:'/portal?lang=en&customerId=anything'});
    assert.equal(injected.status,422);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});

test('client portal denies oversized cookies before any invoice or PDF store read',async()=>{
  let reads=0;
  let revoked=0;
  const authStore={
    async redeemAccessLink(){throw new Error('must not redeem');},
    async revokeSession(){revoked++;return true;},
  };
  const readStore={
    async listInvoices(){reads++;return [];},
    async getInvoice(){reads++;throw new Error('unexpected invoice read');},
    async getQualifiedPdf(){reads++;throw new Error('unexpected PDF read');},
  };
  const server=http.createServer((req,res)=>{res.writeHead(404);res.end('fallback');});
  attachBrowserClientPortal(server,{origin:ORIGIN,authStore,readStore});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  const session='__Host-facturations_client_session='+SESSION_TOKEN;
  const oversized=session+'; extra='+'x'.repeat(4096);
  try{
    for(const path of ['/portal?lang=en','/portal/invoices/'+INVOICE_ID+'?lang=en',
      '/portal/documents/'+DOCUMENT_ID+'.pdf']){
      const denied=await request(port,{path,headers:{Cookie:oversized}});
      assert.equal(denied.status,401,path);
    }
    assert.equal(reads,0,'no tenant data is read for rejected cookies');
    const logout=await request(port,{
      method:'POST',path:'/portal/logout?lang=en',
      headers:{Cookie:oversized,Origin:ORIGIN,'Sec-Fetch-Site':'same-origin'},
    });
    assert.equal(logout.status,303);
    assert.equal(revoked,0,'untrusted session must not be passed to revocation');
    const accepted=await request(port,{path:'/portal?lang=en',headers:{Cookie:session}});
    assert.equal(accepted.status,200);
    assert.equal(reads,1);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});

test('ES portal renders Spanish copy, three-way selector keeps the one-time token and escapes it',()=>{
  const { renderAccess, renderSignedOut } = require('../src/browser-client-portal');
  const token='T'.repeat(43);
  const html=renderAccess('es',token);
  assert.match(html,/<html lang="es"/);
  assert.match(html,/Abrir su portal/);
  assert.match(html,/Continuar a mis facturas/);
  assert.match(html,new RegExp('/portal/access\\?lang=fr&amp;token='+token));
  assert.match(html,new RegExp('/portal/access\\?lang=en&amp;token='+token));
  assert.match(html,/aria-current="true">Español/);
  assert.match(renderSignedOut('es'),/Se requiere acceso seguro/);
  assert.throws(()=>renderAccess('de',token));
});

test('invoice language links reopen only the same authorized invoice, with a localized way back', async () => {
  const languages = ['fr', 'en', 'es'];
  const invoicePath = '/portal/invoices/' + INVOICE_ID;
  const cookie = '__Host-facturations_client_session=' + SESSION_TOKEN;
  const item = {
    issuedInvoiceId: INVOICE_ID, qualifiedDocumentId: DOCUMENT_ID,
    officialInvoiceNumber: 'FAC-<em>42</em>', totalCents: 12345,
    payment: { financialState: 'NO_EVIDENCE', proofScope: 'NONE', externallyVerified: false },
  };
  let allowed = true;
  let reads = 0;
  const server = http.createServer((req,res) => { res.writeHead(404); res.end(); });
  attachBrowserClientPortal(server, {
    origin: ORIGIN,
    authStore: { async redeemAccessLink() { assert.fail(); }, async revokeSession() { assert.fail(); } },
    readStore: {
      async listInvoices() { return [item]; },
      async getQualifiedPdf() { assert.fail(); },
      async getInvoice(input) {
        assert.deepEqual(input, { sessionToken: SESSION_TOKEN, issuedInvoiceId: INVOICE_ID });
        reads++;
        if (!allowed) throw Object.assign(new Error('Unavailable'), { statusCode: 404 });
        return item;
      },
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const get = (path, headers = { Cookie: cookie }) => request(server.address().port, { path, headers });
  try {
    for (const from of languages) {
      const response = await get(invoicePath + '?lang=' + from);
      assert.equal(response.status, 200);
      const html = response.body.toString();
      const nav = html.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/)[1];
      assert.ok(nav.includes('lang="' + from + '" aria-current="true"'));
      const links = [...nav.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
      assert.deepEqual(links, languages.filter(to => to !== from).map(to => invoicePath + '?lang=' + to));
      assert.ok(html.includes('href="/portal?lang=' + from + '"'));
      assert.ok(html.includes('href="/portal/documents/' + DOCUMENT_ID + '.pdf"'));
      assert.ok(!html.includes(SESSION_TOKEN) && !html.includes('token='));
      for (const link of links) {
        const target = await get(link);
        assert.equal(target.status, 200);
        assert.ok(target.body.toString().includes('<html lang="' + link.slice(-2) + '"'));
        assert.match(target.body.toString(), /FAC-&lt;em&gt;42&lt;\/em&gt;/);
      }
    }
    assert.equal(reads, 9);
    const path = invoicePath + '?lang=es';
    assert.equal((await get(path, {})).status, 401);
    assert.equal((await get(path + '&lang=en')).status, 422);
    assert.equal((await get(path + '&token=' + ACCESS_TOKEN)).status, 422);
    assert.equal(reads, 9);
    allowed = false;
    const revoked = await get(path);
    assert.equal(revoked.status, 404);
    assert.doesNotMatch(revoked.body.toString(), /FAC-|\/portal\/documents/);
    assert.equal(reads, 10);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});


test('portal financial states use semantic classes and invoice-specific accessible links',()=>{
  const {renderList,renderDetail}=require('../src/browser-client-portal');
  const base={
    issuedInvoiceId:INVOICE_ID,qualifiedDocumentId:DOCUMENT_ID,
    officialInvoiceNumber:'FAC-2026-0042',invoiceDate:'2026-12-01',dueDate:'2026-12-31',
    totalCents:12500,qualifiedDocumentSha256:'a'.repeat(64),
    payment:{paidCents:0,refundedCents:0,netPaidCents:0,balanceCents:12500,proofScope:'NONE',externallyVerified:false},
  };
  const expectations=[
    ['NO_EVIDENCE','status-neutral'],
    ['UNPAID','status-warning'],
    ['PARTIALLY_PAID','status-warning'],
    ['PAID','status-paid'],
    ['OVERPAID','status-info'],
    ['FULLY_REFUNDED','status-neutral'],
    ['REFUND_EXCEEDS_PAYMENTS','status-danger'],
  ];
  for(const [financialState,className] of expectations){
    const item={...base,payment:{...base.payment,financialState}};
    const list=renderList([item],'fr');
    assert.match(list,new RegExp('class="status '+className+'"'));
    assert.match(list,/<article class="card" aria-labelledby="invoice-/);
    assert.match(list,/<h3[^>]*class="number">Facture FAC-2026-0042<\/h3>/);
    assert.match(list,/Voir les détails: Facture FAC-2026-0042/);
    assert.match(list,/<dl class="grid">/);
    const detail=renderDetail(item,'en');
    assert.match(detail,new RegExp('class="status '+className+'"'));
    assert.match(detail,/<details class="hash">/);
  }
});

test('portal storage outages and missing invoices return localized structured errors',async()=>{
  const authStore={async redeemAccessLink(){assert.fail();},async revokeSession(){return false;}};
  const readStore={
    async listInvoices(){throw Object.assign(new Error('synthetic outage secret'),{statusCode:503});},
    async getInvoice(){throw Object.assign(new Error('missing private invoice'),{statusCode:404});},
    async getQualifiedPdf(){throw Object.assign(new Error('synthetic outage secret'),{statusCode:503});},
  };
  const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});
  attachBrowserClientPortal(server,{origin:ORIGIN,authStore,readStore});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  const cookie='__Host-facturations_client_session='+SESSION_TOKEN;
  try{
    const unavailable=await request(port,{path:'/portal?lang=es',headers:{Cookie:cookie}});
    assert.equal(unavailable.status,503);
    assert.match(unavailable.body.toString(),/<html lang="es">/);
    assert.match(unavailable.body.toString(),/Portal temporalmente no disponible/);
    assert.match(unavailable.body.toString(),/role="alert"/);
    assert.doesNotMatch(unavailable.body.toString(),/synthetic outage secret/);
    const missing=await request(port,{path:'/portal/invoices/'+INVOICE_ID+'?lang=fr',headers:{Cookie:cookie}});
    assert.equal(missing.status,404);
    assert.match(missing.body.toString(),/Introuvable/);
    assert.match(missing.body.toString(),/n’est plus publiée/);
    assert.doesNotMatch(missing.body.toString(),/missing private invoice/);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});


test('client portal browser uses cursor pagination, preserves language context and rejects malformed cursors',async()=>{
  const cursor='eyJwYWdlIjoyfQ';
  const next='eyJwYWdlIjozfQ';
  const seen=[];
  const invoice={
    issuedInvoiceId:INVOICE_ID,qualifiedDocumentId:DOCUMENT_ID,
    officialInvoiceNumber:'FAC-PAGE-1',invoiceDate:'2026-12-01',dueDate:'2026-12-31',
    currency:'CAD',totalCents:12500,qualifiedDocumentSha256:'a'.repeat(64),
    publishedAt:'2026-12-14T12:00:00.000Z',
    payment:{paidCents:0,refundedCents:0,netPaidCents:0,balanceCents:12500,financialState:'NO_EVIDENCE',proofScope:'NONE',externallyVerified:false},
  };
  const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});
  attachBrowserClientPortal(server,{
    origin:ORIGIN,
    authStore:{async redeemAccessLink(){assert.fail();},async revokeSession(){return false;}},
    readStore:{
      async listInvoicePage(input){seen.push(input);return {invoices:[invoice],nextCursor:next};},
      async getInvoice(){assert.fail();},
      async getQualifiedPdf(){assert.fail();},
    },
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  const cookie='__Host-facturations_client_session='+SESSION_TOKEN;
  try{
    const page=await request(port,{path:'/portal?lang=en&cursor='+cursor,headers:{Cookie:cookie}});
    assert.equal(page.status,200);
    assert.deepEqual(seen,[{sessionToken:SESSION_TOKEN,cursor}]);
    const html=page.body.toString();
    assert.match(html,/View more invoices/);
    assert.match(html,new RegExp('/portal\\?lang=en&amp;cursor='+next));
    assert.match(html,new RegExp('/portal\\?lang=fr&amp;cursor='+cursor));
    assert.match(html,new RegExp('/portal\\?lang=es&amp;cursor='+cursor));
    const malformed=await request(port,{path:'/portal?lang=en&cursor=***',headers:{Cookie:cookie}});
    assert.equal(malformed.status,422);
    assert.equal(seen.length,1);
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
});
