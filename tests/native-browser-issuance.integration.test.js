'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
const { Pool } = require('pg');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createDraftStore } = require('../src/draft-store');
const { createDraftApprovalStore } = require('../src/draft-approval-store');
const { createIssuerProfileStore } = require('../src/issuer-profile-store');
const { createIssuanceAuthorizationStore } = require('../src/issuance-authorization-store');
const { attachBrowserIssuanceAuthorization } = require('../src/browser-owner-issuance-authorization');

test('owner issues a FACTURATIONS invoice from the browser route and downloads the archived PDF',
  { skip: !process.env.FACTURATIONS_TEST_DATABASE_URL }, async t => {
    const db = new URL(process.env.FACTURATIONS_TEST_DATABASE_URL);
    assert.ok(['localhost', '127.0.0.1'].includes(db.hostname));
    assert.equal(db.pathname, '/facturations_test');
    const pool = new Pool({ connectionString: db.toString() });
    t.after(() => pool.end());

    async function tenant() {
      const scope = { pool, businessId: randomUUID() };
      const auth = createStaffAuthStore(scope), invites = createStaffInvitationStore(scope);
      const drafts = createDraftStore(scope), approvals = createDraftApprovalStore(scope);
      const issues = createIssuanceAuthorizationStore(scope), profiles = createIssuerProfileStore(scope);
      const owner = await auth.createPendingStaff({ email: randomUUID() + '@example.test',
        password: 'fictional-password-only', role: 'OWNER' });
      const invite = await invites.issueInvitation({ staffId: owner.id });
      await invites.redeemInvitation({ token: invite.token, password: 'fictional-password-only' });
      const session = await auth.authenticate({ email: owner.email, password: 'fictional-password-only' });
      const identity = { sessionToken: session.token, ownerId: owner.id };
      return { scope, auth, drafts, approvals, issues, profiles, session, identity };
    }
    async function approvedDraft(ctx, total = 1200) {
      const draft = await ctx.drafts.createDraft({ currency: 'CAD',
        customer: { name: 'Client', email: 'client@example.test', address: 'Example' },
        invoiceDate: '2026-12-05', dueDate: '2027-01-05', notes: 'Browser native',
        lines: [{ description: 'Service', unitPriceCents: total, quantity: 1, taxable: false }], taxes: [] },
      'browser_' + randomUUID());
      await ctx.approvals.approveDraft({ ...ctx.identity, draftId: draft.id,
        expectedCustomerEmail: 'client@example.test', expectedTotalCents: total,
        confirmation: 'APPROVE_DRAFT_ONLY' });
      return draft;
    }

    const A = await tenant();
    const B = await tenant();
    const origin = 'https://billing.example.test';
    const server = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
    attachBrowserIssuanceAuthorization(server, { origin, businessId: A.scope.businessId,
      encryptionKeyHex: 'a'.repeat(64), staffAuthStore: A.auth, draftStore: A.drafts,
      approvalStore: A.approvals, authorizationStore: A.issues });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const root = 'http://127.0.0.1:' + server.address().port + '/internal/review/';
    const headers = { Cookie: '__Host-facturations-session=' + A.session.token };
    const get = (draftId, suffix = '', extra = {}) =>
      fetch(root + draftId + '/authorize-issuance' + suffix, { headers: { ...headers, ...extra } });
    const post = (draftId, suffix, body, extra = {}) => new Promise((resolve, reject) => {
      const req = http.request(root + draftId + '/authorize-issuance' + suffix, { method: 'POST', agent: false,
        headers: { ...headers, Origin: origin, Host: new URL(origin).host,
          'Content-Type': 'application/x-www-form-urlencoded', ...extra } },
      res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject); req.end(body.toString());
    });
    const hidden = html => {
      const form = new URLSearchParams();
      for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) form.set(m[1], m[2]);
      return form;
    };

    // Without a verified issuer profile the page offers no native form.
    const early = await approvedDraft(A);
    const noProfile = await (await get(early.id)).text();
    assert.ok(!noProfile.includes('/authorize-issuance/native'));

    await A.profiles.createVerified({ ...A.identity, confirmation: 'VERIFY_ISSUER_PROFILE',
      legalName: 'Fictional company', displayName: 'Fictional company', addressLines: ['100 Example'],
      city: 'Verdun', region: 'QC', postalCode: 'H0H 0H0', countryCode: 'CA', contactEmail: null,
      contactPhone: null, taxRegistrations: [], verificationMethod: 'HUMAN_DOCUMENT_REVIEW',
      verificationReference: 'fictional only' });

    const draft = await approvedDraft(A);
    const page = await (await get(draft.id)).text();
    assert.match(page, /\/authorize-issuance\/native\?lang=fr/);
    const form = hidden(page.split('/authorize-issuance/native')[1]);
    form.set('reviewed', 'yes');
    assert.equal(form.get('provider'), 'FACTURATIONS');

    // Method, auth, origin, CSRF and confirmation checks.
    assert.equal((await get(draft.id, '/native')).status, 405);
    assert.equal(await post(draft.id, '/pdf', form), 405);
    assert.equal((await get(draft.id, '/pdf')).status, 404);
    assert.equal(await post(draft.id, '/native', form, { Cookie: '' }), 401);
    assert.equal(await post(draft.id, '/native', form, { Origin: 'https://elsewhere.example.test' }), 403);
    assert.equal(await post(draft.id, '/native', new URLSearchParams({ ...Object.fromEntries(form), csrf: 'x'.repeat(43) })), 403);
    assert.equal(await post(draft.id, '/native', new URLSearchParams({ ...Object.fromEntries(form), reviewed: 'no' })), 422);
    assert.equal(await post(draft.id, '/native', new URLSearchParams({ ...Object.fromEntries(form), provider: 'WAVE' })), 422);
    assert.equal(await post(draft.id, '/native', new URLSearchParams({ ...Object.fromEntries(form), expectedTotalCents: '1' })), 409);
    const none = await pool.query('SELECT count(*) FROM facturations_native_invoice_numbers WHERE business_id=$1', [A.scope.businessId]);
    assert.equal(Number(none.rows[0].count), 0);

    // Concurrent identical submissions issue exactly one invoice.
    assert.deepEqual(await Promise.all([post(draft.id, '/native', form), post(draft.id, '/native', form)]), [303, 303]);
    assert.equal(await post(draft.id, '/native', form), 303);
    const numbers = await pool.query('SELECT invoice_number FROM facturations_native_invoice_numbers WHERE business_id=$1', [A.scope.businessId]);
    assert.deepEqual(numbers.rows.map(r => r.invoice_number), ['FAC-1']);

    const issuedPage = await (await get(draft.id)).text();
    assert.match(issuedPage, /FACTURE ÉMISE/);
    assert.match(issuedPage, /FAC-1/);
    assert.ok(!issuedPage.includes('/authorize-issuance/native?'));
    const response = await get(draft.id, '/pdf');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.match(response.headers.get('content-disposition'), /FAC-1\.pdf/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    const digest = createHash('sha256').update(bytes).digest('hex');
    assert.ok(issuedPage.includes(digest));

    // A draft already authorized for WAVE cannot be issued natively.
    const waveDraft = await approvedDraft(A);
    await A.issues.authorize({ ...A.identity, draftId: waveDraft.id, confirmation: 'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
      expectedTotalCents: 1200, expectedCustomerEmail: 'client@example.test', provider: 'WAVE' });
    const profile = await A.issues.getIssuerForReview();
    await assert.rejects(A.issues.issueNative({ ...A.identity, draftId: waveDraft.id, confirmation: 'ISSUE_NATIVE_INVOICE',
      provider: 'FACTURATIONS', expectedTotalCents: 1200, expectedCustomerEmail: 'client@example.test',
      issuerProfileId: profile.id }), e => e.code === 'ALREADY_AUTHORIZED' && e.statusCode === 409);

    // Another tenant's owner session is refused.
    const foreign = await fetch(root + draft.id + '/authorize-issuance/pdf',
      { headers: { Cookie: '__Host-facturations-session=' + B.session.token } });
    assert.equal(foreign.status, 401);

    // Revoked session is refused.
    await A.auth.revokeSession(A.session.token);
    assert.equal((await get(draft.id, '/pdf')).status, 401);
  });
