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
const {
  createIssuedInvoiceRegistry,
  IssuedInvoiceRegistryError,
} = require('../src/issued-invoice-registry');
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

async function provisionOwner({ auth, invitations, password }) {
  const owner = await auth.createPendingStaff({
    email: 'owner-' + crypto.randomUUID() + '@example.test',
    password,
    role: 'OWNER',
  });
  const invitation = await invitations.issueInvitation({ staffId: owner.id });
  await invitations.redeemInvitation({ token: invitation.token, password });
  const session = await auth.authenticate({ email: owner.email, password });
  return { owner, session };
}

async function authorizedDraft({ drafts, approvals, authorizations, owner, session, suffix }) {
  const email = 'customer-' + suffix + '-' + crypto.randomUUID() + '@example.test';
  const draft = await drafts.createDraft({
    currency: 'CAD',
    customer: { name: 'Synthetic ' + suffix, email, address: 'Example only' },
    invoiceDate: '2026-09-25',
    dueDate: '2026-10-25',
    notes: 'Issued registry test only',
    lines: [{
      description: 'Synthetic service',
      quantity: 2,
      unitPriceCents: 1500,
      discountCents: 0,
      taxable: false,
    }],
    taxes: [],
  }, 'issued_' + crypto.randomBytes(16).toString('hex'));

  await approvals.approveDraft({
    confirmation: 'APPROVE_DRAFT_ONLY',
    draftId: draft.id,
    ownerId: owner.id,
    sessionToken: session.token,
    expectedTotalCents: 3000,
    expectedCustomerEmail: email,
  });

  const authorization = await authorizations.authorize({
    confirmation: 'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
    draftId: draft.id,
    ownerId: owner.id,
    sessionToken: session.token,
    expectedTotalCents: 3000,
    expectedCustomerEmail: email,
    provider: 'WAVE',
  });

  const payload = buildWaveIssuancePreflight({
    businessId: 'wave-business-example',
    customerId: 'wave-customer-' + suffix,
    productIds: ['wave-product-' + suffix],
    salesTaxes: {},
    snapshot: draft.preview,
  });
  return { draft, authorization, payload };
}

