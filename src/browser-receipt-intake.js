'use strict';

const crypto=require('node:crypto');
const {readStaffSessionCookie}=require('./staff-session-cookie');
const {preflightReceiptEvidence,MAX_RECEIPT_BYTES,ReceiptEvidenceError}=require('./receipt-evidence-preflight');
const {ReceiptFileStoreError}=require('./receipt-file-store');
const {ReceiptVaultError}=require('./receipt-vault');

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const MIME_TYPES=Object.freeze(['application/pdf','image/jpeg','image/png']);
const HEADERS=Object.freeze({
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'same-origin',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
});

function sendJson(res,status,body,extra={}){
  if(res.headersSent||res.destroyed)return;
  res.writeHead(status,{...HEADERS,...extra,'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(body));
}
function deny(res,status){return sendJson(res,status,{error:'RECEIPT_REQUEST_UNAVAILABLE'});}
function csrfFor(key,token){
  return crypto.createHmac('sha256',key).update('facturations-receipts-v1:').update(token).digest('base64url');
}
function sameOrigin(req,origin){
  return req.headers.origin===origin&&req.headers.host===new URL(origin).host&&
    (req.headers['sec-fetch-site']===undefined||req.headers['sec-fetch-site']==='same-origin');
}
function readRawBody(req){
  return new Promise((resolve,reject)=>{
    let done=false,size=0;const chunks=[];
    const fail=status=>{if(done)return;done=true;req.resume();reject(status);};
    const declared=req.headers['content-length'];
    if(declared!==undefined&&(!/^[0-9]+$/.test(declared)||Number(declared)>MAX_RECEIPT_BYTES))return fail(413);
    req.on('data',chunk=>{if(done)return;size+=chunk.length;if(size>MAX_RECEIPT_BYTES)return fail(413);chunks.push(chunk);});
    req.on('aborted',()=>fail(400));req.on('error',()=>fail(400));
    req.on('close',()=>{if(!req.complete)fail(400);});
    req.on('end',()=>{if(done)return;done=true;resolve(Buffer.concat(chunks));});
  });
}
function attachBrowserReceiptIntake(server,{origin,businessId,encryptionKeyHex,staffAuthStore,receiptStore,vault}={}){
  let validOrigin=false;try{validOrigin=new URL(origin).origin===origin&&origin.startsWith('https://');}catch{}
  if(!server||typeof server.listeners!=='function'||server.listeners('request').length!==1||
     !validOrigin||typeof businessId!=='string'||!businessId.trim()||
     !/^[a-f0-9]{64}$/i.test(encryptionKeyHex||'')||
     typeof staffAuthStore?.getSession!=='function'||
     !['findByFingerprint','recordReceipt','getReceipt'].every(k=>typeof receiptStore?.[k]==='function')||
     typeof vault?.put!=='function'||typeof vault?.get!=='function'){
    throw new TypeError('Private receipt intake requires OWNER auth, dedicated storage and encryption');
  }
  const csrfKey=crypto.createHmac('sha256',Buffer.from(encryptionKeyHex,'hex'))
    .update('facturations-receipts-csrf-key-v1').digest();
  const tenant=businessId.trim();
  const previous=server.listeners('request')[0];
  server.removeListener('request',previous);
  server.on('request',async(req,res)=>{
    let url;try{url=new URL(req.url,'http://localhost');}catch{return previous(req,res);}
    if(url.pathname!=='/internal/receipts'&&!/^\/internal\/receipts\/[a-f0-9-]+\/content$/i.test(url.pathname))return previous(req,res);
    if(url.search||url.hash)return deny(res,422);
    if(req.headers.authorization!==undefined||req.headers['x-admin-key']!==undefined)return deny(res,401);
    const token=readStaffSessionCookie(req.headers.cookie);
    if(!token)return deny(res,401);
    try{
      const staff=await staffAuthStore.getSession(token);
      if(!staff||staff.businessId!==tenant)return deny(res,401);
      if(staff.role!=='OWNER')return deny(res,403);

      if(url.pathname==='/internal/receipts'&&req.method==='GET'){
        return sendJson(res,200,{csrf:csrfFor(csrfKey,token),maxBytes:MAX_RECEIPT_BYTES,mimeTypes:MIME_TYPES});
      }
      if(url.pathname==='/internal/receipts'&&req.method==='POST'){
        if(!sameOrigin(req,origin)){req.resume();return deny(res,403);}
        const supplied=req.headers['x-csrf-token'];
        const expected=csrfFor(csrfKey,token);
        if(typeof supplied!=='string'||supplied.length!==expected.length||
           !crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected))){req.resume();return deny(res,403);}
        const mimeType=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
        const filename=req.headers['x-receipt-filename'];
        if(!MIME_TYPES.includes(mimeType)||typeof filename!=='string'){req.resume();return deny(res,415);}
        const bytes=await readRawBody(req);
        const evidence=preflightReceiptEvidence({businessId:tenant,bytes,filename,mimeType});
        const prior=await receiptStore.findByFingerprint(evidence.fingerprint);
        if(prior){
          const existingBytes=vault.get({businessId:tenant,fingerprint:evidence.fingerprint});
          if(existingBytes.length!==Number(prior.size_bytes))return deny(res,503);
          return sendJson(res,200,{id:prior.id,duplicate:true,status:'REVIEW_REQUIRED',accountingPosted:false,
            customerMessageSent:false,paymentTriggered:false});
        }
        const stored=vault.put({businessId:tenant,fingerprint:evidence.fingerprint,bytes});
        if(typeof stored.keyId!=='string')return deny(res,503);
        const result=await receiptStore.recordReceipt({
          fingerprint:evidence.fingerprint,mimeType,sizeBytes:evidence.sizeBytes,
          objectKey:stored.objectKey,encryptionKeyId:stored.keyId,receivedBy:staff.id,
        });
        return sendJson(res,result.created?201:200,{
          id:result.receipt.id,duplicate:!result.created,status:'REVIEW_REQUIRED',
          accountingPosted:false,customerMessageSent:false,paymentTriggered:false,
        });
      }
      const match=url.pathname.match(/^\/internal\/receipts\/([a-f0-9-]+)\/content$/i);
      if(match&&req.method==='GET'){
        const id=match[1];
        if(!UUID.test(id))return deny(res,404);
        const receipt=await receiptStore.getReceipt(id);
        if(!receipt)return deny(res,404);
        const bytes=vault.get({businessId:tenant,fingerprint:receipt.fingerprint});
        if(bytes.length!==Number(receipt.size_bytes))return deny(res,503);
        const extension=receipt.mime_type==='application/pdf'?'pdf':receipt.mime_type==='image/png'?'png':'jpg';
        res.writeHead(200,{...HEADERS,'Content-Type':receipt.mime_type,
          'Content-Length':String(bytes.length),'Content-Disposition':`attachment; filename="receipt-${receipt.id}.${extension}"`});
        return res.end(bytes);
      }
      return deny(res,405);
    }catch(error){
      if(typeof error==='number'&&[400,413,422].includes(error))return deny(res,error);
      if(error instanceof ReceiptEvidenceError){
        const status=error.code==='INPUT_TOO_LARGE'||error.code==='INVALID_RECEIPT_SIZE'?413:422;
        return deny(res,status);
      }
      if(error instanceof ReceiptFileStoreError)return deny(res,error.statusCode);
      if(error instanceof ReceiptVaultError)return deny(res,503);
      return deny(res,503);
    }
  });
  return server;
}

module.exports={attachBrowserReceiptIntake,csrfFor};
