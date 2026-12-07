'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveLanguage, languageCookie } = require('../src/browser-language');
test('explicit choice wins and invalid choices fail closed',()=>{
  assert.equal(resolveLanguage('es','__Host-facturations-lang=en','fr'), 'es');
  assert.equal(resolveLanguage('<script>'),null);
});
test('saved preference wins over browser',()=>{
  assert.equal(resolveLanguage(null,'session=abc; __Host-facturations-lang=es','en'), 'es');
});
test('browser negotiation and fallback',()=>{
  assert.equal(resolveLanguage(null,'','de, en;q=0.5, es-MX;q=0.9'), 'es');
  assert.equal(resolveLanguage(null,'','es;q=0, de'), 'fr');
  assert.equal(resolveLanguage(null,'__Host-facturations-lang=es; __Host-facturations-lang=en','fr'), 'fr');
});
test('preference cookie is scoped and contains only allowlisted values',()=>{
  assert.match(languageCookie('es'), /^__Host-facturations-lang=es; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=31536000$/);
  assert.throws(()=>languageCookie('es; Domain=example.test'));
});