test('local issued registry materializes only confirmed provider results and remains immutable', {
  skip: !DATABASE,
}, async () => {
  const url = new URL(DATABASE);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  assert.equal(process.env.FACTURATIONS_DATABASE_URL, undefined);
  assert.equal(process.env.WAVE_ACCESS_TOKEN, undefined);

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DATABASE });
  const businessId = 'issued-registry-' + crypto.randomUUID();
  const password = 'synthetic-issued-registry-password-2026!';
  const auth = createStaffAuthStore({ pool, businessId });
  const invitations = createStaffInvitationStore({ pool, businessId });
  const drafts = createDraftStore({ pool, businessId });
  const approvals = createDraftApprovalStore({ pool, businessId });
  const authorizations = createIssuanceAuthorizationStore({ pool, businessId });
  const attempts = createProviderIssuanceAttemptStore({ pool, businessId });
  const registry = createIssuedInvoiceRegistry({ pool, businessId });

  try {
    const { owner, session } = await provisionOwner({ auth, invitations, password });

    const confirmedFixture = await authorizedDraft({
      drafts, approvals, authorizations, owner, session, suffix: 'confirmed',
    });
    const prepared = await attempts.prepare({
      authorizationId: confirmedFixture.authorization.id,
      providerPlanHash: confirmedFixture.payload.providerPlanHash,
    });
    const executor = createProviderIssuanceExecutor({
      attemptStore: attempts,
      adapter: {
        async createInvoice() {
          return {
            status: 'CONFIRMED',
            providerInvoiceId: 'wave-issued-' + crypto.randomUUID(),
            providerInvoiceNumber: 'SYNTHETIC-' + crypto.randomUUID().slice(0, 8),
          };
        },
      },
    });
    const confirmed = await executor.execute({
      attemptId: prepared.id,
      payload: confirmedFixture.payload,
    });

    const issued = await registry.materialize({ attemptId: confirmed.id });
    assert.equal(issued.attemptId, confirmed.id);
    assert.equal(issued.authorizationId, confirmedFixture.authorization.id);
    assert.equal(issued.draftId, confirmedFixture.draft.id);
    assert.equal(issued.providerInvoiceId, confirmed.providerInvoiceId);
    assert.equal(issued.officialInvoiceNumber, confirmed.providerInvoiceNumber);
    assert.equal(issued.status, 'ISSUED_CONFIRMED');
    assert.equal(issued.deliveryState, 'NOT_AUTHORIZED');
    assert.equal(issued.issued, true);
    assert.equal(issued.providerConfirmed, true);
    assert.equal(issued.deliveryAuthorized, false);
    assert.equal(issued.emailed, false);

    const repeated = await registry.materialize({ attemptId: confirmed.id });
    assert.equal(repeated.id, issued.id, 'materialization is idempotent');

    const found = await registry.getByAttempt({ attemptId: confirmed.id });
    assert.equal(found.id, issued.id);

    const guardFixture = await authorizedDraft({
      drafts, approvals, authorizations, owner, session, suffix: 'provenance-guard',
    });
    const guardPrepared = await attempts.prepare({
      authorizationId: guardFixture.authorization.id,
      providerPlanHash: guardFixture.payload.providerPlanHash,
    });
    const guardExecutor = createProviderIssuanceExecutor({
      attemptStore: attempts,
      adapter: {
        async createInvoice() {
          return {
            status: 'CONFIRMED',
            providerInvoiceId: 'wave-guard-' + crypto.randomUUID(),
            providerInvoiceNumber: 'GUARD-' + crypto.randomUUID().slice(0, 8),
          };
        },
      },
    });
    const guardConfirmed = await guardExecutor.execute({
      attemptId: guardPrepared.id,
      payload: guardFixture.payload,
    });

    const provenanceRows = await pool.query(
      `SELECT t.authorization_id,t.draft_id,t.id AS attempt_id,t.provider,
              t.provider_invoice_id,t.provider_invoice_number,t.finished_at,
              a.request_hash,d.snapshot
         FROM facturations_provider_issuance_attempts t
         JOIN facturations_issuance_authorizations a
           ON a.business_id=t.business_id AND a.id=t.authorization_id
         JOIN invoice_drafts d
           ON d.business_id=t.business_id AND d.id=t.draft_id
        WHERE t.business_id=$1 AND t.id=$2`,
      [businessId, guardConfirmed.id]
    );
    assert.equal(provenanceRows.rows.length, 1);
    const provenance = provenanceRows.rows[0];

    async function insertDirectIssued(overrides = {}) {
      const row = { ...provenance, ...overrides };
      return tenantQuery(pool, businessId,
        `INSERT INTO facturations_issued_invoices
           (business_id,authorization_id,draft_id,attempt_id,provider,
            provider_invoice_id,official_invoice_number,request_hash,
            issued_snapshot,provider_confirmed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
        [
          businessId,
          row.authorization_id,
          row.draft_id,
          row.attempt_id,
          row.provider,
          row.provider_invoice_id,
          row.provider_invoice_number,
          row.request_hash,
          JSON.stringify(row.snapshot),
          row.finished_at,
        ]
      );
    }

    await assert.rejects(
      insertDirectIssued({
        authorization_id: confirmedFixture.authorization.id,
      }),
      error => error && error.code === '23514',
      'issued invoice cannot cross-bind another authorization'
    );

    await assert.rejects(
      insertDirectIssued({
        provider_invoice_id: 'forged-provider-' + crypto.randomUUID(),
      }),
      error => error && error.code === '23514',
      'issued invoice provider ID must match the confirmed provider attempt'
    );

    await assert.rejects(
      insertDirectIssued({
        provider_invoice_number: 'FORGED-' + crypto.randomUUID().slice(0, 8),
      }),
      error => error && error.code === '23514',
      'official invoice number must match the confirmed provider attempt'
    );

    await assert.rejects(
      insertDirectIssued({
        request_hash: crypto.randomBytes(32).toString('hex'),
      }),
      error => error && error.code === '23514',
      'issued invoice request hash must match the immutable draft'
    );

    await assert.rejects(
      insertDirectIssued({
        snapshot: { tampered: true },
      }),
      error => error && error.code === '23514',
      'issued invoice snapshot must equal the immutable draft snapshot'
    );

    await assert.rejects(
      insertDirectIssued({
        finished_at: new Date(new Date(provenance.finished_at).getTime() + 1000),
      }),
      error => error && error.code === '23514',
      'issued invoice provider confirmation time must match the confirmed attempt'
    );

    const pendingFixture = await authorizedDraft({
      drafts, approvals, authorizations, owner, session, suffix: 'pending',
    });
    const pending = await attempts.prepare({
      authorizationId: pendingFixture.authorization.id,
      providerPlanHash: pendingFixture.payload.providerPlanHash,
    });
    await assert.rejects(
      registry.materialize({ attemptId: pending.id }),
      error => error instanceof IssuedInvoiceRegistryError &&
        error.code === 'PROVIDER_CONFIRMATION_REQUIRED' &&
        error.statusCode === 409
    );

    const mismatchA = await authorizedDraft({
      drafts, approvals, authorizations, owner, session, suffix: 'mismatch-a',
    });
    const mismatchB = await authorizedDraft({
      drafts, approvals, authorizations, owner, session, suffix: 'mismatch-b',
    });
    await assert.rejects(
      pool.query(
        `INSERT INTO facturations_provider_issuance_attempts
           (business_id,authorization_id,draft_id,provider,operation_key,state)
         VALUES ($1,$2,$3,'WAVE',$4,'PREPARED')`,
        [
          businessId,
          mismatchA.authorization.id,
          mismatchB.draft.id,
          'wave_' + crypto.randomBytes(32).toString('base64url'),
        ]
      ),
      error => error && error.code === '23503',
      'provider attempt cannot cross-bind an authorization and another draft'
    );

    const foreign = createIssuedInvoiceRegistry({
      pool,
      businessId: 'other-business-' + crypto.randomUUID(),
    });
    await assert.rejects(
      foreign.materialize({ attemptId: confirmed.id }),
      error => error instanceof IssuedInvoiceRegistryError &&
        error.code === 'ATTEMPT_NOT_FOUND' &&
        error.statusCode === 404
    );

    await assert.rejects(
      pool.query(
        `UPDATE facturations_issued_invoices SET delivery_state='NOT_AUTHORIZED'
          WHERE business_id=$1 AND id=$2`,
        [businessId, issued.id]
      ),
      error => error && error.code === '23514'
    );
    await assert.rejects(
      pool.query(
        'DELETE FROM facturations_issued_invoices WHERE business_id=$1 AND id=$2',
        [businessId, issued.id]
      ),
      error => error && error.code === '23514'
    );

    const [draftRows, authRows, issuedRows] = await Promise.all([
      pool.query(
        'SELECT status FROM invoice_drafts WHERE business_id=$1 AND id=$2',
        [businessId, confirmedFixture.draft.id]
      ),
      pool.query(
        'SELECT state FROM facturations_issuance_authorizations WHERE business_id=$1 AND id=$2',
        [businessId, confirmedFixture.authorization.id]
      ),
      pool.query(
        'SELECT count(*)::integer AS n FROM facturations_issued_invoices WHERE business_id=$1',
        [businessId]
      ),
    ]);
    assert.deepEqual(draftRows.rows, [{ status: 'DRAFT' }]);
    assert.deepEqual(authRows.rows, [{ state: 'AUTHORIZED_PENDING_PROVIDER' }]);
    assert.deepEqual(issuedRows.rows, [{ n: 1 }]);
  } finally {
    await pool.end();
  }
});
