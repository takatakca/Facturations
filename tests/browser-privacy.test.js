'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {handlePrivacy}=require('../src/browser-privacy');
const origin='https://example.test';
function run(path,method='GET',headers={}) {
 const result={};
 const response={writeHead(status,h){result.status=status;result.headers=h;},end(body){result.body=body;}};
 assert.equal(handlePrivacy({method,headers},response,new URL(path,origin),origin),true);
 return result;
}
test('privacy page is trilingual and defaults to denial',()=>{
 const r=run('/privacy/preferences?lang=es');
 assert.equal(r.status,200);assert.match(r.body,/Preferencia opcional rechazada/);
 assert.match(r.headers['Content-Security-Policy'],/default-src 'none'/);
});
test('consent requires same-origin POST and rejects duplicate choices',()=>{
 assert.equal(run('/privacy/preferences?choice=allow').status,422);
 assert.equal(run('/privacy/preferences?choice=allow','POST',{origin:'https://other.test'}).status,403);
 assert.equal(run('/privacy/preferences?choice=allow&choice=deny','POST',{origin}).status,422);
 const r=run('/privacy/preferences?choice=allow','POST',{origin});
 assert.equal(r.status,303);assert.match(r.headers['Set-Cookie'],/v1.allow/);
 assert.match(run('/privacy/preferences?choice=withdraw','POST',{origin}).headers['Set-Cookie'],/v1.deny/);
});
