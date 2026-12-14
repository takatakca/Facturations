'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createStaffAuthStore } = require('../src/staff-auth-store');
const { createStaffInvitationStore } = require('../src/staff-invitation-store');
const { createDraftStore } = require('../src/draft-store');
const { createDraftApprovalStore } = require('../src/draft-approval-store');
const { createIssuanceAuthorizationStore } = require('../src/issuance-authorization-store');
const { createProviderIssuanceAttemptStore } = require('../src/provider-issuance-attempt-store');
const { createProviderIssuanceExecutor } = require('../src/provider-issuance-executor');
const { createIssuedInvoiceRegistry } = require('../src/issued-invoice-registry');
const { createIssuedInvoiceDocumentStore } = require('../src/issued-invoice-document-store');
const { createIssuerProfileStore } = require('../src/issuer-profile-store');
const { createInvoiceIssuerBindingStore } = require('../src/invoice-issuer-binding-store');
const { createQualifiedInvoiceDocumentStore } = require('../src/qualified-invoice-document-store');
const {
  createDeliveryAuthorizationStore,
  DeliveryAuthorizationError,
} = require('../src/delivery-authorization-store');
const { createDeliveryAttemptStore } = require('../src/delivery-attempt-store');
const { createDeliveryExecutor } = require('../src/delivery-executor');
const {
  createDeliveryReceiptStore,
  DeliveryReceiptError,
} = require('../src/delivery-receipt-store');
const {
  createEmailProviderEvidenceStore,
  EmailProviderEvidenceError,
} = require('../src/email-provider-evidence-store');
const {
  createEmailEvidenceSummaryStore,
} = require('../src/email-evidence-summary-store');
const {
  createEmailWebhookVerifier,
} = require('../src/email-webhook-verification');
const { buildWaveIssuancePreflight } = require('../src/wave-issuance-preflight');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;

async function tenantQuery(pool, businessId, sql, params) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.business_id',$1,true)", [businessId]);
    const result = await client.query(sql, params);
    await client.query('ROLLBACK');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

