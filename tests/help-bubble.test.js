'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { helpBubbleHtml, helpBubbleCss } = require('../src/help-bubble');
const { renderDashboard } = require('../src/dashboard-view');

test('help bubble exists in FR, EN and ES with no script and no invented contact', () => {
  for (const [lang, word] of [['fr', "Besoin d'aide"], ['en', 'Need help'], ['es', 'necesita ayuda']]) {
    const html = helpBubbleHtml(lang);
    assert.match(html, new RegExp(word, 'i'));
    assert.doesNotMatch(html, /<script|@|mailto:|tel:|https?:\/\//i);
    assert.match(html, new RegExp(`/privacy/preferences\\?lang=${lang}`));
    assert.match(html, /<details class="help"/);
  }
});
test('unknown language falls back to FR; css is bounded and keeps a 44px target', () => {
  assert.match(helpBubbleHtml('xx'), /lang="fr"/);
  assert.match(helpBubbleCss(), /min-height:44px/);
  assert.doesNotMatch(helpBubbleCss(), /url\(|@import/);
});
test('dashboard embeds the bubble and a spacer so actions are not covered', () => {
  const html = renderDashboard({ language: 'es', summary: { status: 'DRAFTS_ONLY', draftCount: '0', customerCount: '0', draftTotalCents: '0', revenueAvailable: false, issuedInvoicesAvailable: false, paymentsAvailable: false }, drafts: { status: 'DRAFTS_ONLY', drafts: [] } });
  assert.match(html, /class="help"/);
  assert.match(html, /help-spacer/);
});
