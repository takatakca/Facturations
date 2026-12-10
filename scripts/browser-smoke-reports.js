'use strict';

// Fully synthetic: local HTTPS + real Chromium (Playwright) + the real /internal/reports route.
// The report store is replaced by fixed synthetic report objects computed by the real pure functions
// (the SQL read path is proven separately by tests/reports.test.js against PostgreSQL), so no database,
// no production credential and no network is involved. Read-only: nothing is issued, sent or posted.
const assert = require('node:assert/strict');
const https = require('node:https');
const { spawnSync } = require('node:child_process');
const { readFileSync, mkdtempSync, rmSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { attachBrowserReports } = require('../src/browser-reports');
const { attachBrowserOverview } = require('../src/browser-overview');
const { taxReport, receivablesAging, cashFlow, salesByClient, salesByProduct, revenueEntryProposals, customerStatements } = require('../src/sales-reports');

const SHOTS = process.env.SMOKE_SCREENSHOT_DIR || null;
const BUSINESS = 'reports-browser-smoke';
const TOKEN = 'S'.repeat(43);

function certificate(directory) {
  const key = join(directory, 'local.key'), cert = join(directory, 'local.crt');
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert,
    '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  if (made.status !== 0) throw Error('OpenSSL required for disposable local HTTPS');
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

function synthetic({ from, to, asOf }) {
  const invoices = [
    { id: 'a', customerId: 'c1', customerName: '=Client Synthetique <b>Alpha</b>', number: 'F-0001', invoiceDate: '2026-11-01', dueDate: '2026-11-15', subtotalCents: 10000, taxableSubtotalCents: 10000, lines: [{ description: 'Conception web', quantity: 1, taxable: true, lineTotalCents: 10000 }], taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 },
    { id: 'b', customerId: 'c2', customerName: 'Client Synthetique Beta', number: 'F-0002', invoiceDate: '2026-11-05', dueDate: '2026-12-05', subtotalCents: 20000, taxableSubtotalCents: 20000, lines: [{ description: 'Hébergement', quantity: 4, taxable: true, lineTotalCents: 20000 }], taxes: [{ code: 'TPS', amountCents: 1000 }, { code: 'TVQ', amountCents: 1995 }], totalCents: 22995 },
  ];
  const evidence = [{ invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 11498, date: '2026-11-20', verified: true }];
  return { tax: taxReport({ invoices, from, to }), receivables: receivablesAging({ invoices, evidence, asOf }), cashFlow: cashFlow({ evidence, from, to }), salesByClient: salesByClient({ invoices, evidence, from, to }), salesByProduct: salesByProduct({ invoices, from, to }), revenueProposals: revenueEntryProposals({ invoices, from, to }), statements: customerStatements({ invoices, evidence, from, to }), readOnly: true };
}

async function main() {
  const { chromium } = require('playwright');
  const directory = mkdtempSync(join(tmpdir(), 'facturations-reports-'));
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  let server, browser;
  try {
    server = https.createServer(certificate(directory), (req, res) => { res.writeHead(404); res.end('previous'); });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `https://127.0.0.1:${server.address().port}`;
    const reads = [];
    attachBrowserReports(server, {
      origin, businessId: BUSINESS, now: () => new Date('2026-12-10T15:00:00Z'),
      staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: '33333333-3333-4333-8333-333333333333', businessId: BUSINESS, role: 'OWNER' } : null; } },
      reportsStore: { async getReports(v) { reads.push(v); return synthetic(v); } },
    });

    attachBrowserOverview(server, {
      origin, businessId: BUSINESS, now: () => new Date('2026-12-10T15:00:00Z'),
      staffAuthStore: { async getSession(token) { return token === TOKEN ? { id: '33333333-3333-4333-8333-333333333333', businessId: BUSINESS, role: 'OWNER' } : null; } },
      reportsStore: { async getReports(v) { reads.push(v); return synthetic(v); } },
      recurringStore: { async listTemplates() { return [{ status: 'APPROVED', drafts: 2 }]; } },
      dashboardStore: { async getSummary() { return { draftCount: '3' }; } },
    });

    browser = await chromium.launch();
    const anonymous = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    assert.equal((await anonymous.goto(`${origin}/internal/reports`)).status(), 401);
    assert.equal(reads.length, 0);

    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 420, height: 900 }, acceptDownloads: true });
    await context.addCookies([{ name: '__Host-facturations-session', value: TOKEN, url: origin, secure: true, httpOnly: true, sameSite: 'Strict' }]);
    const page = await context.newPage();
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); };

    await page.goto(`${origin}/internal/reports?lang=fr`);
    assert.match(await page.textContent('h1'), /Rapports/);
    assert.equal(reads[0].to, '2026-12-10');
    assert.equal(await page.locator('form input, form button').evaluateAll((els) => els.some((e) => e.type === 'password')), false);
    // HTML escaping of hostile customer text.
    assert.equal(await page.locator('b', { hasText: 'Alpha' }).count(), 0);
    await shot('01-rapports-fr');
    // No horizontal overflow on a 420 px phone.
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal scroll at 420px');

    // Period filter is a plain GET.
    await page.fill('input[name=from]', '2026-11-01');
    await page.fill('input[name=to]', '2026-11-30');
    await page.click('button[type=submit]');
    await page.waitForURL(/from=2026-11-01/);
    assert.equal(reads.at(-1).from, '2026-11-01');

    // CSV download through the real link; cookie-authenticated, attachment, formula neutralised.
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('a[href*="report=clients"]')]);
    assert.match(download.suggestedFilename(), /^facturations-clients-2026-11-30\.csv$/);
    const body = readFileSync(await download.path(), 'utf8');
    assert.ok(body.startsWith('﻿'));
    assert.match(body, /'=Client Synthetique/);
    assert.ok(!/(^|,|\r\n)=Client/.test(body));
    await shot('02-apres-filtre');

    // Overview page: real route, month-to-date period, review notices, no form, no horizontal scroll.
    await page.goto(`${origin}/internal/overview?lang=fr`);
    assert.match(await page.textContent('h1'), /Vue d’ensemble/);
    assert.equal(reads.at(-1).from, '2026-12-01');
    assert.match(await page.textContent('.notices'), /rien n’a été émis ni envoyé/);
    assert.equal(await page.locator('form').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'overview: no horizontal scroll at 420px');
    await shot('03-vue-ensemble');
    assert.equal((await anonymous.goto(`${origin}/internal/overview`)).status(), 401);

    // English view, and the CSV route refuses an unauthenticated browser.
    await page.goto(`${origin}/internal/reports?lang=en`);
    assert.match(await page.textContent('h1'), /Reports/);
    assert.equal((await anonymous.goto(`${origin}/internal/reports.csv?report=tax`)).status(), 401);
    console.log('PASS: /internal/reports browser journey (401 anonymous, render at 420 px, escaping, period filter, CSV download with formula neutralisation, OVERVIEW page, EN view)');
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error('FAIL:', error.message); process.exit(1); });
