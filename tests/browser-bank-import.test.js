'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const {attachBrowserBankImport,csrfFor,renderPage,createNotice,readNotice,indexExpensesForMatching,candidateExpenses}=require('../src/browser-bank-import');
const {createStaffSessionCookie}=require('../src/staff-session-cookie');
const OWNER='11111111-1111-4111-8111-111111111111',TOKEN='A'.repeat(43),KEY='a'.repeat(64);
const IMPORT='44444444-4444-4444-8444-444444444444';
const RECONCILIATION='55555555-5555-4555-8555-555555555555';
const BANK='22222222-2222-4222-8222-222222222222';
const EXPENSE='33333333-3333-4333-8333-333333333333';
function request(url,method='GET',headers={},body=''){return new Promise((resolve,reject)=>{const req=http.request(url,{method,headers},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,body:text,headers:res.headers}));});req.on('error',reject);req.end(body);});}
function store(overrides={}){
 return {
  async listForReconciliation(){return {transactions:[],expenses:[]};},
  async getImportSummary(){return {id:IMPORT,accepted:2,rejected:1,persisted:1};},
  async getReconciliationSummary(){return {id:RECONCILIATION,bankTransactionId:BANK,expenseDraftId:EXPENSE,matchedAmountCents:11498,reconciledAt:'2026-12-14T12:00:00.000Z'};},
  async importCsv(){return {id:IMPORT,duplicate:false,accepted:1,rejected:0,persisted:1};},
  async reconcile(){return {id:RECONCILIATION,reconciledAt:'2026-12-14T12:00:00.000Z',ledgerPosted:false};},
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
function postHeaders(token,body){return {Cookie:token,Host:'facturations.example.test',Origin:'https://facturations.example.test','Sec-Fetch-Site':'same-origin','Content-Type':'application/x-www-form-urlencoded','Content-Length':String(Buffer.byteLength(body))};}
function csrfBody(intent,extra={}){
 const key=crypto.createHmac('sha256',Buffer.from(KEY,'hex')).update('facturations-bank-import-csrf-key-v1').digest();
 return new URLSearchParams({csrf:csrfFor(key,TOKEN),intent,...extra}).toString();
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

test('bank import POST requires same-origin and redirects with a signed server-result notice',async t=>{
 let imported=0,summaryInput=null;
 const url=await serverFor(t,store({
  async importCsv(){imported++;return {id:IMPORT,duplicate:false,accepted:1,rejected:0,persisted:1};},
  async getImportSummary(input){summaryInput=input;return {id:IMPORT,accepted:1,rejected:0,persisted:1};},
 }));
 const token=createStaffSessionCookie(TOKEN);
 const body=csrfBody('IMPORT_CSV',{csv:'date,description,amount\n2026-12-01,Shop,-10.00\n'});
 const bad=await request(url+'/internal/banking?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://evil.example','Content-Type':'application/x-www-form-urlencoded'},body);
 assert.equal(bad.status,403);assert.equal(imported,0);
 const good=await request(url+'/internal/banking?lang=fr','POST',postHeaders(token,body),body);
 assert.equal(good.status,303);assert.equal(imported,1);
 assert.match(good.headers.location,new RegExp('^/internal/banking\\?lang=fr&import='+IMPORT+'&notice=[A-Za-z0-9_.%-]+$'));
 assert.doesNotMatch(good.headers.location,/duplicate=|reconciled=/);
 const readback=await request(url+good.headers.location,'GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(readback.status,200);
 assert.deepEqual(summaryInput,{sessionToken:TOKEN,ownerId:OWNER,importId:IMPORT});
 assert.match(readback.body,/Import enregistré/);
});

test('duplicate banner is server-issued and forged query flags cannot create it',async t=>{
 const url=await serverFor(t,store({async importCsv(){return {id:IMPORT,duplicate:true,accepted:1,rejected:0};}}));
 const token=createStaffSessionCookie(TOKEN);
 const body=csrfBody('IMPORT_CSV',{csv:'date,description,amount\n2026-12-01,Shop,-10.00\n'});
 const post=await request(url+'/internal/banking?lang=fr','POST',postHeaders(token,body),body);
 assert.equal(post.status,303);
 const authorized=await request(url+post.headers.location,'GET',{Cookie:token,Host:'facturations.example.test'});
 assert.match(authorized.body,/déjà été importé/);
 const forged=await request(url+'/internal/banking?lang=fr&import='+IMPORT+'&notice=forged.notice','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(forged.status,200);
 assert.doesNotMatch(forged.body,/déjà été importé/);
 assert.match(forged.body,/Résumé relu depuis les données/);
 const legacy=await request(url+'/internal/banking?lang=fr&duplicate=1','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(legacy.status,405);
});

test('reconciled banner requires a signed result and tenant-scoped reconciliation readback',async t=>{
 let reconciliationRead=null;
 const url=await serverFor(t,store({async getReconciliationSummary(input){reconciliationRead=input;return {id:RECONCILIATION,bankTransactionId:BANK,expenseDraftId:EXPENSE,matchedAmountCents:11498,reconciledAt:'2026-12-14T12:00:00.000Z'};}}));
 const token=createStaffSessionCookie(TOKEN);
 const body=csrfBody('RECONCILE',{bankTransactionId:BANK,expenseDraftId:EXPENSE,confirm:'yes'});
 const post=await request(url+'/internal/banking?lang=en','POST',postHeaders(token,body),body);
 assert.equal(post.status,303);
 assert.match(post.headers.location,/^\/internal\/banking\?lang=en&notice=/);
 const readback=await request(url+post.headers.location,'GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(readback.status,200);
 assert.deepEqual(reconciliationRead,{sessionToken:TOKEN,ownerId:OWNER,reconciliationId:RECONCILIATION});
 assert.match(readback.body,/Reconciliation recorded/);
 const forged=await request(url+'/internal/banking?lang=en&notice=forged.notice','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(forged.status,200);
 assert.doesNotMatch(forged.body,/Reconciliation recorded/);
});

test('bank renderer labels positive credits as imported evidence and offers no reconciliation',()=>{
 const html=renderPage({data:{transactions:[{id:BANK,date:'2026-12-01',description:'INTERAC REF SYNTHETIC',amount_cents:'11498'}],expenses:[{id:EXPENSE,date:'2026-12-01',vendor:'Interac Ref Synthetic',total_cents:'11498'}]},lang:'fr',csrf:'A'.repeat(43)});
 assert.match(html,/Crédit entrant/);
 assert.match(html,/Preuve bancaire importée seulement/);
 assert.match(html,/ne marque aucune facture comme payée/);
 assert.doesNotMatch(html,/name="expenseDraftId"/);
 assert.doesNotMatch(html,/name="confirm"/);
});

test('expense reconciliation requires an explicit non-default candidate selection',()=>{
 const html=renderPage({data:{transactions:[{id:BANK,date:'2026-12-01',description:'PAPETERIE EXEMPLE',amount_cents:'-11498'}],expenses:[{id:EXPENSE,date:'2026-12-01',vendor:'Papeterie Exemple',total_cents:'11498'}]},lang:'fr',csrf:'A'.repeat(43)});
 assert.match(html,/<select name="expenseDraftId" required><option value="" selected disabled>Choisir une dépense…<\/option>/);
 assert.match(html,new RegExp('value="'+EXPENSE+'"'));
 assert.doesNotMatch(html,new RegExp('value="'+EXPENSE+'"[^>]*selected'));
 assert.match(html,/<fieldset>/);
 assert.match(html,/<legend>Confirmer le rapprochement<\/legend>/);
});

test('bank matching indexes amount, date and vendor evidence before the final matcher',()=>{
 const expenses=Array.from({length:500},(_,i)=>({id:String(i),date:'2026-12-01',vendor:'Other Vendor',total_cents:'11498'}));
 expenses.push({id:EXPENSE,date:'2026-12-01',vendor:'Papeterie Exemple',total_cents:'11498'});
 const index=indexExpensesForMatching(expenses);
 const candidates=candidateExpenses({id:BANK,date:'2026-12-01',description:'PAPETERIE EXEMPLE',amount_cents:'-11498'},index);
 assert.deepEqual(candidates.map(x=>x.id),[EXPENSE]);
 assert.equal(index.size,4,'500 same-amount/date expenses collapse into evidence-word buckets instead of transaction × expense scans');
});

test('import summary is re-read with the authenticated tenant-scoped access object',async t=>{
 let summaryInput=null;
 const url=await serverFor(t,store({async getImportSummary(input){summaryInput=input;return {id:IMPORT,accepted:9,rejected:2,persisted:7};}}));
 const token=createStaffSessionCookie(TOKEN);
 const response=await request(url+'/internal/banking?lang=en&import='+IMPORT,'GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(response.status,200);
 assert.deepEqual(summaryInput,{sessionToken:TOKEN,ownerId:OWNER,importId:IMPORT});
 assert.match(response.body,/Import summary/);
 assert.match(response.body,/Accepted rows<\/dt><dd>9/);
 assert.match(response.body,/Rejected rows<\/dt><dd>2/);
 assert.match(response.body,/Stored rows<\/dt><dd>7/);
 assert.match(response.body,/Summary re-read from this business/);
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


test('bank result notices are session-bound, tamper-evident and short-lived',()=>{
 const root=Buffer.from(KEY,'hex');
 const noticeKey=crypto.createHmac('sha256',root).update('facturations-bank-result-notice-key-v1').digest();
 const now=1_000_000;
 const notice=createNotice(noticeKey,TOKEN,'RECONCILED',RECONCILIATION,now);
 assert.deepEqual(readNotice(noticeKey,TOKEN,notice,now+1),{kind:'RECONCILED',id:RECONCILIATION});
 assert.equal(readNotice(noticeKey,'B'.repeat(43),notice,now+1),null);
 const tampered=notice.slice(0,-1)+(notice.endsWith('A')?'B':'A');
 assert.equal(readNotice(noticeKey,TOKEN,tampered,now+1),null);
 assert.equal(readNotice(noticeKey,TOKEN,notice,now+5*60*1000+1),null);
});
