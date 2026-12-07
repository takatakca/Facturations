'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createDraftStore } = require('../src/draft-store');
const { createDraftApprovalStore } = require('../src/draft-approval-store');
const { createIssuanceAuthorizationStore } = require('../src/issuance-authorization-store');
const { createIssuerProfileStore } = require('../src/issuer-profile-store');
const { createIssuedInvoiceDocumentStore } = require('../src/issued-invoice-document-store');
const {
  createNativeInvoiceIssuance,
  NativeInvoiceIssuanceError,
} = require('../src/native-invoice-issuance');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

async function provisionOwner({ auth, invitations, password }) {
  const owner = await auth.createPendingStaff({
    email: 'native-owner-' + crypto.randomUUID() + '@example.test',
    password,
    role: 'OWNER',
  });
  const invitation = await invitations.issueInvitation({ staffId: owner.id });
  await invitations.redeemInvitation({ token: invitation.token, password });
  const session = await auth.authenticate({ email: owner.email, password });
  return { owner, session };
}

async function authorizedDraft({ drafts, approvals, authorizations, owner, session, provider, suffix }) {
  const email = 'native-' + suffix + '-' + crypto.randomUUID() + '@example.test';
  const draft = await drafts.createDraft({
    currency: 'CAD',
    customer: { name: 'Synthetic Customer ' + suffix, email, address: '123 Example Street' },
    invoiceDate: '2026-09-26',
    dueDate: '2026-10-26',
    notes: 'Synthetic native issuance test',
    lines: [{
      description: 'Synthetic service ' + suffix,
      quantity: 2, unitPriceCents: 100000, discountCents: 0, taxable: true,
    }],
    taxes: [
      { code: 'TPS', label: 'TPS', rateMilliPercent: 5000 },
      { code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 },
    ],
  }, 'native_' + crypto.randomBytes(16).toString('hex'));
  await approvals.approveDraft({
    confirmation: 'APPROVE_DRAFT_ONLY',
    draftId: draft.id, ownerId: owner.id, sessionToken: session.token,
    expectedTotalCents: draft.preview.totalCents, expectedCustomerEmail: email,
  });
  return authorizations.authorize({
    confirmation: 'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
    draftId: draft.id, ownerId: owner.id, sessionToken: session.token,
    expectedTotalCents: draft.preview.totalCents, expectedCustomerEmail: email,
    provider,
  });
}

function stores(pool, businessId) {
  return {
    auth: createStaffAuthStore({ pool, businessId }),
    invitations: createStaffInvitationStore({ pool, businessId }),
    drafts: createDraftStore({ pool, businessId }),
    approvals: createDraftApprovalStore({ pool, businessId }),
    authorizations: createIssuanceAuthorizationStore({ pool, businessId }),
    profiles: createIssuerProfileStore({ pool, businessId }),
    issuance: createNativeInvoiceIssuance({ pool, businessId }),
  };
}

