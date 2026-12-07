'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { smtpForm } = require('../src/browser-smtp-form');

const row = state => ({ id: '11111111-1111-4111-8111-111111111111', recipient: 'client@example.test',
  content_sha256: 'a'.repeat(64), state, operation_key: 'op-1', provider_message_id: null });

test('SMTP delivery form exists in FR, EN and ES, with the explicit authorization checkbox', () => {
  for (const [lang, phrase] of [['fr', /J’autorise l’envoi/], ['en', /I authorize sending/], ['es', /Autorizo el envío/]]) {
    const html = smtpForm(row('PREPARED'), lang, '/internal/x?lang=' + lang, 'C'.repeat(43));
    assert.match(html, phrase);
    assert.match(html, /name="reviewed" value="yes" required/);
  }
});
test('ES SMTP states are translated and never imply a read receipt', () => {
  for (const state of ['CONFIRMED', 'FAILED', 'AMBIGUOUS', 'IN_PROGRESS']) {
    const html = smtpForm(row(state), 'es', '/x', 'C'.repeat(43));
    assert.doesNotMatch(html, /undefined/);
    assert.doesNotMatch(html, /<form/);
  }
  assert.match(smtpForm(row('CONFIRMED'), 'es', '/x', 'C'.repeat(43)), /aceptado por el relé SMTP/);
  assert.match(smtpForm(row('AMBIGUOUS'), 'es', '/x', 'C'.repeat(43)), /Aceptación desconocida/);
});