test('delivery authorization binds OWNER consent to exact qualified PDF and exact recipient', {
  skip: !DATABASE,
}, async () => {
  const url = new URL(DATABASE);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
  assert.equal(process.env.WAVE_ACCESS_TOKEN, undefined);

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DATABASE });
  const businessId = 'delivery-auth-' + crypto.randomUUID();
  const password = 'synthetic-delivery-auth-password-2026!';

  const auth = createStaffAuthStore({ pool, businessId });
  const invitations = createStaffInvitationStore({ pool, businessId });
  const drafts = createDraftStore({ pool, businessId });
  const approvals = createDraftApprovalStore({ pool, businessId });
  const authorizations = createIssuanceAuthorizationStore({ pool, businessId });
  const attempts = createProviderIssuanceAttemptStore({ pool, businessId });
  const registry = createIssuedInvoiceRegistry({ pool, businessId });
  const documents = createIssuedInvoiceDocumentStore({ pool, businessId });
  const profiles = createIssuerProfileStore({ pool, businessId });
  const bindings = createInvoiceIssuerBindingStore({ pool, businessId });
  const qualifiedDocuments = createQualifiedInvoiceDocumentStore({ pool, businessId });
  const delivery = createDeliveryAuthorizationStore({ pool, businessId });
  const deliveryAttempts = createDeliveryAttemptStore({ pool, businessId });
  const deliveryReceipts = createDeliveryReceiptStore({ pool, businessId });
  const providerEvidence = createEmailProviderEvidenceStore({
    pool,
    businessId,
    providerKey: 'STAGING_EMAIL',
  });
  const evidenceSummary = createEmailEvidenceSummaryStore({ pool, businessId });

  try {
    const owner = await auth.createPendingStaff({
      email: 'owner-' + crypto.randomUUID() + '@example.test',
      password,
      role: 'OWNER',
    });
    const invitation = await invitations.issueInvitation({ staffId: owner.id });
    await invitations.redeemInvitation({ token: invitation.token, password });
    const session = await auth.authenticate({ email: owner.email, password });

    const recipient = 'recipient-' + crypto.randomUUID() + '@example.test';
    const draft = await drafts.createDraft({
      currency: 'CAD',
      customer: {
        name: 'Synthetic Delivery Customer',
        email: recipient,
        address: '123 Example Street',
      },
      invoiceDate: '2026-09-26',
      dueDate: '2026-10-26',
      notes: 'Synthetic delivery authorization test',
      lines: [{
        description: 'Synthetic service',
        quantity: 1,
        unitPriceCents: 2500,
        discountCents: 0,
        taxable: false,
      }],
      taxes: [],
    }, 'delivery_' + crypto.randomBytes(16).toString('hex'));

    await approvals.approveDraft({
      confirmation: 'APPROVE_DRAFT_ONLY',
      draftId: draft.id,
      ownerId: owner.id,
      sessionToken: session.token,
      expectedTotalCents: 2500,
      expectedCustomerEmail: recipient,
    });

    const issuanceAuthorization = await authorizations.authorize({
      confirmation: 'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
      draftId: draft.id,
      ownerId: owner.id,
      sessionToken: session.token,
      expectedTotalCents: 2500,
      expectedCustomerEmail: recipient,
      provider: 'WAVE',
    });

    const payload = buildWaveIssuancePreflight({
      businessId: 'wave-business-example',
      customerId: 'wave-customer-delivery',
      productIds: ['wave-product-delivery'],
      salesTaxes: {},
      snapshot: draft.preview,
    });

    const prepared = await attempts.prepare({
      authorizationId: issuanceAuthorization.id,
      providerPlanHash: payload.providerPlanHash,
    });
    const executor = createProviderIssuanceExecutor({
      attemptStore: attempts,
      adapter: {
        async createInvoice() {
          return {
            status: 'CONFIRMED',
            providerInvoiceId: 'wave-delivery-' + crypto.randomUUID(),
            providerInvoiceNumber: 'DELIVERY-' + crypto.randomUUID().slice(0, 8),
          };
        },
      },
    });
    const confirmed = await executor.execute({ attemptId: prepared.id, payload });
    const issued = await registry.materialize({ attemptId: confirmed.id });
    const sourceDocument = await documents.materialize({ issuedInvoiceId: issued.id });

    const profile = await profiles.createVerified({
      confirmation: 'VERIFY_ISSUER_PROFILE',
      legalName: 'Synthetic Legal Corporation',
      displayName: 'Synthetic Trade Name',
      addressLines: ['100 Example Avenue'],
      city: 'Montreal',
      region: 'QC',
      postalCode: 'H0H 0H0',
      countryCode: 'CA',
      contactEmail: 'billing@example.test',
      contactPhone: null,
      taxRegistrations: [],
      verificationMethod: 'HUMAN_DOCUMENT_REVIEW',
      verificationReference: 'synthetic-delivery-review',
      ownerId: owner.id,
      sessionToken: session.token,
    });

    const binding = await bindings.bind({
      confirmation: 'BIND_VERIFIED_ISSUER_TO_INVOICE',
      issuedInvoiceId: issued.id,
      issuerProfileId: profile.id,
      ownerId: owner.id,
      sessionToken: session.token,
    });
    const qualified = await qualifiedDocuments.materialize({ bindingId: binding.id });

    const stagingOperationKey = 'mail_' + crypto.randomBytes(32).toString('base64url');
    const providerMessageId = 'staging-message-' + crypto.randomUUID();
    const deliveredEvent = {
      providerKey: 'STAGING_EMAIL',
      eventId: 'event-delivered-' + crypto.randomUUID(),
      providerMessageId,
      eventType: 'DELIVERED',
      occurredAt: '2026-09-26T16:30:00.000Z',
      recipientEmail: recipient,
    };

    await assert.rejects(
      providerEvidence.ingestSynthetic({
        qualifiedDocumentId: qualified.id,
        operationKey: stagingOperationKey,
        event: { ...deliveredEvent, recipientEmail: 'wrong@example.test' },
      }),
      error => error instanceof EmailProviderEvidenceError &&
        error.code === 'EVIDENCE_RECIPIENT_MISMATCH' &&
        error.statusCode === 409
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_email_provider_evidence
           (business_id,qualified_document_id,qualified_document_sha256,operation_key,
            provider_key,provider_message_id,provider_event_id,event_type,occurred_at,
            recipient_email,source_mode,evidence_hash)
         VALUES ($1,$2,$3,$4,'STAGING_EMAIL',$5,$6,'DELIVERED',$7,$8,
                 'SYNTHETIC_TEST',$9)`,
        [
          businessId,
          qualified.id,
          qualified.contentSha256,
          stagingOperationKey,
          providerMessageId,
          'direct-forged-email-hash-' + crypto.randomUUID(),
          deliveredEvent.occurredAt,
          recipient,
          crypto.randomBytes(32).toString('hex'),
        ]
      ),
      error => error && error.code === '23514',
      'direct email evidence insert with forged evidence_hash must fail in PostgreSQL'
    );

    const deliveredEvidence = await providerEvidence.ingestSynthetic({
      qualifiedDocumentId: qualified.id,
      operationKey: stagingOperationKey,
      event: deliveredEvent,
    });
    assert.equal(deliveredEvidence.qualifiedDocumentId, qualified.id);
    assert.equal(deliveredEvidence.qualifiedDocumentSha256, qualified.contentSha256);
    assert.equal(deliveredEvidence.providerKey, 'STAGING_EMAIL');
    assert.equal(deliveredEvidence.providerMessageId, providerMessageId);
    assert.equal(deliveredEvidence.eventType, 'DELIVERED');
    assert.equal(deliveredEvidence.sourceMode, 'SYNTHETIC_TEST');
    assert.equal(deliveredEvidence.signedWebhookVerified, false);
    assert.equal(deliveredEvidence.realWebhookVerified, false);
    assert.match(deliveredEvidence.evidenceHash, /^[a-f0-9]{64}$/);

    const evidenceRetry = await providerEvidence.ingestSynthetic({
      qualifiedDocumentId: qualified.id,
      operationKey: stagingOperationKey,
      event: deliveredEvent,
    });
    assert.equal(evidenceRetry.id, deliveredEvidence.id);

    await assert.rejects(
      providerEvidence.ingestSynthetic({
        qualifiedDocumentId: qualified.id,
        operationKey: stagingOperationKey,
        event: { ...deliveredEvent, eventType: 'BOUNCED' },
      }),
      error => error instanceof EmailProviderEvidenceError &&
        error.code === 'EVIDENCE_EVENT_CONFLICT' &&
        error.statusCode === 409
    );

    const bouncedEvidence = await providerEvidence.ingestSynthetic({
      qualifiedDocumentId: qualified.id,
      operationKey: stagingOperationKey,
      event: {
        ...deliveredEvent,
        eventId: 'event-bounced-' + crypto.randomUUID(),
        eventType: 'BOUNCED',
        occurredAt: '2026-09-26T16:35:00.000Z',
      },
    });
    assert.equal(bouncedEvidence.eventType, 'BOUNCED');

    const evidenceRows = await providerEvidence.listByQualifiedDocument({
      qualifiedDocumentId: qualified.id,
    });
    assert.equal(evidenceRows.length, 2);
    assert.deepEqual(evidenceRows.map(row => row.eventType), ['DELIVERED', 'BOUNCED']);

    const summaries = await evidenceSummary.getByQualifiedDocument({
      qualifiedDocumentId: qualified.id,
    });
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0].providerKey, 'STAGING_EMAIL');
    assert.equal(summaries[0].providerMessageId, providerMessageId);
    assert.equal(summaries[0].eventCount, 2);
    assert.equal(summaries[0].latestEventType, 'BOUNCED');
    assert.equal(summaries[0].hasDelivered, true);
    assert.equal(summaries[0].hasBounced, true);
    assert.equal(summaries[0].hasComplaint, false);
    assert.equal(summaries[0].proofScope, 'SYNTHETIC_ONLY');
    assert.equal(summaries[0].syntheticOnly, true);
    assert.equal(summaries[0].hasSignedWebhook, false);
    assert.equal(summaries[0].lastDeliveredAt, '2026-09-26T16:30:00.000Z');
    assert.equal(summaries[0].lastBouncedAt, '2026-09-26T16:35:00.000Z');
    assert.equal(summaries[0].lastComplaintAt, null);


    const crossDraft = await drafts.createDraft({
      currency: 'CAD',
      customer: {
        name: 'Synthetic Cross-Invoice Customer',
        email: recipient,
        address: '456 Example Street',
      },
      invoiceDate: '2026-09-26',
      dueDate: '2026-10-26',
      notes: 'Synthetic cross-invoice delivery provenance test',
      lines: [{
        description: 'Synthetic cross-invoice service',
        quantity: 1,
        unitPriceCents: 2600,
        discountCents: 0,
        taxable: false,
      }],
      taxes: [],
    }, 'delivery_cross_' + crypto.randomBytes(16).toString('hex'));

    await approvals.approveDraft({
      confirmation: 'APPROVE_DRAFT_ONLY',
      draftId: crossDraft.id,
      ownerId: owner.id,
      sessionToken: session.token,
      expectedTotalCents: 2600,
      expectedCustomerEmail: recipient,
    });

    const crossIssuanceAuthorization = await authorizations.authorize({
      confirmation: 'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
      draftId: crossDraft.id,
      ownerId: owner.id,
      sessionToken: session.token,
      expectedTotalCents: 2600,
      expectedCustomerEmail: recipient,
      provider: 'WAVE',
    });

    const crossPayload = buildWaveIssuancePreflight({
      businessId: 'wave-business-example',
      customerId: 'wave-customer-delivery-cross',
      productIds: ['wave-product-delivery-cross'],
      salesTaxes: {},
      snapshot: crossDraft.preview,
    });
    const crossPrepared = await attempts.prepare({
      authorizationId: crossIssuanceAuthorization.id,
      providerPlanHash: crossPayload.providerPlanHash,
    });
    const crossExecutor = createProviderIssuanceExecutor({
      attemptStore: attempts,
      adapter: {
        async createInvoice() {
          return {
            status: 'CONFIRMED',
            providerInvoiceId: 'wave-delivery-cross-' + crypto.randomUUID(),
            providerInvoiceNumber: 'DELIVERY-CROSS-' + crypto.randomUUID().slice(0, 8),
          };
        },
      },
    });
    const crossConfirmed = await crossExecutor.execute({
      attemptId: crossPrepared.id,
      payload: crossPayload,
    });
    const crossIssued = await registry.materialize({ attemptId: crossConfirmed.id });

    const wrongProfileHash =
      (profile.profileHash[0] === 'a' ? 'b' : 'a') + profile.profileHash.slice(1);
    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_invoice_issuer_bindings
           (business_id,issued_invoice_id,issuer_profile_id,issuer_profile_hash,
            issuer_profile_version,bound_by,confirmation)
         VALUES ($1,$2,$3,$4,$5,$6,'BIND_VERIFIED_ISSUER_TO_INVOICE')`,
        [
          businessId,
          crossIssued.id,
          profile.id,
          wrongProfileHash,
          profile.version,
          owner.id,
        ]
      ),
      error => error && error.code === '23503',
      'issuer binding cannot claim profile provenance that does not match the profile row'
    );

    const crossBinding = await bindings.bind({
      confirmation: 'BIND_VERIFIED_ISSUER_TO_INVOICE',
      issuedInvoiceId: crossIssued.id,
      issuerProfileId: profile.id,
      ownerId: owner.id,
      sessionToken: session.token,
    });

    const foreignSourcePdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n', 'ascii'),
      Buffer.alloc(128, 66),
      Buffer.from('\n%%EOF\n', 'ascii'),
    ]);
    const foreignSourcePdfHash = crypto
      .createHash('sha256')
      .update(foreignSourcePdf)
      .digest('hex');

    await assert.rejects(
      tenantQuery(pool, businessId,
        `INSERT INTO facturations_qualified_invoice_documents
           (business_id,binding_id,issued_invoice_id,source_document_id,
            source_document_sha256,issuer_profile_id,issuer_profile_hash,
            issuer_profile_version,render_version,content_sha256,byte_length,pdf_bytes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          businessId,
          crossBinding.id,
          crossIssued.id,
          sourceDocument.id,
          sourceDocument.contentSha256,
          profile.id,
          profile.profileHash,
          profile.version,
          'synthetic-cross-provenance-v1',
          foreignSourcePdfHash,
          foreignSourcePdf.length,
          foreignSourcePdf,
        ]
      ),
      error => error && error.code === '23514',
      'qualified PDF cannot reuse a source document from another issued invoice'
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_authorizations
           (business_id,issued_invoice_id,qualified_document_id,qualified_document_sha256,
            expected_recipient_email,recipient_snapshot_hash,authorized_by,confirmation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'AUTHORIZE_QUALIFIED_PDF_DELIVERY')`,
        [
          businessId,
          crossIssued.id,
          qualified.id,
          qualified.contentSha256,
          recipient.toLowerCase(),
          crypto.randomBytes(32).toString('hex'),
          owner.id,
        ]
      ),
      error => error && error.code === '23503',
      'delivery authorization cannot bind a qualified PDF to another issued invoice'
    );

    const crossSourceDocument = await documents.materialize({
      issuedInvoiceId: crossIssued.id,
    });
    assert.equal(crossSourceDocument.issuedInvoiceId, crossIssued.id);

    const crossQualified = await qualifiedDocuments.materialize({
      bindingId: crossBinding.id,
    });
    assert.equal(crossQualified.issuedInvoiceId, crossIssued.id);

    const crossDeliveryAuthorized = await delivery.authorize({
      confirmation: 'AUTHORIZE_QUALIFIED_PDF_DELIVERY',
      qualifiedDocumentId: crossQualified.id,
      expectedRecipientEmail: recipient,
      ownerId: owner.id,
      sessionToken: session.token,
    });

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_attempts
           (business_id,authorization_id,issued_invoice_id,qualified_document_id,
            provider,operation_key,state,started_at,finished_at,provider_message_id)
         VALUES ($1,$2,$3,$4,'SIMULATED_EMAIL',$5,'CONFIRMED',now(),now(),$6)`,
        [
          businessId,
          crossDeliveryAuthorized.id,
          crossIssued.id,
          crossQualified.id,
          'mail_' + crypto.randomBytes(32).toString('base64url'),
          'direct-confirmed-' + crypto.randomUUID(),
        ]
      ),
      error => error && error.code === '23514',
      'delivery attempt cannot be inserted directly as CONFIRMED'
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_attempts
           (business_id,authorization_id,issued_invoice_id,qualified_document_id,
            provider,operation_key,state)
         VALUES ($1,$2,$3,$4,'SIMULATED_EMAIL',$5,'PREPARED')`,
        [
          businessId,
          crossDeliveryAuthorized.id,
          crossIssued.id,
          crossQualified.id,
          'mail_' + crypto.randomBytes(32).toString('base64url'),
        ]
      ),
      error => error && error.code === '23514',
      'direct PREPARED attempt without its append-only ledger event must fail at commit'
    );

    await assert.rejects(
      delivery.authorize({
        confirmation: 'AUTHORIZE_QUALIFIED_PDF_DELIVERY',
        qualifiedDocumentId: qualified.id,
        expectedRecipientEmail: 'wrong-recipient@example.test',
        ownerId: owner.id,
        sessionToken: session.token,
      }),
      error => error instanceof DeliveryAuthorizationError &&
        error.code === 'RECIPIENT_MISMATCH' &&
        error.statusCode === 409
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_authorizations
           (business_id,issued_invoice_id,qualified_document_id,qualified_document_sha256,
            expected_recipient_email,recipient_snapshot_hash,authorized_by,confirmation)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'AUTHORIZE_QUALIFIED_PDF_DELIVERY')`,
        [
          businessId,
          issued.id,
          qualified.id,
          qualified.contentSha256,
          recipient.toLowerCase(),
          crypto.randomBytes(32).toString('hex'),
          owner.id,
        ]
      ),
      error => error && error.code === '23514',
      'direct delivery authorization with forged recipient_snapshot_hash must fail in PostgreSQL'
    );

    const input = {
      confirmation: 'AUTHORIZE_QUALIFIED_PDF_DELIVERY',
      qualifiedDocumentId: qualified.id,
      expectedRecipientEmail: recipient.toUpperCase(),
      ownerId: owner.id,
      sessionToken: session.token,
    };
    const authorized = await delivery.authorize(input);
    assert.equal(authorized.issuedInvoiceId, issued.id);
    assert.equal(authorized.qualifiedDocumentId, qualified.id);
    assert.equal(authorized.qualifiedDocumentSha256, qualified.contentSha256);
    assert.equal(authorized.expectedRecipientEmail, recipient.toLowerCase());
    assert.match(authorized.recipientSnapshotHash, /^[a-f0-9]{64}$/);
    assert.equal(authorized.authorizedBy, owner.id);
    assert.equal(authorized.state, 'AUTHORIZED_PENDING_DELIVERY');
    assert.equal(authorized.deliveryPerformed, false);
    assert.equal(authorized.emailed, false);

    const retry = await delivery.authorize(input);
    assert.equal(retry.id, authorized.id);
    assert.equal(retry.recipientSnapshotHash, authorized.recipientSnapshotHash);

    const found = await delivery.getByQualifiedDocument({ qualifiedDocumentId: qualified.id });
    assert.equal(found.id, authorized.id);

    const deliveryAttempt = await deliveryAttempts.prepare({ authorizationId: authorized.id });
    assert.equal(deliveryAttempt.state, 'PREPARED');
    assert.equal(deliveryAttempt.provider, 'SIMULATED_EMAIL');
    assert.equal(deliveryAttempt.emailed, false);

    await assert.rejects(
      pool.query(
        `UPDATE facturations_delivery_attempts
            SET state='CONFIRMED',
                started_at=now(),
                finished_at=now(),
                provider_message_id=$3
          WHERE business_id=$1 AND id=$2`,
        [businessId, deliveryAttempt.id, 'forged-message-' + crypto.randomUUID()]
      ),
      error => error && error.code === '23514',
      'direct PREPARED to CONFIRMED transition must fail in PostgreSQL'
    );

    await assert.rejects(
      pool.query(
        `UPDATE facturations_delivery_attempts
            SET state='IN_PROGRESS',started_at=now()
          WHERE business_id=$1 AND id=$2`,
        [businessId, deliveryAttempt.id]
      ),
      error => error && error.code === '23514',
      'state transition without matching append-only event must fail at commit'
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_events
           (business_id,attempt_id,from_state,to_state,reason_code)
         VALUES ($1,$2,'PREPARED','CONFIRMED','PROVIDER_CONFIRMED')`,
        [businessId, deliveryAttempt.id]
      ),
      error => error && error.code === '23514',
      'delivery event cannot claim a state transition that did not occur'
    );

    await assert.rejects(
      deliveryReceipts.materialize({ attemptId: deliveryAttempt.id }),
      error => error instanceof DeliveryReceiptError &&
        error.code === 'CONFIRMED_DELIVERY_ATTEMPT_REQUIRED' &&
        error.statusCode === 409
    );

    const deliveryExecutor = createDeliveryExecutor({
      attemptStore: deliveryAttempts,
      adapter: {
        async sendDocument(request) {
          assert.equal(request.operationKey, deliveryAttempt.operationKey);
          assert.equal(request.provider, 'SIMULATED_EMAIL');
          assert.equal(request.authorizationId, authorized.id);
          assert.equal(request.qualifiedDocumentId, qualified.id);
          return {
            status: 'CONFIRMED',
            providerMessageId: 'simulated-message-' + crypto.randomUUID(),
          };
        },
      },
    });
    const delivered = await deliveryExecutor.execute({ attemptId: deliveryAttempt.id });
    assert.equal(delivered.state, 'CONFIRMED');
    assert.ok(delivered.providerMessageId.startsWith('simulated-message-'));
    assert.equal(delivered.emailed, true);

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_receipts
           (business_id,attempt_id,authorization_id,issued_invoice_id,qualified_document_id,
            qualified_document_sha256,expected_recipient_email,recipient_snapshot_hash,
            provider,provider_message_id,operation_key,receipt_hash,provider_confirmed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'SIMULATED_EMAIL',$9,$10,$11,$12)`,
        [
          businessId,
          delivered.id,
          authorized.id,
          issued.id,
          qualified.id,
          qualified.contentSha256,
          recipient.toLowerCase(),
          authorized.recipientSnapshotHash,
          delivered.providerMessageId,
          delivered.operationKey,
          crypto.randomBytes(32).toString('hex'),
          delivered.finishedAt,
        ]
      ),
      error => error && error.code === '23514',
      'direct delivery receipt with forged receipt_hash must fail in PostgreSQL'
    );

    const signedProviderEvidence = createEmailProviderEvidenceStore({
      pool,
      businessId,
      providerKey: 'SIMULATED_EMAIL',
    });
    const signedVerifier = createEmailWebhookVerifier({
      providerKey: 'SIMULATED_EMAIL',
      verificationScheme: 'TEST_HMAC_SHA256',
      async verifyAndParse() {
        return {
          providerKey: 'SIMULATED_EMAIL',
          eventId: 'signed-event-' + crypto.randomUUID(),
          providerMessageId: delivered.providerMessageId,
          eventType: 'COMPLAINT',
          occurredAt: '2026-09-26T16:40:00.000Z',
          recipientEmail: recipient,
        };
      },
    });
    const signedEnvelope = await signedVerifier.verify({
      headers: { 'x-test-signature': 'verified-by-test-verifier' },
      rawBody: Buffer.from('{"syntheticSignedWebhook":true}', 'utf8'),
    });
    assert.match(signedEnvelope.rawBodySha256, /^[a-f0-9]{64}$/);
    assert.equal(signedEnvelope.verificationScheme, 'TEST_HMAC_SHA256');

    await assert.rejects(
      signedProviderEvidence.ingestVerifiedWebhook({
        qualifiedDocumentId: qualified.id,
        operationKey: 'mail_' + crypto.randomBytes(32).toString('base64url'),
        verificationScheme: 'FAKE_PRODUCTION_SCHEME',
        verifiedEnvelope: signedEnvelope,
      }),
      error => error instanceof EmailProviderEvidenceError &&
        error.code === 'INVALID_VERIFIED_WEBHOOK_REQUEST'
    );

    await assert.rejects(
      signedProviderEvidence.ingestVerifiedWebhook({
        qualifiedDocumentId: qualified.id,
        operationKey: 'mail_' + crypto.randomBytes(32).toString('base64url'),
        verifiedEnvelope: { ...signedEnvelope },
      }),
      error => error instanceof EmailProviderEvidenceError &&
        error.code === 'VERIFIED_WEBHOOK_ENVELOPE_REQUIRED' &&
        error.statusCode === 403
    );

    await assert.rejects(
      signedProviderEvidence.ingestVerifiedWebhook({
        qualifiedDocumentId: qualified.id,
        operationKey: 'mail_' + crypto.randomBytes(32).toString('base64url'),
        verifiedEnvelope: signedEnvelope,
      }),
      error => error instanceof EmailProviderEvidenceError &&
        error.code === 'SIGNED_WEBHOOK_DELIVERY_BINDING_REQUIRED' &&
        error.statusCode === 409
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_email_provider_evidence
           (business_id,qualified_document_id,qualified_document_sha256,operation_key,
            provider_key,provider_message_id,provider_event_id,event_type,occurred_at,
            recipient_email,source_mode,evidence_hash,webhook_body_sha256,verification_scheme)
         VALUES ($1,$2,$3,$4,'SIMULATED_EMAIL',$5,$6,'DELIVERED',$7,$8,
                 'SIGNED_WEBHOOK',$9,$10,'TEST_HMAC_SHA256')`,
        [
          businessId,
          qualified.id,
          qualified.contentSha256,
          'mail_' + crypto.randomBytes(32).toString('base64url'),
          delivered.providerMessageId,
          'direct-signed-mismatch-' + crypto.randomUUID(),
          '2026-09-26T16:39:00.000Z',
          recipient,
          crypto.randomBytes(32).toString('hex'),
          crypto.randomBytes(32).toString('hex'),
        ]
      ),
      error => error && error.code === '23514',
      'direct signed webhook evidence must bind to the exact confirmed delivery attempt'
    );

    const signedOperationKey = delivered.operationKey;
    const signedEvidence = await signedProviderEvidence.ingestVerifiedWebhook({
      qualifiedDocumentId: qualified.id,
      operationKey: signedOperationKey,
      verifiedEnvelope: signedEnvelope,
    });
    assert.equal(signedEvidence.sourceMode, 'SIGNED_WEBHOOK');
    assert.equal(signedEvidence.signatureVerified, true);
    assert.equal(signedEvidence.signedWebhookVerified, true);
    assert.equal(signedEvidence.realWebhookVerified, false);
    assert.equal(signedEvidence.webhookBodySha256, signedEnvelope.rawBodySha256);
    assert.equal(signedEvidence.verificationScheme, 'TEST_HMAC_SHA256');
    assert.equal(signedEvidence.eventType, 'COMPLAINT');

    const signedRetry = await signedProviderEvidence.ingestVerifiedWebhook({
      qualifiedDocumentId: qualified.id,
      operationKey: signedOperationKey,
      verifiedEnvelope: signedEnvelope,
    });
    assert.equal(signedRetry.id, signedEvidence.id);

    const summariesAfterSigned = await evidenceSummary.getByQualifiedDocument({
      qualifiedDocumentId: qualified.id,
    });
    assert.equal(summariesAfterSigned.length, 2);
    const signedSummary = summariesAfterSigned.find(
      row => row.providerKey === 'SIMULATED_EMAIL'
    );
    assert.ok(signedSummary);
    assert.equal(signedSummary.eventCount, 1);
    assert.equal(signedSummary.latestEventType, 'COMPLAINT');
    assert.equal(signedSummary.hasComplaint, true);
    assert.equal(signedSummary.proofScope, 'SIGNED_WEBHOOK_PRESENT');
    assert.equal(signedSummary.syntheticOnly, false);
    assert.equal(signedSummary.hasSignedWebhook, true);

    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_delivery_receipts
           (business_id,attempt_id,authorization_id,issued_invoice_id,qualified_document_id,
            qualified_document_sha256,expected_recipient_email,recipient_snapshot_hash,
            provider,provider_message_id,operation_key,receipt_hash,provider_confirmed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          businessId,
          delivered.id,
          authorized.id,
          issued.id,
          qualified.id,
          qualified.contentSha256,
          recipient.toLowerCase(),
          authorized.recipientSnapshotHash,
          'SIMULATED_EMAIL',
          delivered.providerMessageId,
          'mail_' + crypto.randomBytes(32).toString('base64url'),
          crypto.randomBytes(32).toString('hex'),
          delivered.finishedAt,
        ]
      ),
      error => error && error.code === '23514',
      'direct delivery receipt must bind to the exact confirmed attempt operation key'
    );

    const receipt = await deliveryReceipts.materialize({ attemptId: delivered.id });
    assert.equal(receipt.attemptId, delivered.id);
    assert.equal(receipt.authorizationId, authorized.id);
    assert.equal(receipt.issuedInvoiceId, issued.id);
    assert.equal(receipt.qualifiedDocumentId, qualified.id);
    assert.equal(receipt.qualifiedDocumentSha256, qualified.contentSha256);
    assert.equal(receipt.expectedRecipientEmail, recipient.toLowerCase());
    assert.equal(receipt.recipientSnapshotHash, authorized.recipientSnapshotHash);
    assert.equal(receipt.provider, 'SIMULATED_EMAIL');
    assert.equal(receipt.providerMessageId, delivered.providerMessageId);
    assert.equal(receipt.operationKey, delivered.operationKey);
    assert.match(receipt.receiptHash, /^[a-f0-9]{64}$/);
    assert.equal(receipt.status, 'DELIVERY_CONFIRMED_SIMULATED');
    assert.equal(receipt.proofScope, 'SIMULATED_ADAPTER_ONLY');
    assert.equal(receipt.simulated, true);
    assert.equal(receipt.realEmailProven, false);

    const receiptRetry = await deliveryReceipts.materialize({ attemptId: delivered.id });
    assert.equal(receiptRetry.id, receipt.id);
    assert.equal(receiptRetry.receiptHash, receipt.receiptHash);

    const loadedReceipt = await deliveryReceipts.getByAttempt({ attemptId: delivered.id });
    assert.equal(loadedReceipt.id, receipt.id);

    const eventRows = await pool.query(
      `SELECT from_state,to_state,reason_code
         FROM facturations_delivery_events
        WHERE business_id=$1 AND attempt_id=$2
        ORDER BY id`,
      [businessId, deliveryAttempt.id]
    );
    assert.deepEqual(eventRows.rows, [
      { from_state: null, to_state: 'PREPARED', reason_code: 'OWNER_DELIVERY_AUTHORIZATION_READY' },
      { from_state: 'PREPARED', to_state: 'IN_PROGRESS', reason_code: 'ADAPTER_STARTED' },
      { from_state: 'IN_PROGRESS', to_state: 'CONFIRMED', reason_code: 'PROVIDER_CONFIRMED' },
    ]);

    const otherBusinessId = 'delivery-other-' + crypto.randomUUID();
    const foreign = createDeliveryAuthorizationStore({
      pool,
      businessId: otherBusinessId,
    });
    await assert.rejects(
      foreign.getByQualifiedDocument({ qualifiedDocumentId: qualified.id }),
      error => error instanceof DeliveryAuthorizationError &&
        error.code === 'DELIVERY_AUTHORIZATION_NOT_FOUND' &&
        error.statusCode === 404
    );
    const foreignReceipts = createDeliveryReceiptStore({
      pool,
      businessId: otherBusinessId,
    });
    await assert.rejects(
      foreignReceipts.getByAttempt({ attemptId: delivered.id }),
      error => error instanceof DeliveryReceiptError &&
        error.code === 'DELIVERY_RECEIPT_NOT_FOUND' &&
        error.statusCode === 404
    );
    const ownEvidenceSummary=await evidenceSummary.getByQualifiedDocument({
      qualifiedDocumentId:qualified.id,
    });
    assert.ok(ownEvidenceSummary.length>0);
    const foreignEvidenceSummary=createEmailEvidenceSummaryStore({
      pool,businessId:otherBusinessId,
    });
    assert.deepEqual(
      await foreignEvidenceSummary.getByQualifiedDocument({qualifiedDocumentId:qualified.id}),
      [],
      'a foreign tenant cannot read another tenant email-summary view rows'
    );

    await assert.rejects(
      pool.query(
        `UPDATE facturations_delivery_authorizations SET state=state
          WHERE business_id=$1 AND id=$2`,
        [businessId, authorized.id]
      ),
      error => error && error.code === '23514'
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_delivery_authorizations WHERE business_id=$1 AND id=$2',
        [businessId, authorized.id]
      ),
      error => error && error.code === '23514'
    );

    const sourceStates = await pool.query(
      `SELECT
        (SELECT delivery_state FROM facturations_issued_invoices
          WHERE business_id=$1 AND id=$2) AS invoice_delivery_state,
        (SELECT delivery_state FROM facturations_qualified_invoice_documents
          WHERE business_id=$1 AND id=$3) AS document_delivery_state`,
      [businessId, issued.id, qualified.id]
    );
    assert.deepEqual(sourceStates.rows, [{
      invoice_delivery_state: 'NOT_AUTHORIZED',
      document_delivery_state: 'NOT_AUTHORIZED',
    }]);

    await assert.rejects(
      pool.query(
        `UPDATE facturations_delivery_events SET reason_code=reason_code
          WHERE business_id=$1 AND attempt_id=$2`,
        [businessId, deliveryAttempt.id]
      ),
      error => error && error.code === '23514'
    );
    await assert.rejects(
      pool.query(
        `UPDATE facturations_delivery_receipts SET status=status
          WHERE business_id=$1 AND id=$2`,
        [businessId, receipt.id]
      ),
      error => error && error.code === '23514'
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_delivery_receipts WHERE business_id=$1 AND id=$2',
        [businessId, receipt.id]
      ),
      error => error && error.code === '23514'
    );
    await assert.rejects(
      pool.query(
        `UPDATE facturations_email_provider_evidence SET event_type=event_type
          WHERE business_id=$1 AND id=$2`,
        [businessId, deliveredEvidence.id]
      ),
      error => error && error.code === '23514'
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_email_provider_evidence WHERE business_id=$1 AND id=$2',
        [businessId, deliveredEvidence.id]
      ),
      error => error && error.code === '23514'
    );
  } finally {
    await pool.end();
  }
});