test('native issuance: gapless per-business numbers, atomic, idempotent, PDF archived', {
  skip: !DATABASE,
}, async () => {
  const url = new URL(DATABASE);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
  assert.equal(process.env.WAVE_ACCESS_TOKEN, undefined);

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DATABASE });
  const password = 'synthetic-native-password-2026!';
  const businessA = 'native-a-' + crypto.randomUUID();
  const businessB = 'native-b-' + crypto.randomUUID();
  const A = stores(pool, businessA);
  const B = stores(pool, businessB);

  try {
    const a = await provisionOwner({ auth: A.auth, invitations: A.invitations, password });
    const b = await provisionOwner({ auth: B.auth, invitations: B.invitations, password });
    const mk = (S, who, provider, suffix) => authorizedDraft({
      drafts: S.drafts, approvals: S.approvals, authorizations: S.authorizations,
      owner: who.owner, session: who.session, provider, suffix,
    });

    // Wave authorization is refused by native issuance; nothing is written.
    const waveAuth = await mk(A, a, 'WAVE', 'wave');
    await assert.rejects(A.issuance.issue({ authorizationId: waveAuth.id }),
      (e) => e instanceof NativeInvoiceIssuanceError && e.code === 'PROVIDER_MISMATCH');

    // Unknown authorization and malformed input.
    await assert.rejects(A.issuance.issue({ authorizationId: crypto.randomUUID() }),
      (e) => e.code === 'AUTHORIZATION_NOT_FOUND');
    await assert.rejects(A.issuance.issue({ authorizationId: 'x', extra: 1 }),
      (e) => e.code === 'INVALID_NATIVE_ISSUANCE_REQUEST');

    // First native invoice: FAC-1, TPS 5 % and TVQ 9,975 % on 2 000,00 $.
    const first = await mk(A, a, 'FACTURATIONS', 'one');
    const one = await A.issuance.issue({ authorizationId: first.id });
    assert.equal(one.officialInvoiceNumber, 'FAC-1');
    assert.equal(one.replayed, false);
    assert.equal(one.emailed, false);
    assert.equal(one.paymentTaken, false);
    assert.equal(one.deliveryAuthorized, false);
    const snap = await pool.query(
      'SELECT issued_snapshot FROM facturations_issued_invoices WHERE business_id=$1 AND id=$2',
      [businessA, one.issuedInvoiceId]);
    assert.equal(snap.rows[0].issued_snapshot.totalCents, 229950);
    const taxes = Object.fromEntries(
      snap.rows[0].issued_snapshot.taxes.map((t) => [t.code, t.amountCents]));
    assert.equal(taxes.TPS, 10000);
    assert.equal(taxes.TVQ, 19950);

    // Replay returns the same invoice, number and document; no second number is consumed.
    const replay = await A.issuance.issue({ authorizationId: first.id });
    assert.equal(replay.replayed, true);
    assert.equal(replay.issuedInvoiceId, one.issuedInvoiceId);
    assert.equal(replay.officialInvoiceNumber, 'FAC-1');
    assert.equal(replay.documentSha256, one.documentSha256);

    // The archived official PDF is the stored, hash-verified byte stream.
    const documents = createIssuedInvoiceDocumentStore({ pool, businessId: businessA });
    const stored = await documents.getByIssuedInvoice({ issuedInvoiceId: one.issuedInvoiceId });
    assert.equal(stored.contentSha256, one.documentSha256);
    assert.equal(stored.pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    // Concurrent issuance of the same authorization yields exactly one invoice.
    const second = await mk(A, a, 'FACTURATIONS', 'two');
    const results = await Promise.allSettled([
      A.issuance.issue({ authorizationId: second.id }),
      A.issuance.issue({ authorizationId: second.id }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    assert.ok(fulfilled.length >= 1);
    for (const r of fulfilled) assert.equal(r.officialInvoiceNumber, 'FAC-2');
    const rejectedCodes = results.filter((r) => r.status === 'rejected').map((r) => r.reason.code || r.reason.name);
    for (const code of rejectedCodes) assert.ok(code, 'rejection must be a typed conflict');

    // Concurrent distinct authorizations: unique, consecutive numbers, no gap.
    const [t3, t4, t5] = await Promise.all([
      mk(A, a, 'FACTURATIONS', 'three'), mk(A, a, 'FACTURATIONS', 'four'), mk(A, a, 'FACTURATIONS', 'five'),
    ]);
    const batch = await Promise.all([t3, t4, t5].map((x) => A.issuance.issue({ authorizationId: x.id })));
    assert.deepEqual(batch.map((r) => r.officialInvoiceNumber).sort(), ['FAC-3', 'FAC-4', 'FAC-5']);

    // Per-business numbering: another business starts again at FAC-1.
    const otherAuth = await mk(B, b, 'FACTURATIONS', 'other');
    const other = await B.issuance.issue({ authorizationId: otherAuth.id });
    assert.equal(other.officialInvoiceNumber, 'FAC-1');
    // Cross-business: A cannot issue B's authorization.
    await assert.rejects(A.issuance.issue({ authorizationId: otherAuth.id }),
      (e) => e.code === 'AUTHORIZATION_NOT_FOUND');

    // Atomicity: a failing renderer leaves no invoice or number (attempt stays resumable) and burns no number.
    const failing = createNativeInvoiceIssuance({
      pool, businessId: businessA,
      renderer: async () => { throw Object.assign(new Error('x'), { code: 'PDF_RENDER_FAILED' }); },
    });
    const sixth = await mk(A, a, 'FACTURATIONS', 'six');
    await assert.rejects(failing.issue({ authorizationId: sixth.id }),
      (e) => e.code === 'PDF_RENDER_FAILED');
    const leftovers = await pool.query(
      `SELECT (SELECT count(*) FROM facturations_provider_issuance_attempts WHERE business_id=$1 AND authorization_id=$2) AS attempts,
              (SELECT count(*) FROM facturations_issued_invoices WHERE business_id=$1 AND authorization_id=$2) AS invoices`,
      [businessA, sixth.id]);
    assert.equal(Number(leftovers.rows[0].attempts), 1);
    const burnt = await pool.query(
      `SELECT count(*) FROM facturations_native_invoice_numbers n JOIN facturations_provider_issuance_attempts t
         ON t.business_id=n.business_id AND t.id=n.attempt_id WHERE t.business_id=$1 AND t.authorization_id=$2`,
      [businessA, sixth.id]);
    assert.equal(Number(burnt.rows[0].count), 0);
    assert.equal(Number(leftovers.rows[0].invoices), 0);
    const afterFailure = await A.issuance.issue({ authorizationId: sixth.id });
    assert.equal(afterFailure.officialInvoiceNumber, 'FAC-6');

    // Ledger is append-only and bound to its attempt.
    await assert.rejects(pool.query(
      'UPDATE facturations_native_invoice_numbers SET invoice_number=$2 WHERE business_id=$1',
      [businessA, 'FAC-99']), /immutable/);
    await assert.rejects(pool.query(
      'DELETE FROM facturations_native_invoice_numbers WHERE business_id=$1', [businessA]), /immutable/);
    const seq = await pool.query(
      'SELECT sequence_number FROM facturations_native_invoice_numbers WHERE business_id=$1 ORDER BY sequence_number',
      [businessA]);
    assert.deepEqual(seq.rows.map((r) => Number(r.sequence_number)), [1, 2, 3, 4, 5, 6]);

    // The database refuses a FACTURATIONS invoice whose number was not allocated to its attempt.
    await assert.rejects(pool.query(
      `INSERT INTO facturations_native_invoice_numbers (business_id,attempt_id)
       SELECT business_id,id FROM facturations_provider_issuance_attempts
        WHERE business_id=$1 LIMIT 1`, [businessA]), /in-progress native attempt|duplicate key/);

    // Verified issuer profile + qualified PDF, repeatable without a new number.
    const profile = await A.profiles.createVerified({
      confirmation: 'VERIFY_ISSUER_PROFILE',
      legalName: 'Synthetic Legal Corporation native',
      displayName: 'Synthetic Trade native',
      addressLines: ['100 Example Avenue', 'Suite 1'],
      city: 'Montreal', region: 'QC', postalCode: 'H0H 0H0', countryCode: 'CA',
      contactEmail: 'issuer-native@example.test', contactPhone: '+1 514 555 0100',
      taxRegistrations: [
        { scheme: 'GST', registrationNumber: 'SYNTHETIC-GST-NATIVE' },
        { scheme: 'QST', registrationNumber: 'SYNTHETIC-QST-NATIVE' },
      ],
      verificationMethod: 'HUMAN_DOCUMENT_REVIEW',
      verificationReference: 'synthetic-native-review',
      ownerId: a.owner.id, sessionToken: a.session.token,
    });
    const seventh = await mk(A, a, 'FACTURATIONS', 'seven');
    const archiveInput = {
      authorizationId: seventh.id,
      confirmation: 'BIND_VERIFIED_ISSUER_TO_INVOICE',
      issuerProfileId: profile.id,
      ownerId: a.owner.id,
      sessionToken: a.session.token,
    };
    const archived = await A.issuance.issueAndArchive(archiveInput);
    assert.equal(archived.officialInvoiceNumber, 'FAC-7');
    assert.match(archived.qualifiedDocumentSha256, /^[a-f0-9]{64}$/);
    const again = await A.issuance.issueAndArchive(archiveInput);
    assert.equal(again.officialInvoiceNumber, 'FAC-7');
    assert.equal(again.qualifiedDocumentId, archived.qualifiedDocumentId);
    assert.equal(again.qualifiedDocumentSha256, archived.qualifiedDocumentSha256);
    const count = await pool.query(
      'SELECT count(*) FROM facturations_native_invoice_numbers WHERE business_id=$1', [businessA]);
    assert.equal(Number(count.rows[0].count), 7);
    await assert.rejects(A.issuance.issueAndArchive({ ...archiveInput, sessionToken: 'x'.repeat(43) }),
      (e) => e.code === 'OWNER_AUTH_REQUIRED');
  } finally {
    await pool.end();
  }
});
