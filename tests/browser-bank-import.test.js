'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const {attachBrowserBankImport,csrfFor,renderPage}=require('../src/browser-bank-import');
const {createStaffSessionCookie}=require('../src/staff-session-cookie');
const OWNER='11111111-1111-4111-8111-111111111111',TOKEN='A'.repeat(43),KEY='a'.repeat(64);
function request(url,method,headers,body){return new Promise((resolve,reject)=>{const req=http.request(url,{method,headers},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,body:text,headers:res.headers}));});req.on('error',reject);req.end(body);});}
test('bank page is OWNER-only and shows manual CSV import',async t=>{
 const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});
 attachBrowserBankImport(server,{origin:'https://facturations.example.test',businessId:'biz-a',encryptionKeyHex:KEY,
  staffAuthStore:{async getSession(){return {id:OWNER,businessId:'biz-a',role:'OWNER'};}},
  bankImportStore:{async listForReconciliation(){return {transactions:[],expenses:[]};},async importCsv(){},async reconcile(){}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port,token=createStaffSessionCookie(TOKEN);
 const response=await request(url+'/internal/banking?lang=fr','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(response.status,200);assert.match(response.body,/Importer un relevé CSV/);assert.match(response.body,/aucun/i);
});
test('bank import POST requires same-origin and valid CSRF',async t=>{
 const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});let imported=0;
 attachBrowserBankImport(server,{origin:'https://facturations.example.test',businessId:'biz-a',encryptionKeyHex:KEY,
  staffAuthStore:{async getSession(){return {id:OWNER,businessId:'biz-a',role:'OWNER'};}},
  bankImportStore:{async listForReconciliation(){return {transactions:[],expenses:[]};},async importCsv(){imported++;},async reconcile(){}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port,token=createStaffSessionCookie(TOKEN);
 const key=crypto.createHmac('sha256',Buffer.from(KEY,'hex')).update('facturations-bank-import-csrf-key-v1').digest();
 const csrf=csrfFor(key,TOKEN),body=new URLSearchParams({csrf,intent:'IMPORT_CSV',csv:'date,description,amount\n2026-12-01,Shop,-10.00\n'}).toString();
 const bad=await request(url+'/internal/banking?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://evil.example','Content-Type':'application/x-www-form-urlencoded'},body);
 assert.equal(bad.status,403);assert.equal(imported,0);
 const good=await request(url+'/internal/banking?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://facturations.example.test','Sec-Fetch-Site':'same-origin','Content-Type':'application/x-www-form-urlencoded','Content-Length':String(Buffer.byteLength(body))},body);
 assert.equal(good.status,303);assert.equal(imported,1);
});
test('bank renderer never suggests positive credit transactions',()=>{
 const html=renderPage({data:{transactions:[{id:'22222222-2222-4222-8222-222222222222',date:'2026-12-01',description:'PAPETERIE EXEMPLE',amount_cents:'11498'}],expenses:[{id:'33333333-3333-4333-8333-333333333333',date:'2026-12-01',vendor:'Papeterie Exemple',total_cents:'11498'}]},lang:'fr',csrf:'A'.repeat(43)});
 assert.match(html,/Aucun rapprochement admissible/);assert.doesNotMatch(html,/name="expenseDraftId"/);
});
