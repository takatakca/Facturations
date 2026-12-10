'use strict';

// Fully synthetic: local HTTPS + real Chromium (Playwright) + real routes/stores + disposable PostgreSQL.
// Proves /internal/quotes in a browser: create, internal approval, conversion to a DRAFT invoice,
// refusal when expired, refusal when the stored snapshot was altered. Nothing is issued or emailed.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const https = require('node:https');
const { spawnSync } = require('node:child_process');
const { readFileSync, mkdtempSync, rmSync, mkdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { Pool } = require('pg');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createDraftStore } = require('../src/draft-store');
const { createCustomerDirectory } = require('../src/customer-directory');
const { createQuoteStore } = require('../src/quote-store');
const { attachBrowserQuotes } = require('../src/browser-quotes');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const SHOTS = process.env.SMOKE_SCREENSHOT_DIR || null;
const PASSWORD = 'fictional-quotes-password-2026!';

function disposableOnly() {
  if (!DATABASE) throw Error('Disposable test database is required');
  const url = new URL(DATABASE);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/facturations_test' ||
      process.env.FACTURATIONS_DATABASE_URL || process.env.TAKATAK_ADMIN_KEY) throw Error('Refusing external or production credentials');
}
function certificate(directory) {
  const key = join(directory, 'local.key'), cert = join(directory, 'local.crt');
  const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert,
    '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { encoding: 'utf8' });
  if (made.status !== 0) throw Error('OpenSSL required for disposable local HTTPS');
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

async function main() {
  disposableOnly();
  const { chromium } = require('playwright');
  const pool = new Pool({ connectionString: DATABASE, max: 6 });
  const directory = mkdtempSync(join(tmpdir(), 'facturations-quotes-'));
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  let server, browser;
  try {
    const businessId = 'quotes-browser-' + crypto.randomUUID();
    const encryptionKeyHex = crypto.randomBytes(32).toString('hex');
    const auth = createStaffAuthStore({ pool, businessId });
    const drafts = createDraftStore({ pool, businessId });
    let clock = new Date('2027-02-01T12:00:00Z');
    const quoteStore = createQuoteStore({ pool, businessId, draftStore: drafts, now: () => clock });
    const owner = await auth.createPendingStaff({ email: 'owner@example.test', password: PASSWORD, role: 'OWNER' });
    await pool.query('UPDATE facturations_staff_users SET email_verified_at=now() WHERE business_id=$1 AND id=$2', [businessId, owner.id]);
    const session = await auth.authenticate({ email: 'owner@example.test', password: PASSWORD });
    await drafts.createDraft({ currency: 'CAD', customer: { name: 'Client Synthetique', email: 'quotes-client@example.test', address: null },
      invoiceDate: '2027-02-01', dueDate: '2027-02-01', notes: null,
      lines: [{ description: 'Seed', quantity: 1, unitPriceCents: 100, discountCents: 0, taxable: false }], taxes: [] }, 'quotes-browser-seed-key');

    const handler = (req, res) => { res.writeHead(404); res.end('previous'); };
    server = https.createServer(certificate(directory), handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `https://127.0.0.1:${server.address().port}`;
    attachBrowserQuotes(server, { origin, businessId, encryptionKeyHex, staffAuthStore: auth, quoteStore,
      customerDirectory: createCustomerDirectory({ pool, businessId }), now: () => clock });

    browser = await chromium.launch();
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 420, height: 900 } });
    await context.addCookies([{ name: '__Host-facturations-session', value: session.token, url: origin, secure: true, httpOnly: true, sameSite: 'Strict' }]);
    const page = await context.newPage();
    const shot = async name => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); };

    // Without a session cookie the page is refused.
    const anonymous = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    assert.equal((await anonymous.goto(`${origin}/internal/quotes?lang=fr`)).status(), 401);

    await page.goto(`${origin}/internal/quotes?lang=fr`);
    assert.match(await page.textContent('h1'), /Devis/);
    assert.match(await page.textContent('.notice'), /n’envoie rien au client/);
    await shot('01-liste-vide');

    // Create (today = 2027-02-01 in the injected clock; expires the same day for the expiry check later).
    const create = async (description, expires) => {
      await page.fill('input[name=description]', description);
      await page.fill('input[name=expires]', expires);
      await page.fill('input[name=quantity]', '2');
      await page.fill('input[name=price]', '100.00');
      await page.click('button:has-text("Enregistrer le devis")');
      await page.waitForURL(/\/internal\/quotes\?lang=fr$/);
    };
    await create('Projet web synthétique', '2027-03-01');
    assert.ok(await page.locator('td', { hasText: 'Projet web synthétique' }).count());
    assert.ok(await page.locator('td', { hasText: 'Brouillon' }).count());
    assert.ok(await page.locator('td', { hasText: '229.95 $' }).count(), 'total with TPS 5% and TVQ 9.975%');
    await shot('02-devis-cree');

    // Internal approval, then conversion into a DRAFT invoice.
    await page.click('button:has-text("Approuver en interne")');
    await page.waitForURL(/\/internal\/quotes\?lang=fr$/);
    assert.ok(await page.locator('td', { hasText: 'Approuvé en interne' }).count());
    assert.equal(await page.locator('button:has-text("Approuver en interne")').count(), 0);
    await shot('03-approuve');
    await page.click('button:has-text("Créer un brouillon de facture")');
    await page.waitForURL(/\/internal\/quotes\?lang=fr$/);
    assert.equal(await page.locator('button:has-text("Créer un brouillon de facture")').count(), 0);
    assert.ok(await page.locator('td', { hasText: 'Brouillon créé' }).count());
    await shot('04-converti');
    const rows = await pool.query('SELECT d.snapshot->>\'status\' AS status FROM facturations_quote_conversions c JOIN invoice_drafts d ON d.business_id=c.business_id AND d.id=c.invoice_draft_id WHERE c.business_id=$1', [businessId]);
    assert.deepEqual(rows.rows.map(r => r.status), ['DRAFT']);
    assert.equal((await pool.query('SELECT count(*)::int n FROM facturations_issued_invoices WHERE business_id=$1', [businessId])).rows[0].n, 0);

    // Expired: approved while valid, clock then moves past the validity date.
    await create('Devis qui expire', '2027-02-01');
    await page.locator('tr', { hasText: 'Devis qui expire' }).locator('button:has-text("Approuver en interne")').click();
    await page.waitForURL(/\/internal\/quotes\?lang=fr$/);
    clock = new Date('2027-02-03T12:00:00Z');
    await page.locator('tr', { hasText: 'Devis qui expire' }).locator('button:has-text("Créer un brouillon de facture")').click();
    await page.waitForURL(/err=expired/);
    assert.match(await page.textContent('[role=alert]'), /expiré/);
    await shot('05-refus-expire');
    clock = new Date('2027-02-01T12:00:00Z');

    // Altered snapshot: integrity failure is refused (503) and no draft is created.
    await page.goto(`${origin}/internal/quotes?lang=fr`);
    await create('Devis altéré', '2027-03-01');
    await page.locator('tr', { hasText: 'Devis altéré' }).locator('button:has-text("Approuver en interne")').click();
    await page.waitForURL(/\/internal\/quotes\?lang=fr$/);
    const admin = await pool.connect();
    try {
      await admin.query('ALTER TABLE facturations_quotes DISABLE TRIGGER facturations_quotes_immutable');
      await admin.query("UPDATE facturations_quotes SET snapshot=jsonb_set(snapshot,'{totalCents}','1') WHERE business_id=$1 AND snapshot->'lines'->0->>'description'='Devis altéré'", [businessId]);
      await admin.query('ALTER TABLE facturations_quotes ENABLE TRIGGER facturations_quotes_immutable');
    } finally { admin.release(); }
    await page.goto(`${origin}/internal/quotes?lang=fr`);
    await page.locator('tr', { hasText: 'Devis altéré' }).locator('button:has-text("Créer un brouillon de facture")').click();
    await page.waitForURL(/err=integrity/);
    assert.match(await page.textContent('[role=alert]'), /empreinte/);
    await shot('06-refus-altere');
    assert.equal((await pool.query('SELECT count(*)::int n FROM facturations_quote_conversions WHERE business_id=$1', [businessId])).rows[0].n, 1);

    // English view and a forged POST without CSRF are refused.
    await page.goto(`${origin}/internal/quotes?lang=en`);
    assert.match(await page.textContent('h1'), /Quotes/);
    // The page CSP (default-src 'none') blocks script-initiated requests; CSRF itself is covered in tests/quotes.test.js.
    const blocked = await page.evaluate(async () => { try { await fetch('/internal/quotes?lang=en', { method: 'POST', body: 'intent=CREATE' }); return 'sent'; } catch { return 'blocked'; } });
    assert.equal(blocked, 'blocked');
    console.log('PASS: /internal/quotes browser journey (create, approve, convert to DRAFT, expired refused, altered refused, scripted request blocked by CSP)');
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
    await pool.end();
    rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error('FAIL:', error.message); process.exit(1); });
