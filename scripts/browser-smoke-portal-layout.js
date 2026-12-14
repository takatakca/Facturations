'use strict';

// Render only local, synthetic HTML. No cookies, live accounts, network or database.
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { renderAccess, renderDetail, renderList, renderSignedOut } = require('../src/browser-client-portal');
const { renderPage: renderBankPage } = require('../src/browser-bank-import');
const invoice = {
  issuedInvoiceId: '11111111-1111-4111-8111-111111111111',
  qualifiedDocumentId: '22222222-2222-4222-8222-222222222222',
  officialInvoiceNumber: 'FAC-' + '1'.repeat(48),
  invoiceDate: '2026-12-10', dueDate: '2026-12-31', totalCents: 123456789,
  qualifiedDocumentSha256: 'a'.repeat(64),
  payment: {
    paidCents: 0, refundedCents: 0, netPaidCents: 0, balanceCents: 123456789,
    financialState: 'REFUND_EXCEEDS_PAYMENTS', proofScope: 'NONE', externallyVerified: false,
  },
};
const bankData = {
  transactions: [
    { id: '33333333-3333-4333-8333-333333333333', date: '2026-12-14', description: 'INTERAC REF SYNTHETIC CREDIT', amount_cents: '12500' },
    { id: '44444444-4444-4444-8444-444444444444', date: '2026-12-13', description: 'PAPETERIE SYNTHETIQUE', amount_cents: '-11498' },
  ],
  expenses: [
    { id: '55555555-5555-4555-8555-555555555555', date: '2026-12-13', vendor: 'Papeterie Synthetique', total_cents: '11498' },
  ],
};
const frames = [];
for (const lang of ['fr', 'en', 'es']) {
  const pages = {
    access: renderAccess(lang, 'T'.repeat(43)),
    signedOut: renderSignedOut(lang),
    list: renderList([invoice], lang),
    detail: renderDetail(invoice, lang),
    bank: renderBankPage({ data: bankData, lang, csrf: 'C'.repeat(43),
      importSummary: { accepted: 3, rejected: 1, persisted: 2 }, duplicate: false }),
  };
  for (const [name, html] of Object.entries(pages)) {
    for (const width of [320, 375, 768, 1024]) {
      const src = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      frames.push(`<iframe title="${lang}-${name}-${width}" width="${width}" height="1800" srcdoc="${src}"></iframe>`);
    }
  }
}
const fixture = `<!doctype html><meta charset="utf-8"><body>${frames.join('')}
<script>
addEventListener('load', () => {
  const failures = [];
  for (const frame of document.querySelectorAll('iframe')) {
    const doc = frame.contentDocument;
    const isBank = frame.title.includes('-bank-');
    const expectedNavLinks = isBank ? 3 : 2;
    const overflow = doc.documentElement.scrollWidth > doc.documentElement.clientWidth ||
      [...doc.querySelectorAll('main, article, h1, h2, h3, .number, .metric, .button, button, fieldset, select, textarea')]
        .some(el => el.scrollWidth > el.clientWidth + 1);
    let focusRule = false;
    for (const sheet of [...doc.styleSheets]) {
      try {
        if ([...sheet.cssRules].some(rule => String(rule.selectorText || '').includes(':focus-visible'))) focusRule = true;
      } catch {}
    }
    const focusables = [...doc.querySelectorAll('a[href],button,input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),summary')];
    let focusFailure = focusables.length === 0;
    for (const el of focusables) {
      el.focus();
      if (doc.activeElement !== el) { focusFailure = true; break; }
    }
    const badTabIndex = [...doc.querySelectorAll('[tabindex]')].some(el => Number(el.getAttribute('tabindex')) > 0);
    const bankBoundaryMissing = isBank && (!doc.querySelector('.credit-note') ||
      !doc.querySelector('select[name="expenseDraftId"] option[value=""][selected][disabled]') ||
      !doc.querySelector('fieldset legend'));
    const accessibleInvoiceMissing = frame.title.includes('-list-') &&
      (!doc.querySelector('article[aria-labelledby] h3') ||
       ![...doc.querySelectorAll('a.button')].some(a => /FAC-/.test(a.textContent)));
    if (!doc.querySelector('main h1') || doc.querySelectorAll('nav a').length !== expectedNavLinks ||
        overflow || !focusRule || focusFailure || badTabIndex || bankBoundaryMissing || accessibleInvoiceMissing) {
      failures.push(frame.title);
    }
  }
  document.body.textContent = failures.length ? 'FAIL ' + failures.join(' ') : 'PASS ' + document.querySelectorAll('iframe').length;
});
</script>`;
function checkPortalLayout(binary) {
  const dir = mkdtempSync(join(tmpdir(), 'facturations-portal-'));
  try {
    const path = join(dir, 'layout.html');
    writeFileSync(path, fixture);
    const args = ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--disable-background-networking', '--no-first-run',
      '--user-data-dir=' + join(dir, 'profile'), '--dump-dom', pathToFileURL(path).href];
    const result = spawnSync(binary, args,
      { encoding: 'utf8', timeout: 30000, maxBuffer: 6 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Chromium failed to render the local portal/banking fixture');
    const summary = result.stdout.match(/<body>([^<]+)<\/body>/)?.[1];
    if (summary !== 'PASS ' + frames.length) throw new Error(summary || 'Incomplete portal/banking layout test');
    console.log('PASS: ' + frames.length + ' portal/banking layouts with DOM-order focus smoke (FR/EN/ES, 320/375/768/1024px)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (require.main === module) checkPortalLayout(process.env.CHROME_BIN || 'chromium');
module.exports = { checkPortalLayout };
