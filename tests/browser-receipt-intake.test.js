'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {attachBrowserReceiptIntake}=require('../src/browser-receipt-intake');
const {createStaffSessionCookie}=require('../src/staff-session-cookie');
const {createReceiptVault}=require('../src/receipt-vault');

const OWNER='11111111-1111-4111-8111-111111111111';
const RECEIPT='22222222-2222-4222-8222-222222222222';
const KEY='a'.repeat(64);
const BUSINESS='facturations-test';
const PDF=Buffer.from('%PDF-1.4 synthetic receipt example.test');

async function setup(role='OWNER'){
  const directory=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'receipt-route-'));
  const records=new Map();
  const store={
    async findByFingerprint(fp){return [...records.values()].find(x=>x.fingerprint===fp)||null;},
    async recordReceipt(input){
      const existing=await this.findByFingerprint(input.fingerprint);
      if(existing)return {receipt:existing,created:false};
      const receipt={id:RECEIPT,fingerprint:input.fingerprint,mime_type:input.mimeType,size_bytes:input.sizeBytes,
        object_key:input.objectKey,encryption_key_id:input.encryptionKeyId};
      records.set(RECEIPT,receipt);return {receipt,created:true};
    },
    async getReceipt(id){return records.get(id)||null;},
  };
  const vault=createReceiptVault({directory,keys:{k1:Buffer.from(KEY,'hex')},activeKeyId:'k1'});
  const server=http.createServer((req,res)=>{res.writeHead(404);res.end('not found');});
  attachBrowserReceiptIntake(server,{origin:'https://facturations.example.test',businessId:BUSINESS,
    encryptionKeyHex:KEY,staffAuthStore:{async getSession(){return {id:OWNER,role,businessId:BUSINESS};}},
    receiptStore:store,vault});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const cookie=createStaffSessionCookie('A'.repeat(43));
  return {server,url,cookie,records,vault,directory};
}
function headers(cookie,extra={}){return {Host:'facturations.example.test',Origin:'https://facturations.example.test',
  'Sec-Fetch-Site':'same-origin',Cookie:cookie,...extra};}
function request(url,{method='GET',headers={},body}={}){
  const target=new URL(url);
  return new Promise((resolve,reject)=>{
    const req=http.request({hostname:target.hostname,port:target.port,path:target.pathname,method,headers},res=>{
      const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>{
        const bytes=Buffer.concat(chunks);
        resolve({status:res.statusCode,headers:res.headers,body:bytes,json:()=>JSON.parse(bytes.toString('utf8'))});
      });
    });
    req.on('error',reject);req.end(body);
  });
}
test('OWNER can obtain CSRF and upload a private encrypted receipt',async t=>{
  const ctx=await setup();t.after(()=>ctx.server.close());
  const meta=await request(ctx.url+'/internal/receipts',{headers:headers(ctx.cookie)});
  assert.equal(meta.status,200);
  const {csrf,maxBytes,mimeTypes}=meta.json();
  assert.equal(maxBytes,15*1024*1024);assert.deepEqual(mimeTypes,['application/pdf','image/jpeg','image/png']);
  const uploaded=await request(ctx.url+'/internal/receipts',{method:'POST',headers:headers(ctx.cookie,{
    'Content-Type':'application/pdf','X-Receipt-Filename':'receipt.pdf','X-CSRF-Token':csrf,
    'Content-Length':String(PDF.length),
  }),body:PDF});
  assert.equal(uploaded.status,201);
  const result=uploaded.json();
  assert.equal(result.id,RECEIPT);assert.equal(result.status,'REVIEW_REQUIRED');
  assert.equal(result.accountingPosted,false);assert.equal(result.customerMessageSent,false);assert.equal(result.paymentTriggered,false);
  const object= require('node:fs').readFileSync(require('node:path').join(ctx.directory,require('node:fs').readdirSync(ctx.directory)[0]));
  assert.ok(!object.includes(Buffer.from('synthetic receipt')));
  const download=await request(ctx.url+'/internal/receipts/'+RECEIPT+'/content',{headers:headers(ctx.cookie)});
  assert.equal(download.status,200);assert.equal(download.headers['content-type'],'application/pdf');
  assert.deepEqual(download.body,PDF);
});
test('OWNER upload refuses invalid CSRF and non-PDF bytes',async t=>{
  const ctx=await setup();t.after(()=>ctx.server.close());
  const badCsrf=await request(ctx.url+'/internal/receipts',{method:'POST',headers:headers(ctx.cookie,{
    'Content-Type':'application/pdf','X-Receipt-Filename':'receipt.pdf','X-CSRF-Token':'x'.repeat(43),
    'Content-Length':String(PDF.length),
  }),body:PDF});
  assert.equal(badCsrf.status,403);
  const meta=(await request(ctx.url+'/internal/receipts',{headers:headers(ctx.cookie)})).json();
  const badFile=await request(ctx.url+'/internal/receipts',{method:'POST',headers:headers(ctx.cookie,{
    'Content-Type':'application/pdf','X-Receipt-Filename':'receipt.pdf','X-CSRF-Token':meta.csrf,
    'Content-Length':String(Buffer.byteLength('not a PDF')),
  }),body:Buffer.from('not a PDF')});
  assert.equal(badFile.status,422);
  assert.equal(ctx.records.size,0);
});
test('non-OWNER and foreign business sessions cannot access receipt intake',async t=>{
  const ctx=await setup('STAFF');t.after(()=>ctx.server.close());
  const response=await request(ctx.url+'/internal/receipts',{headers:headers(ctx.cookie)});
  assert.equal(response.status,403);
});

