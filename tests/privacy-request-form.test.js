'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {validateRequestForm,renderRequestForm,MAX_MESSAGE}=require('../src/privacy-request-form');

const good=(o={})=>({type:'ACCESS',name:'Synthetic Person',email:'Person@Example.test',message:'Synthetic request',lang:'fr',...o});

test('a valid request is normalised and frozen',()=>{
  const r=validateRequestForm(good());
  assert.equal(r.ok,true);
  assert.equal(r.value.email,'person@example.test');
  assert.ok(Object.isFrozen(r.value));
  assert.equal(validateRequestForm(good({message:undefined})).value.message,'');
});

test('invalid fields are refused with stable error codes',()=>{
  const bad=(o,code)=>assert.ok(validateRequestForm(good(o)).errors.includes(code),JSON.stringify(o));
  bad({type:'HACK'},'type');
  bad({name:''},'name');
  bad({name:'a\nb'},'name');
  bad({name:'x'.repeat(121)},'name');
  bad({email:'not-an-email'},'email');
  bad({email:'a@b'},'email');
  bad({email:'a..b@example.test'},'email');
  bad({email:'a b@example.test'},'email');
  bad({message:'x'.repeat(MAX_MESSAGE+1)},'message');
  bad({message:'bad\u0000'},'message');
  bad({lang:'de'},'form');
  assert.equal(validateRequestForm(good({message:'ligne 1\nligne 2'})).ok,true);
});

test('unknown fields, arrays and non-strings are refused',()=>{
  assert.deepEqual(validateRequestForm({...good(),extra:'x'}).errors,['form']);
  assert.deepEqual(validateRequestForm([]).errors,['form']);
  assert.deepEqual(validateRequestForm(null).errors,['form']);
  assert.ok(validateRequestForm(good({name:['a','b']})).errors.includes('name'));
  assert.ok(validateRequestForm(good({email:42})).errors.includes('email'));
});

test('page renders in FR/EN/ES without script, never echoes submitted values',()=>{
  for(const lang of ['fr','en','es']){
    const html=renderRequestForm(lang,{errors:['email','bogus']});
    assert.match(html,new RegExp(`<html lang="${lang}"`));
    assert.doesNotMatch(html,/<script/i);
    assert.match(html,/role="alert"/);
    assert.match(html,/<form method="post"/);
    assert.equal((html.match(/<option /g)||[]).length,6);
  }
  assert.doesNotMatch(renderRequestForm('en'),/role="alert"/);
  assert.match(renderRequestForm('es'),/Solicitud sobre sus datos personales/);
  assert.throws(()=>renderRequestForm('de'),RangeError);
  assert.match(renderRequestForm('fr',{action:'/x"><script>'}),/&quot;&gt;&lt;script&gt;/);
});
