'use strict';

// CI-safe real-Chrome proof of the OWNER read-only pages (/internal/reports, /internal/overview).
// No Playwright and no database: a local HTTPS server with synthetic stores, real routes, and the
// runner's own Chrome in --dump-dom mode. A fixture route sets the session cookie then redirects,
// so the page is fetched exactly as a signed-in browser would. Synthetic data only; nothing is sent.
const assert = require('node:assert/strict');
const https = require('node:https');
const { spawn, spawnSync } = require('node:child_process');
const { readFileSync, existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { attachBrowserReports } = require('../src/browser-reports');
const { attachBrowserOverview } = require('../src/browser-overview');
const { taxReport, receivablesAging, cashFlow, salesByClient, salesByProduct, revenueEntryProposals, customerStatements } = require('../src/sales-reports');

const BUSINESS = 'readonly-pages-ci';
const TOKEN = 'K'.repeat(43);
const OWNER = '55555555-5555-4555-8555-555555555555';

function certificate(directory) {
  const key = join(directory, 'local.key'), cert = join(directory, 'local.crt');
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert,
    '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  if (made.status !== 0) throw Error('OpenSSL required for disposable local HTTPS');
  return { key: readFileSync(key), cert: readFileSync(cert) };
}
function chromeBinary() {
  for (const file of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/opt/google/chrome/chrome'].filter(Boolean)) if (existsSync(file)) return file;
  for (const name of ['google-chrome', 'chromium', 'chromium-browser']) {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  throw Error('Chrome/Chromium required, cannot skip');
}
function dump(binary, url) {
  return new Promise((resolve, reject) => {
    const profile = mkdtempSync(join(tmpdir(), 'facturations-readonly-chrome-'));
    const child = spawn(binary, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-extensions',
      '--no-first-run', '--no-default-browser-check', '--ignore-certificate-errors', '--window-size=420,900',
      `--user-data-dir=${profile}`, '--dump-dom', url], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
    child.stdout.on('data', (c) => { out += c.toString('utf8'); if (out.length > 1048576) child.kill('SIGKILL'); });
    child.on('error', (e) => { clearTimeout(timer); rmSync(profile, { recursive: true, force: true }); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); rmSync(profile, { recursive: true, force: true }); code === 0 ? resolve(out) : reject(Error(`Chrome exit ${code}`)); });
  });
}
function synthetic({ from, to, asOf }) {
  const invoices = [
    { id: 'a', customerId: 'c1', customerName: 'Client <b>Synthetique</b> Alpha', number: 'F-0001', invoiceDate: '2026-12-02', dueDate: '2026-12-05', subtotalCents: 10000, taxableSubtotalCents: 10000, lines: [{ description: 'Conception web', quantity: 1, taxable: true, lineTotalCents: 10000 }], taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 },
  ];
  const evidence = [{ invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 1000, date: '2026-12-06', verified: true }];
  return { tax: taxReport({ invoices, from, to }), receivables: receivablesAging({ invoices, evidence, asOf }), cashFlow: cashFlow({ evidence, from, to }), salesByClient: salesByClient({ invoices, evidence, from, to }), salesByProduct: salesByProduct({ invoices, from, to }), revenueProposals: revenueEntryProposals({ invoices, from, to }), statements: customerStatements({ invoices, evidence, from, to }), readOnly: true };
}

async function main() {
  const binary = chromeBinary();
  const portalSmoke = require('./browser-smoke-portal-layout');
  portalSmoke.checkPortalLayout(binary);
  await portalSmoke.checkKeyboardFocus(binary);
  const directory = mkdtempSync(join(tmpdir(), 'facturations-readonly-pages-'));
  let server;
  try {
    // Fixture route: set the session cookie (as the login would) then redirect to the real page.
    server = https.createServer(certificate(directory), (req, res) => {
      const url = new URL(req.url, 'https://127.0.0.1');
      if (url.pathname === '/__login' && /^\/internal\/(reports|overview)(\?lang=(fr|en|es))?$/.test(url.searchParams.get('to') || '')) {
        res.writeHead(302, { 'Set-Cookie': `__Host-facturations-session=${TOKEN}; Path=/; Secure; HttpOnly; SameSite=Strict`, Location: url.searchParams.get('to') });
        return res.end();
      }
      res.writeHead(404); res.end('previous');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `https://127.0.0.1:${server.address().port}`;
    const reads = [];
    const staffAuthStore = { async getSession(token) { return token === TOKEN ? { id: OWNER, businessId: BUSINESS, role: 'OWNER' } : null; } };
    const reportsStore = { async getReports(v) { reads.push(v); return synthetic(v); } };
    const now = () => new Date('2026-12-10T15:00:00Z');
    attachBrowserReports(server, { origin, businessId: BUSINESS, staffAuthStore, reportsStore, now });
    attachBrowserOverview(server, { origin, businessId: BUSINESS, staffAuthStore, reportsStore, now,
      recurringStore: { async listTemplates() { return [{ status: 'APPROVED', drafts: 2 }]; } },
      dashboardStore: { async getSummary() { return { draftCount: '3' }; } } });

    // Anonymous: refused, nothing rendered.
    const anon = await dump(binary, `${origin}/internal/overview`);
    assert.match(anon, /Overview unavailable/);
    assert.equal(reads.length, 0);

    const reportsFr = await dump(binary, `${origin}/__login?to=${encodeURIComponent('/internal/reports?lang=fr')}`);
    assert.match(reportsFr, /<h1>Rapports \(lecture seule\)<\/h1>/);
    assert.match(reportsFr, /Client &lt;b&gt;Synthetique&lt;\/b&gt; Alpha/, 'hostile name is escaped in the real DOM');
    assert.ok(!/<b>Synthetique<\/b>/.test(reportsFr));
    assert.match(reportsFr, /href="\/internal\/reports\.csv\?report=statements/);
    assert.match(reportsFr, /114\.98 \$/);

    const overviewFr = await dump(binary, `${origin}/__login?to=${encodeURIComponent('/internal/overview?lang=fr')}`);
    assert.match(overviewFr, /Vue d’ensemble \(lecture seule\)/);
    assert.match(overviewFr, /rien n’a été émis ni envoyé/);
    assert.match(overviewFr, /aucun rappel n’est envoyé sans votre décision/);
    assert.ok(!/<form/i.test(overviewFr));
    assert.equal(reads.at(-1).from, '2026-12-01');

    const overviewEn = await dump(binary, `${origin}/__login?to=${encodeURIComponent('/internal/overview?lang=en')}`);
    assert.match(overviewEn, /Overview \(read-only\)/);
    assert.match(overviewEn, /no reminder is sent without your decision/);
    console.log('PASS: real Chrome renders /internal/reports and /internal/overview for a signed-in OWNER (escaping, read-only, FR/EN, anonymous refused)');
  } finally {
    if (server) server.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error('FAIL:', error.message); process.exit(1); });
