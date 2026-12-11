'use strict';

// Render only local, synthetic HTML. No cookies, live accounts, network or database.
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { renderAccess, renderDetail, renderList, renderSignedOut } = require('../src/browser-client-portal');
const invoice = {
  issuedInvoiceId: '11111111-1111-4111-8111-111111111111',
  qualifiedDocumentId: '22222222-2222-4222-8222-222222222222',
  officialInvoiceNumber: 'FAC-' + '1'.repeat(48),
  invoiceDate: '2026-12-10', dueDate: '2026-12-31', totalCents: 123456789,
  qualifiedDocumentSha256: 'a'.repeat(64),
  payment: {
    paidCents: 0, refundedCents: 0, netPaidCents: 0, balanceCents: 123456789,
    financialState: 'REFUND_EXCEEDS_PAYMENTS', proofScope: 'NONE',
  },
};
const frames = [];
for (const lang of ['fr', 'en', 'es']) {
  const pages = { access: renderAccess(lang, 'T'.repeat(43)), signedOut: renderSignedOut(lang),
    list: renderList([invoice], lang), detail: renderDetail(invoice, lang) };
  for (const [name, html] of Object.entries(pages)) {
    for (const width of [320, 375, 768, 1024]) {
      const src = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      frames.push(`<iframe title="${lang}-${name}-${width}" width="${width}" height="1600" srcdoc="${src}"></iframe>`);
    }
  }
}
const fixture = `<!doctype html><meta charset="utf-8"><body>${frames.join('')}
<script>
addEventListener('load', () => {
  const failures = [];
  for (const frame of document.querySelectorAll('iframe')) {
    const doc = frame.contentDocument;
    if (!doc.querySelector('main h1') || doc.querySelectorAll('nav a').length !== 2 ||
        doc.documentElement.scrollWidth > doc.documentElement.clientWidth ||
        [...doc.querySelectorAll('main, article, h1, .number, .metric, .button, button')].some(el => el.scrollWidth > el.clientWidth + 1)) {
      failures.push(frame.title);
    }
  }
  document.body.textContent = failures.length ? 'OVERFLOW ' + failures.join(' ') : 'PASS ' + document.querySelectorAll('iframe').length;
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
      { encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('Chromium failed to render the local portal fixture');
    const summary = result.stdout.match(/<body>([^<]+)<\/body>/)?.[1];
    if (summary !== 'PASS ' + frames.length) throw new Error(summary || 'Incomplete portal layout test');
    console.log('PASS: ' + frames.length + ' portal layouts (FR/EN/ES, 320/375/768/1024px)');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (require.main === module) checkPortalLayout(process.env.CHROME_BIN || 'chromium');
module.exports = { checkPortalLayout };
