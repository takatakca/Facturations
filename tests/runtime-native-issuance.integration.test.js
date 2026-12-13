'use strict';

// Option C (owner decision 2026-12-06, migration 051): native issuance must
// work under the least-privilege runtime role. The 041/042/043 guard
// functions run SECURITY DEFINER, so the SELECT ... FOR KEY SHARE inside
// them no longer requires UPDATE on the append-only tables.
// Provisioning (staff, draft, approval, authorization, issuer profile)
// still uses the owner pool: the runtime role has no INSERT on the TOTP
// table and cannot provision staff. The issuance itself — the part that
// failed with 42501 — runs entirely on the runtime pool.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createDeliveryAuthorizationStore } = require('../src/delivery-authorization-store');
const { createDeliveryAttemptStore } = require('../src/delivery-attempt-store');
const { Pool } = require('pg');
const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createDraftStore } = require('../src/draft-store');
const { createDraftApprovalStore } = require('../src/draft-approval-store');
const { createIssuanceAuthorizationStore } = require('../src/issuance-authorization-store');
const { createIssuerProfileStore } = require('../src/issuer-profile-store');

const OWNER_DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const RUNTIME_DATABASE = process.env.FACTURATIONS_RUNTIME_DATABASE_URL;
const GUARDS = [
  'facturations_validate_issued_invoice_provenance',
  'facturations_validate_issued_invoice_document_integrity',
  'facturations_validate_qualified_document_integrity',
];