test('re-uploading the same receipt returns the same tenant-scoped record',async t=>{
  const ctx=await setup();t.after(()=>ctx.server.close());
  const meta=(await request(ctx.url+'/internal/receipts',{headers:headers(ctx.cookie)})).json();
  const options={method:'POST',headers:headers(ctx.cookie,{
    'Content-Type':'application/pdf','X-Receipt-Filename':'receipt.pdf','X-CSRF-Token':meta.csrf,
    'Content-Length':String(PDF.length),
  }),body:PDF};
  const first=await request(ctx.url+'/internal/receipts',options);
  const second=await request(ctx.url+'/internal/receipts',options);
  assert.equal(first.status,201);assert.equal(second.status,200);
  assert.equal(second.json().id,first.json().id);assert.equal(second.json().duplicate,true);
  assert.equal(ctx.records.size,1);
});

test('an inconsistent restored receipt is neither downloadable nor confirmed as a duplicate',async t=>{
  const ctx=await setup();
  t.after(()=>{ctx.server.close();require('node:fs').rmSync(ctx.directory,{recursive:true,force:true});});
  const url=ctx.url+'/internal/receipts';
  const auth={headers:headers(ctx.cookie)};
  const {csrf}=(await request(url,auth)).json();
  const upload=()=>request(url,{method:'POST',headers:headers(ctx.cookie,{
    'Content-Type':'application/pdf','X-Receipt-Filename':'receipt.pdf','X-CSRF-Token':csrf,
    'Content-Length':String(PDF.length),
  }),body:PDF});
  assert.equal((await upload()).status,201);
  const row=ctx.records.get(RECEIPT);
  const download=()=>request(url+'/'+RECEIPT+'/content',auth);
  for(const change of [{object_key:'0'.repeat(64)},{encryption_key_id:'other'},{mime_type:'image/png'},{size_bytes:PDF.length+1}]){
    ctx.records.set(RECEIPT,{...row,...change});
    for(const response of [await download(),await upload()]){
      assert.equal(response.status,503);
      assert.equal(response.body.includes(PDF),false);
      assert.equal(response.body.includes(Buffer.from(row.fingerprint)),false);
      assert.equal(response.body.includes(Buffer.from(row.object_key)),false);
      assert.equal(response.headers['content-disposition'],undefined);
    }
  }
  ctx.records.set(RECEIPT,row);
  assert.deepEqual((await download()).body,PDF);
  assert.equal((await upload()).status,200);
  assert.equal(ctx.records.size,1);
});

test('valid ciphertext under the wrong content fingerprint is refused even at identical size',async t=>{
  const ctx=await setup();
  t.after(()=>{ctx.server.close();require('node:fs').rmSync(ctx.directory,{recursive:true,force:true});});
  const {preflightReceiptEvidence}=require('../src/receipt-evidence-preflight');
  const {fingerprint}=preflightReceiptEvidence({businessId:BUSINESS,bytes:PDF,filename:'receipt.pdf',mimeType:'application/pdf'});
  const different=Buffer.from(PDF);
  different[different.length-1]^=1;
  const stored=ctx.vault.put({businessId:BUSINESS,fingerprint,bytes:different});
  const url=ctx.url+'/internal/receipts';
  const auth={headers:headers(ctx.cookie)};
  const {csrf}=(await request(url,auth)).json();
  const upload=()=>request(url,{method:'POST',headers:headers(ctx.cookie,{
    'Content-Type':'application/pdf','X-Receipt-Filename':'receipt.pdf','X-CSRF-Token':csrf,
    'Content-Length':String(PDF.length),
  }),body:PDF});
  assert.equal((await upload()).status,503);
  assert.equal(ctx.records.size,0);
  ctx.records.set(RECEIPT,{id:RECEIPT,fingerprint,mime_type:'application/pdf',size_bytes:PDF.length,
    object_key:stored.objectKey,encryption_key_id:stored.keyId});
  const download=await request(url+'/'+RECEIPT+'/content',auth);
  assert.equal(download.status,503);
  assert.equal(download.body.includes(different),false);
  assert.equal((await upload()).status,503);
  assert.deepEqual(ctx.vault.get({businessId:BUSINESS,fingerprint}),different);
});
