'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto');
const {attachBrowserLedger,csrfFor}=require('../src/browser-ledger');
const {createStaffSessionCookie}=require('../src/staff-session-cookie');
const OWNER='11111111-1111-4111-8111-111111111111',TOKEN='A'.repeat(43),KEY='a'.repeat(64);
const REPORT={accounts:[{id:'22222222-2222-4222-8222-222222222222',account_code:'6000',account_name:'Fournitures',account_type:'EXPENSE',normal_balance:'DEBIT'},{id:'33333333-3333-4333-8333-333333333333',account_code:'2100',account_name:'Comptes fournisseurs',account_type:'LIABILITY',normal_balance:'CREDIT'}],entries:[],trialBalance:[{account_code:'6000',account_name:'Fournitures',debit_cents:'0',credit_cents:'0',balance_cents:'0'}],trialBalanceTotals:{debits:'0',credits:'0',balanced:true},incomeStatement:{from:'2026-12-01',to:'2026-12-09',revenueCents:'0',expenseCents:'0',netIncomeCents:'0'},balanceSheet:{asOf:'2026-12-09',assetsCents:'0',liabilitiesCents:'0',equityCents:'0',retainedEarningsCents:'0',balanced:true}};
function request(url,method,headers,body){return new Promise((resolve,reject)=>{const req=http.request(url,{method,headers},res=>{let text='';res.on('data',x=>text+=x);res.on('end',()=>resolve({status:res.statusCode,body:text,headers:res.headers}));});req.on('error',reject);req.end(body);});}
test('ledger page is OWNER-only and renders chart and reports',async t=>{
 const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});
 attachBrowserLedger(server,{origin:'https://facturations.example.test',businessId:'biz-a',encryptionKeyHex:KEY,staffAuthStore:{async getSession(){return {id:OWNER,businessId:'biz-a',role:'OWNER'};}},ledgerStore:{async getReport(){return REPORT;},async listPendingExpenses(){return [];},async createAccount(){},async postExpense(){}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port,token=createStaffSessionCookie(TOKEN);
 const res=await request(url+'/internal/ledger?lang=fr','GET',{Cookie:token,Host:'facturations.example.test'});
 assert.equal(res.status,200);assert.match(res.body,/Grand livre et rapports/);assert.match(res.body,/Balance de vérification/);assert.match(res.body,/Bilan/);
});
test('ledger account creation POST requires same-origin and valid CSRF',async t=>{
 const server=http.createServer((req,res)=>{res.writeHead(404);res.end();});let created=0;
 attachBrowserLedger(server,{origin:'https://facturations.example.test',businessId:'biz-a',encryptionKeyHex:KEY,staffAuthStore:{async getSession(){return {id:OWNER,businessId:'biz-a',role:'OWNER'};}},ledgerStore:{async getReport(){return REPORT;},async listPendingExpenses(){return [];},async createAccount(){created++;},async postExpense(){}}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port,token=createStaffSessionCookie(TOKEN),key=crypto.createHmac('sha256',Buffer.from(KEY,'hex')).update('facturations-ledger-csrf-key-v1').digest(),csrf=csrfFor(key,TOKEN);
 const body=new URLSearchParams({csrf,intent:'CREATE_ACCOUNT',code:'6000',name:'Fournitures',type:'EXPENSE'}).toString();
 const bad=await request(url+'/internal/ledger?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://evil.example','Content-Type':'application/x-www-form-urlencoded'},body);assert.equal(bad.status,403);assert.equal(created,0);
 const good=await request(url+'/internal/ledger?lang=fr','POST',{Cookie:token,Host:'facturations.example.test',Origin:'https://facturations.example.test','Sec-Fetch-Site':'same-origin','Content-Type':'application/x-www-form-urlencoded','Content-Length':String(Buffer.byteLength(body))},body);assert.equal(good.status,303);assert.equal(created,1);
});
