'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {optionalConsent, consentCookie} = require('../src/privacy-consent');
test('optional consent fails closed for missing, stale, malformed and duplicate choices', () => {
  for (const cookie of ['', '__Host-facturations-privacy=v0.allow', '__Host-facturations-privacy=v1.deny', '__Host-facturations-privacy=v1.allow; __Host-facturations-privacy=v1.deny', '__Host-facturations-privacy=v1.allow=extra']) assert.equal(optionalConsent(cookie), false);
  assert.equal(optionalConsent('__Host-facturations-privacy=v1.allow'), true);
});
test('refusal and withdrawal deny optional processing', () => {
  for (const choice of ['deny','withdraw']) assert.equal(optionalConsent(consentCookie(choice).split(';')[0]), false);
  assert.match(consentCookie('allow'), /Secure; HttpOnly; SameSite=Strict/);
  assert.throws(() => consentCookie('unknown'));
});
