'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const {attachBrowserBankImport,csrfFor,renderPage}=require('../src/browser-bank-import');
const {createStaffSessionCookie}=require('../src/staff-session-cookie');
const OWNER='11111111-1111-4111-8111-111111111111',TOKEN='A'.repeat(43),KEY='a'.repeat(64);
const IMPORT='44444444-4444-4444-8444-444444444444';
function request(url,method='GET',headers={},body=''){return new Promise((resolve,reject)=>{const req=http.request(url,{method,headers},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,body:text,headers:res.headers}));});req.on('error',reject);req.end(body);});}
function store(overrides={}){
 return {
  async listForReconciliation(){return {transactions:[],expenses:[]};},
  async getImportSummary(){return {id:IMPORT,accepted:2,rejected:1,persisted:1};},
  async importCsv(){return {id:IMPORT,duplicate:false,accepted:1,rejected:0,persisted:1};},
  async reconcile(){},
  ...overrides,
 };
}
async function serverFor(t,bankImportStore=store()){
 const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});
 attachBrowserBankImport(server,{origin:'https://facturations.example.test',businessId:'biz-a',encryptionKeyHex:KEY,
  staffAuthStore:{async getSession(){return {id:OWNER,businessId:'biz-a',role:'OWNER'};}},
  bankImportStore});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 return 'http://127.0.0.1:'+server.address().port;
}

test('bank page is OWNER-only and explains CSV/OFX import boundaries',async t=>{
 const url=await serverFor(t),token=createStaffSessionCookie(TOKEN);
 const response=await request(url+'/internal/banking?lang=fr','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(response.status,200);
 assert.match(response.body,/Importer un relevé CSV ou OFX/);
 assert.match(response.body,/CAD seulement/);
 assert.match(response.body,/Maximum 2 Mio/);
 assert.match(response.body,/aria-current="true">FR/);
});

test('bank import POST requires same-origin and redirects to tenant-scoped summary readback',async t=>{
 let imported=0;
 const url=await serverFor(t,store({async importCsv(){imported++;return {id:IMPORT,duplicate:false,accepted:1,rejected:0,persisted:1};}}));
 const token=createStaffSessionCookie(TOKEN);
 const key=crypto.createHmac('sha256',Buffer.from(KEY,'hex')).update('facturations-bank-import-csrf-key-v1').digest();
 const csrf=csrfFor(key,TOKEN),body=new URLSearchParams({csrf,intent:'IMPORT_CSV',csv:'date,description,amount\n2026-12-01,Shop,-10.00\n'}).toString();
 const bad=await request(url+'/internal/banking?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://evil.example','Content-Type':'application/x-www-form-urlencoded'},body);
 assert.equal(bad.status,403);assert.equal(imported,0);
 const good=await request(url+'/internal/banking?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://facturations.example.test','Sec-Fetch-Site':'same-origin','Content-Type':'application/x-www-form-urlencoded','Content-Length':String(Buffer.byteLength(body))},body);
 assert.equal(good.status,303);assert.equal(imported,1);
 assert.equal(good.headers.location,'/internal/banking?lang=fr&import='+IMPORT);
});

test('bank renderer labels positive credits as imported evidence and offers no reconciliation',()=>{
 const html=renderPage({data:{transactions:[{id:'22222222-2222-4222-8222-222222222222',date:'2026-12-01',description:'INTERAC REF SYNTHETIC',amount_cents:'11498'}],expenses:[{id:'33333333-3333-4333-8333-333333333333',date:'2026-12-01',vendor:'Interac Ref Synthetic',total_cents:'11498'}]},lang:'fr',csrf:'A'.repeat(43)});
 assert.match(html,/Crédit entrant/);
 assert.match(html,/Preuve bancaire importée seulement/);
 assert.match(html,/ne marque aucune facture comme payée/);
 assert.doesNotMatch(html,/name="expenseDraftId"/);
 assert.doesNotMatch(html,/name="confirm"/);
});

test('expense reconciliation requires an explicit non-default candidate selection',()=>{
 const html=renderPage({data:{transactions:[{id:'22222222-2222-4222-8222-222222222222',date:'2026-12-01',description:'PAPETERIE EXEMPLE',amount_cents:'-11498'}],expenses:[{id:'33333333-3333-4333-8333-333333333333',date:'2026-12-01',vendor:'Papeterie Exemple',total_cents:'11498'}]},lang:'fr',csrf:'A'.repeat(43)});
 assert.match(html,/<select name="expenseDraftId" required><option value="" selected disabled>Choisir une dépense…<\/option>/);
 assert.match(html,/value="33333333-3333-4333-8333-333333333333"/);
 assert.doesNotMatch(html,/value="33333333-3333-4333-8333-333333333333"[^>]*selected/);
 assert.match(html,/<fieldset>/);
 assert.match(html,/<legend>Confirmer le rapprochement<\/legend>/);
});

test('import summary is re-read with the authenticated tenant-scoped access object',async t=>{
 let summaryInput=null;
 const url=await serverFor(t,store({async getImportSummary(input){summaryInput=input;return {id:IMPORT,accepted:9,rejected:2,persisted:7};}}));
 const token=createStaffSessionCookie(TOKEN);
 const response=await request(url+'/internal/banking?lang=en&import='+IMPORT+'&duplicate=1','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(response.status,200);
 assert.deepEqual(summaryInput,{sessionToken:TOKEN,ownerId:OWNER,importId:IMPORT});
 assert.match(response.body,/Import summary/);
 assert.match(response.body,/Accepted rows<\/dt><dd>9/);
 assert.match(response.body,/Rejected rows<\/dt><dd>2/);
 assert.match(response.body,/Stored rows<\/dt><dd>7/);
 assert.match(response.body,/already been imported/);
});

test('banking deny pages are localized and structured for assistive technology',async t=>{
 const url=await serverFor(t);
 const response=await request(url+'/internal/banking?lang=es','GET',{Host:'facturations.example.test'});
 assert.equal(response.status,401);
 assert.match(response.body,/<html lang="es">/);
 assert.match(response.body,/<main>/);
 assert.match(response.body,/role="alert"/);
 assert.match(response.body,/Servicio bancario no disponible/);
});