test('runtime role issues a FACTURATIONS invoice end to end (option C)', {
  skip: !OWNER_DATABASE || !RUNTIME_DATABASE,
}, async (t) => {
  for (const raw of [OWNER_DATABASE, RUNTIME_DATABASE]) {
    const url = new URL(raw);
    assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
    assert.equal(url.pathname, '/facturations_test');
  }
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
  const runtimeRole = new URL(RUNTIME_DATABASE).username;

  const ownerPool = new Pool({ connectionString: OWNER_DATABASE });
  const runtimePool = new Pool({ connectionString: RUNTIME_DATABASE });
  const businessId = 'runtime-native-' + crypto.randomUUID();
  const password = 'synthetic-runtime-password-2026!';
  try {
    // Guards are SECURITY DEFINER, owned by the migrator (never the runtime
    // role), and not executable directly by the runtime role.
    const guards = await ownerPool.query(
      `SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef,
              has_function_privilege($1, 'public.' || p.proname || '()', 'EXECUTE') AS runtime_execute
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = ANY ($2)
        ORDER BY p.proname`,
      [runtimeRole, GUARDS]);
    assert.deepEqual(guards.rows.map(row => row.proname), [...GUARDS].sort());
    for (const row of guards.rows) {
      assert.equal(row.prosecdef, true, row.proname + ' must be SECURITY DEFINER');
      assert.notEqual(row.owner, runtimeRole, row.proname + ' must not be owned by the runtime role');
      assert.equal(row.runtime_execute, false, row.proname + ' must not be executable by the runtime role');
    }

    // Provision under the owner role.
    const auth = createStaffAuthStore({ pool: ownerPool, businessId });
    const invitations = createStaffInvitationStore({ pool: ownerPool, businessId });
    const drafts = createDraftStore({ pool: ownerPool, businessId });
    const approvals = createDraftApprovalStore({ pool: ownerPool, businessId });
    const ownerIssues = createIssuanceAuthorizationStore({ pool: ownerPool, businessId });
    const profiles = createIssuerProfileStore({ pool: ownerPool, businessId });
    const owner = await auth.createPendingStaff({
      email: 'runtime-owner-' + crypto.randomUUID() + '@example.test',
      password, role: 'OWNER',
    });
    const invitation = await invitations.issueInvitation({ staffId: owner.id });
    await invitations.redeemInvitation({ token: invitation.token, password });
    const session = await auth.authenticate({ email: owner.email, password });
    const identity = { ownerId: owner.id, sessionToken: session.token };
    const email = 'runtime-client-' + crypto.randomUUID() + '@example.test';
    const draft = await drafts.createDraft({
      currency: 'CAD',
      customer: { name: 'Synthetic Runtime Customer', email, address: '123 Example Street' },
      invoiceDate: '2026-09-26',
      dueDate: '2026-10-26',
      notes: 'Synthetic runtime issuance test',
      lines: [{
        description: 'Synthetic service',
        quantity: 1, unitPriceCents: 100000, discountCents: 0, taxable: true,
      }],
      taxes: [
        { code: 'TPS', label: 'TPS', rateMilliPercent: 5000 },
        { code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 },
      ],
    }, 'runtime_' + crypto.randomBytes(16).toString('hex'));
    await approvals.approveDraft({
      confirmation: 'APPROVE_DRAFT_ONLY',
      draftId: draft.id, ownerId: owner.id, sessionToken: session.token,
      expectedTotalCents: draft.preview.totalCents, expectedCustomerEmail: email,
    });
    const profile = await profiles.createVerified({
      confirmation: 'VERIFY_ISSUER_PROFILE',
      legalName: 'Synthetic Legal Corporation runtime',
      displayName: 'Synthetic Trade runtime',
      addressLines: ['100 Example Avenue', 'Suite 1'],
      city: 'Montreal', region: 'QC', postalCode: 'H0H 0H0', countryCode: 'CA',
      contactEmail: 'issuer-runtime@example.test', contactPhone: '+1 514 555 0100',
      taxRegistrations: [
        { scheme: 'GST', registrationNumber: 'SYNTHETIC-GST-RUNTIME' },
        { scheme: 'QST', registrationNumber: 'SYNTHETIC-QST-RUNTIME' },
      ],
      verificationMethod: 'HUMAN_DOCUMENT_REVIEW',
      verificationReference: 'synthetic-runtime-review',
      ownerId: owner.id, sessionToken: session.token,
    });

    // Issue entirely under the runtime role: authorization, attempt, number,
    // issued invoice, archived PDF, issuer binding and qualified PDF.
    const runtimeIssues = createIssuanceAuthorizationStore({ pool: runtimePool, businessId });
    const issued = await runtimeIssues.issueNative({
      ...identity, draftId: draft.id, confirmation: 'ISSUE_NATIVE_INVOICE',
      provider: 'FACTURATIONS', expectedTotalCents: draft.preview.totalCents,
      expectedCustomerEmail: email, issuerProfileId: profile.id,
    });
    assert.equal(issued.issued, true);
    assert.equal(issued.officialInvoiceNumber, 'FAC-1');
    assert.match(issued.qualifiedDocumentSha256, /^[a-f0-9]{64}$/);

    const stored = await ownerPool.query(
      `SELECT i.provider, i.provider_invoice_id, i.official_invoice_number,
              t.provider AS attempt_provider, t.provider_invoice_id AS attempt_provider_invoice_id
         FROM facturations_issued_invoices i
         JOIN facturations_provider_issuance_attempts t
           ON t.business_id = i.business_id AND t.id = i.attempt_id
        WHERE i.business_id = $1 AND i.draft_id = $2`,
      [businessId, draft.id]);
    assert.equal(stored.rows.length, 1);
    const row = stored.rows[0];
    assert.equal(row.provider, 'FACTURATIONS');
    assert.equal(row.attempt_provider, 'FACTURATIONS');
    assert.equal(row.official_invoice_number, 'FAC-1');
    assert.match(row.provider_invoice_id, /^facturations-[a-f0-9-]{36}$/);
    assert.equal(row.attempt_provider_invoice_id, row.provider_invoice_id);

    // Replay under the runtime role returns the same invoice, no new number.
    const again = await runtimeIssues.issueNative({
      ...identity, draftId: draft.id, confirmation: 'ISSUE_NATIVE_INVOICE',
      provider: 'FACTURATIONS', expectedTotalCents: draft.preview.totalCents,
      expectedCustomerEmail: email, issuerProfileId: profile.id,
    });
    assert.equal(again.officialInvoiceNumber, 'FAC-1');
    assert.equal(again.qualifiedDocumentId, issued.qualifiedDocumentId);
    assert.equal(again.qualifiedDocumentSha256, issued.qualifiedDocumentSha256);
    const numbers = await ownerPool.query(
      'SELECT count(*) FROM facturations_native_invoice_numbers WHERE business_id=$1',
      [businessId]);
    assert.equal(Number(numbers.rows[0].count), 1);

    // The archived qualified PDF is readable by the owner under the runtime role.
    const pdf = await runtimeIssues.getQualifiedPdf({
      draftId: draft.id, ownerId: owner.id, sessionToken: session.token,
    });
    assert.equal(pdf.officialInvoiceNumber, 'FAC-1');
    assert.equal(pdf.contentSha256, issued.qualifiedDocumentSha256);
    assert.equal(pdf.pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    // #182: characterize both known privilege failures until the separate
    // delivery guard decision. Replace the denials with positive runtime
    // checks when reviewed. This is NOT a successful SMTP delivery test.
    await t.test('SMTP blocked before transport: 044 and 034 roll back independently', async () => {
      const scope = { pool: runtimePool, businessId, provider: 'SMTP' };
      const consents = createDeliveryAuthorizationStore(scope);
      const input = { ...identity, qualifiedDocumentId: pdf.id, expectedRecipientEmail: email,
        confirmation: 'SEND_ARCHIVED_PDF_SMTP' };
      const lockDenied = guard => error => error.code === '42501' &&
        error.where?.includes(guard + '()') && error.where.includes('FOR KEY SHARE');

      // No transport is constructed, even if a privilege unexpectedly changes.
      await assert.rejects(consents.authorize({ ...input, expectedRecipientEmail: 'other@example.test' }),
        { code: 'RECIPIENT_MISMATCH' });
      await assert.rejects(consents.authorize(input),
        lockDenied('facturations_validate_delivery_authorization_hash'));
      await assert.rejects(consents.getByQualifiedDocument({ qualifiedDocumentId: pdf.id }),
        { code: 'DELIVERY_AUTHORIZATION_NOT_FOUND' });

      // Seed only the missing synthetic prerequisite in the isolated fixture
      // so a failure at the first guard cannot hide a failure at the second.
      const seeded = await createDeliveryAuthorizationStore({ ...scope, pool: ownerPool }).authorize(input);
      assert.equal(seeded.emailed, false);
      await assert.rejects(createDeliveryAttemptStore(scope).prepare({ authorizationId: seeded.id }),
        lockDenied('facturations_validate_delivery_attempt_lineage'));
      const after = await ownerPool.query(
        'SELECT id FROM facturations_delivery_attempts WHERE business_id=$1', [businessId]);
      assert.equal(after.rowCount, 0);
    });
  } finally {
    await runtimePool.end();
    await ownerPool.end();
  }
});
