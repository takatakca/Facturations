'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const {createServer}=require('../src/server');
const {attachBrowserProductCatalog}=require('../src/browser-product-catalog');

const ORIGIN='https://fictional.example.test';
const TOKEN='A'.repeat(43);
const UUID='11111111-1111-4111-8111-111111111111';
const TENANT='catalog-test-company';
const PATH='/internal/products?lang=fr';
function sessionHeaders(){return {Cookie:`__Host-facturations-session=${TOKEN}`};}
function data(csrf,patch={}){
  return new URLSearchParams({csrf,intent:'SAVE_PRODUCT_ONLY',revision:'',
    name:'Service fictif',sku:'SERV-01',price:'125.00',tps:'yes',tvq:'no',active:'1',...patch}).toString();
}
async function fixture(run){
  const state={role:'OWNER',tenant:TENANT,active:true,reads:0,writes:[]};
  const auth={async getSession(t){
    return state.active&&t===TOKEN?{id:UUID,role:state.role,businessId:state.tenant}:null;
  }};
  const catalog={
    async listProducts(){state.reads++;return [];},
    async getProduct(){throw Error('not expected');},
    async saveProduct(input){state.writes.push(input);return {id:UUID,revision:1};},
  };
  const server=createServer({config:{businessId:TENANT,adminKey:'fictional-admin',waveToken:null}});
  attachBrowserProductCatalog(server,{origin:ORIGIN,businessId:TENANT,
    encryptionKeyHex:'b'.repeat(64),staffAuthStore:auth,catalogStore:catalog});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{await run(`http://127.0.0.1:${server.address().port}`,state);}
  finally{await new Promise(resolve=>server.close(resolve));}
}
function post(base,path,body,headers={}){
  return new Promise((resolve,reject)=>{
    const url=new URL(base+path);
    const req=http.request({hostname:url.hostname,port:url.port,
      path:url.pathname+url.search,method:'POST',headers:{
        ...sessionHeaders(),Host:'fictional.example.test',Origin:ORIGIN,
        'Sec-Fetch-Site':'same-origin','Content-Type':'application/x-www-form-urlencoded',
        'Content-Length':Buffer.byteLength(body),...headers,
      }},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,location:res.headers.location}));});
    req.on('error',reject);req.end(body);
  });
}
test('catalog GET checks authenticated OWNER and exact tenant before listing',async()=>{
  await fixture(async(base,state)=>{
    assert.equal((await fetch(base+PATH)).status,401);
    state.role='STAFF';
    assert.equal((await fetch(base+PATH,{headers:sessionHeaders()})).status,403);
    state.role='OWNER';state.tenant='another-tenant';
    assert.equal((await fetch(base+PATH,{headers:sessionHeaders()})).status,401);
    state.tenant=TENANT;
    const res=await fetch(base+PATH,{headers:sessionHeaders()});
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    const html=await res.text();
    assert.match(html,/Produits et services/);
    assert.match(html,/name="csrf"/);
    assert.doesNotMatch(html,new RegExp(TOKEN));
    assert.equal(state.reads,1);
    assert.equal((await fetch(base+PATH,{headers:{...sessionHeaders(),'X-Admin-Key':'fictional-admin'}})).status,401);
  });
});
test('catalog POST requires same origin, signed CSRF, exact fields and never issues invoice',async()=>{
  await fixture(async(base,state)=>{
    const html=await(await fetch(base+PATH,{headers:sessionHeaders()})).text();
    const csrf=/name="csrf" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1];
    assert.ok(csrf);
    assert.equal((await post(base,PATH,data(csrf),{Origin:'https://other.example.test'})).status,403);
    assert.equal((await post(base,PATH,data('Z'.repeat(43)))).status,403);
    assert.equal((await post(base,PATH,data(csrf,{intent:'ISSUE_INVOICE'}))).status,422);
    assert.equal((await post(base,PATH,data(csrf)+'&csrf='+csrf)).status,422);
    assert.equal((await post(base,PATH,data(csrf,{price:'1e8'}))).status,422);
    assert.equal(state.writes.length,0);
    const accepted=await post(base,PATH,data(csrf));
    assert.equal(accepted.status,303);
    assert.equal(accepted.location,`/internal/products?lang=fr&id=${UUID}`);
    assert.equal(state.writes.length,1);
    assert.deepEqual(state.writes[0].input.taxCodes,['TPS']);
    assert.equal(state.writes[0].input.unitPriceCents,12500);
    assert.equal(state.writes[0].input.active,true);
    state.active=false;
    assert.equal((await post(base,PATH,data(csrf))).status,401);
  });
});
