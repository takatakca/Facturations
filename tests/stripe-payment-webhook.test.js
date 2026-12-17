'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');

const {
  StripeWebhookError,
  verifyStripeWebhook,
  stripeEventToPaymentEvidence,
  stripeEventToReversal,
  stripeEventScope,
} = require('../src/stripe-payment-webhook');
const { attachStripePaymentWebhook } = require('../src/stripe-payment-webhook-route');
const { loadConfig } = require('../src/config');

const {createStaffAuthStore}=require('../src/staff-auth-store');
const {createStaffInvitationStore}=require('../src/staff-invitation-store');
const {createDraftStore}=require('../src/draft-store');
const {createDraftApprovalStore}=require('../src/draft-approval-store');
const {createIssuanceAuthorizationStore}=require('../src/issuance-authorization-store');
const {createProviderIssuanceAttemptStore}=require('../src/provider-issuance-attempt-store');
const {createProviderIssuanceExecutor}=require('../src/provider-issuance-executor');
const {createIssuedInvoiceRegistry}=require('../src/issued-invoice-registry');
const {createPaymentEvidenceStore}=require('../src/payment-evidence-store');
const {createPaymentSummaryStore}=require('../src/payment-summary-store');
const {buildWaveIssuancePreflight}=require('../src/wave-issuance-preflight');

const DATABASE = process.env.FACTURATIONS_TEST_DATABASE_URL;
const SECRET = 'whsec_' + 'test0nly'.repeat(5); // Fictional endpoint secret.
const BUSINESS = 'stripe-webhook-business';
const INVOICE = '22222222-2222-4222-8222-222222222222';

function sign(body, { secret = SECRET, timestamp = Math.floor(Date.now() / 1000) } = {}) {
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

function sessionEvent(overrides = {}, session = {}) {
  return {
    id: 'evt_' + crypto.randomBytes(12).toString('hex'),
    object: 'event',
    type: 'checkout.session.completed',
    livemode: true,
    created: Math.floor(Date.now() / 1000),
    data: { object: {
      object: 'checkout.session', id: 'cs_test_123456', mode: 'payment', payment_status: 'paid',
      currency: 'cad', amount_total: 15522, payment_intent: 'pi_' + crypto.randomBytes(12).toString('hex'),
      metadata: { facturations_business_id: BUSINESS, facturations_issued_invoice_id: INVOICE },
      ...session,
    } },
    ...overrides,
  };
}

function refundEvent(refund = {}, overrides = {}) {
  return {
    id: 'evt_' + crypto.randomBytes(12).toString('hex'),
    object: 'event',
    type: 'refund.created',
    livemode: true,
    created: Math.floor(Date.now() / 1000),
    data: { object: { object: 'refund', id: 're_testrefund0001', amount: 5000, currency: 'cad', status: 'succeeded',
      payment_intent: 'pi_knownpayment01', created: 1790000000, ...refund } },
    ...overrides,
  };
}

test('refunds: succeeded Stripe refunds map to stable REFUND_ISSUED evidence', () => {
  const created = stripeEventToReversal(refundEvent());
  const updated = stripeEventToReversal(refundEvent({}, { type: 'refund.updated' }));
  assert.equal(created.relevant, true);
  assert.equal(created.paymentIntent, 'pi_knownpayment01');
  assert.deepEqual(created.event, {
    providerKey: 'STRIPE', eventId: 're_testrefund0001', providerTransactionId: 're_testrefund0001',
    relatedProviderTransactionId: 'pi_knownpayment01', eventType: 'REFUND_ISSUED', amountCents: 5000,
    currency: 'CAD', occurredAt: new Date(1790000000 * 1000).toISOString(),
  });
  assert.deepEqual(updated.event, created.event, 'refund.created and refund.updated are the same evidence');
  assert.equal(stripeEventToReversal(refundEvent({ status: 'pending' })).relevant, false);
  const failed = stripeEventToReversal(refundEvent({ status: 'failed' }, { type: 'refund.updated' }));
  assert.equal(failed.kind, 'REFUND_REVERSED');
  assert.equal(failed.event.eventType, 'PAYMENT_RECEIVED', 'a failed refund is an offsetting entry');
  assert.equal(failed.event.providerTransactionId, 're_testrefund0001:reversed');
  assert.equal(failed.requiresTransactionId, 're_testrefund0001');
  assert.equal(stripeEventToReversal(refundEvent({ status: 'requires_action' })).relevant, false);
  assert.equal(stripeEventToReversal(refundEvent({ payment_intent: null })).relevant, false);
  assert.equal(stripeEventToReversal(refundEvent({}, { type: 'charge.refunded' })).relevant, false);
  for (const refund of [{ currency: 'usd' }, { amount: 0 }, { id: 'nope' }, { created: null }]) {
    assert.throws(() => stripeEventToReversal(refundEvent(refund)), StripeWebhookError);
  }
  const dispute = (type) => ({ id: 'evt_dispute000001', type, livemode: true, created: 1790000100,
    data: { object: { object: 'dispute', id: 'dp_testdispute01', amount: 15522, currency: 'cad', payment_intent: 'pi_knownpayment01', created: 1790000050 } } });
  const withdrawn = stripeEventToReversal(dispute('charge.dispute.funds_withdrawn'));
  assert.deepEqual([withdrawn.kind, withdrawn.event.eventType, withdrawn.event.providerTransactionId, withdrawn.event.relatedProviderTransactionId],
    ['DISPUTE_WITHDRAWN', 'REFUND_ISSUED', 'dp_testdispute01:withdrawn', 'pi_knownpayment01']);
  const reinstated = stripeEventToReversal(dispute('charge.dispute.funds_reinstated'));
  assert.deepEqual([reinstated.kind, reinstated.event.eventType, reinstated.requiresTransactionId],
    ['DISPUTE_REINSTATED', 'PAYMENT_RECEIVED', 'dp_testdispute01:withdrawn']);
  assert.equal(stripeEventToReversal(dispute('charge.dispute.created')).relevant, false);
});

test('only live-mode events of the platform account itself are accepted', () => {
  assert.deepEqual(stripeEventScope({ livemode: true }), { accepted: true });
  assert.equal(stripeEventScope({ livemode: true, account: 'acct_client123456' }).reason, 'CONNECTED_ACCOUNT_EVENT');
  assert.equal(stripeEventScope({ livemode: false }).reason, 'TEST_MODE_EVENT');
  assert.equal(stripeEventScope({}).reason, 'TEST_MODE_EVENT');
  assert.deepEqual(stripeEventScope({ livemode: false }, { allowTestMode: true }), { accepted: true });
  assert.equal(stripeEventScope({ livemode: false, account: 'acct_client123456' }, { allowTestMode: true }).reason, 'CONNECTED_ACCOUNT_EVENT');
});

test('Stripe signature verification is exact, time-bounded and constant-time', () => {
  const body = JSON.stringify(sessionEvent());
  const raw = Buffer.from(body);
  const ok = verifyStripeWebhook({ rawBody: raw, signatureHeader: sign(body), secret: SECRET });
  assert.equal(ok.verificationScheme, 'STRIPE_SIGNATURE_V1');
  assert.match(ok.rawBodySha256, /^[a-f0-9]{64}$/);
  assert.equal(ok.event.type, 'checkout.session.completed');

  const code = expected => error => error instanceof StripeWebhookError && error.code === expected;
  assert.throws(() => verifyStripeWebhook({ rawBody: raw, signatureHeader: sign(body, { secret: 'whsec_' + 'other000'.repeat(5) }), secret: SECRET }),
    code('STRIPE_SIGNATURE_VERIFICATION_FAILED'));
  assert.throws(() => verifyStripeWebhook({ rawBody: Buffer.from(body.replace('15522', '1')), signatureHeader: sign(body), secret: SECRET }),
    code('STRIPE_SIGNATURE_VERIFICATION_FAILED'));
  assert.throws(() => verifyStripeWebhook({ rawBody: raw, signatureHeader: sign(body, { timestamp: Math.floor(Date.now() / 1000) - 301 }), secret: SECRET }),
    code('STRIPE_SIGNATURE_TIMESTAMP_OUT_OF_TOLERANCE'));
  assert.throws(() => verifyStripeWebhook({ rawBody: raw, signatureHeader: sign(body, { timestamp: Math.floor(Date.now() / 1000) + 301 }), secret: SECRET }),
    code('STRIPE_SIGNATURE_TIMESTAMP_OUT_OF_TOLERANCE'));
  for (const header of [undefined, '', 'v1=abc', 't=123', 't=abc,v1=' + 'a'.repeat(64), 'garbage']) {
    assert.throws(() => verifyStripeWebhook({ rawBody: raw, signatureHeader: header, secret: SECRET }),
      code('INVALID_STRIPE_SIGNATURE_HEADER'));
  }
  const multi = `${sign(body)},v1=${'0'.repeat(64)}`;
  assert.ok(verifyStripeWebhook({ rawBody: raw, signatureHeader: multi, secret: SECRET }));
  assert.throws(() => verifyStripeWebhook({ rawBody: raw, signatureHeader: sign(body), secret: 'not-a-secret' }),
    code('STRIPE_WEBHOOK_NOT_CONFIGURED'));
  const notJson = 'not json';
  assert.throws(() => verifyStripeWebhook({ rawBody: Buffer.from(notJson), signatureHeader: sign(notJson), secret: SECRET }),
    code('INVALID_WEBHOOK_JSON'));
});

test('only paid Checkout Sessions for this business and an exact invoice become evidence', () => {
  const mapped = stripeEventToPaymentEvidence(sessionEvent(), { businessId: BUSINESS });
  assert.equal(mapped.relevant, true);
  assert.equal(mapped.issuedInvoiceId, INVOICE);
  assert.equal(mapped.event.providerKey, 'STRIPE');
  assert.equal(mapped.event.eventType, 'PAYMENT_RECEIVED');
  assert.equal(mapped.event.amountCents, 15522);
  assert.equal(mapped.event.currency, 'CAD');
  assert.match(mapped.event.providerTransactionId, /^pi_/);

  assert.equal(stripeEventToPaymentEvidence(sessionEvent({ type: 'invoice.paid' }), { businessId: BUSINESS }).relevant, false);
  assert.equal(stripeEventToPaymentEvidence(sessionEvent({}, { payment_status: 'unpaid' }), { businessId: BUSINESS }).relevant, false);
  assert.equal(stripeEventToPaymentEvidence(sessionEvent({}, { metadata: { facturations_business_id: 'other', facturations_issued_invoice_id: INVOICE } }), { businessId: BUSINESS }).reason, 'OTHER_BUSINESS');
  assert.equal(stripeEventToPaymentEvidence(sessionEvent({}, { metadata: {} }), { businessId: BUSINESS }).relevant, false);
  assert.equal(stripeEventToPaymentEvidence(sessionEvent({ type: 'checkout.session.async_payment_succeeded' }), { businessId: BUSINESS }).relevant, true);
  for (const session of [
    { currency: 'usd' }, { amount_total: 0 }, { payment_intent: null },
    { metadata: { facturations_business_id: BUSINESS, facturations_issued_invoice_id: 'nope' } },
  ]) {
    assert.throws(() => stripeEventToPaymentEvidence(sessionEvent({}, session), { businessId: BUSINESS }), StripeWebhookError);
  }
});

test('config: Stripe webhook secret must be a whsec_ secret with a dedicated database', () => {
  const base = { NODE_ENV: 'development', FACTURATIONS_DATABASE_URL: 'postgresql://x@127.0.0.1/facturations_test', WAVE_BUSINESS_ID: 'b' };
  assert.equal(loadConfig({ ...base, FACTURATIONS_STRIPE_WEBHOOK_SECRET: SECRET }).stripeWebhookSecret, SECRET);
  assert.equal(loadConfig(base).stripeWebhookSecret, '');
  assert.throws(() => loadConfig({ ...base, FACTURATIONS_STRIPE_WEBHOOK_SECRET: 'sk_live_wrong' }), /whsec_/);
  assert.throws(() => loadConfig({ NODE_ENV: 'development', FACTURATIONS_STRIPE_WEBHOOK_SECRET: SECRET }), /dedicated database/);
});

async function withWebhookServer(evidenceStore, run) {
  const server = http.createServer((request, response) => { response.writeHead(404); response.end(); });
  attachStripePaymentWebhook(server, { secret: SECRET, businessId: BUSINESS, evidenceStore });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run('http://127.0.0.1:' + server.address().port + '/webhooks/stripe/payments');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('webhook route: verifies before parsing, records relevant events, never echoes provider data', async () => {
  const calls = [];
  const store = { providerKey: 'STRIPE', async hasEvidenceForTransaction() { return false; }, async recordPendingStripeReversal(r) { (globalThis.__pending ||= []).push(r); }, async listPendingStripeReversals() { return []; }, async findIssuedInvoiceByPaymentTransaction(pi) { return pi === 'pi_knownpayment01' ? INVOICE : null; }, async ingestVerifiedStripe(input) { calls.push(input); return { id: 'x' }; } };
  await withWebhookServer(store, async (url) => {
    const event = sessionEvent();
    const body = JSON.stringify(event);
    const ok = await fetch(url, { method: 'POST', body, headers: { 'Stripe-Signature': sign(body), 'Content-Type': 'application/json' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { received: true, recorded: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].issuedInvoiceId, INVOICE);
    assert.equal(calls[0].verificationScheme, 'STRIPE_SIGNATURE_V1');
    assert.equal(calls[0].rawBodySha256, crypto.createHash('sha256').update(body).digest('hex'));

    const forged = await fetch(url, { method: 'POST', body, headers: { 'Stripe-Signature': sign(body, { secret: 'whsec_' + 'forged00'.repeat(5) }) } });
    assert.equal(forged.status, 400);
    assert.deepEqual(await forged.json(), { error: 'STRIPE_SIGNATURE_VERIFICATION_FAILED' });
    assert.equal((await fetch(url, { method: 'POST', body })).status, 400);
    assert.equal((await fetch(url)).status, 405);
    assert.equal((await fetch(url + '?x=1', { method: 'POST', body, headers: { 'Stripe-Signature': sign(body) } })).status, 422);

    const refundBody = JSON.stringify(refundEvent());
    const refunded = await fetch(url, { method: 'POST', body: refundBody, headers: { 'Stripe-Signature': sign(refundBody) } });
    assert.deepEqual(await refunded.json(), { received: true, recorded: true });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].issuedInvoiceId, INVOICE);
    assert.equal(calls[1].event.eventType, 'REFUND_ISSUED');
    const foreignBody = JSON.stringify(refundEvent({ payment_intent: 'pi_subscription01' }));
    const foreign = await fetch(url, { method: 'POST', body: foreignBody, headers: { 'Stripe-Signature': sign(foreignBody) } });
    assert.deepEqual(await foreign.json(), { received: true, recorded: false, pending: true }, 'refund of an unknown payment is kept, not applied');
    for (const scoped of [sessionEvent({ account: 'acct_client123456' }), sessionEvent({ livemode: false })]) {
      const scopedBody = JSON.stringify(scoped);
      const res = await fetch(url, { method: 'POST', body: scopedBody, headers: { 'Stripe-Signature': sign(scopedBody) } });
      assert.deepEqual(await res.json(), { received: true, recorded: false }, 'connected-account and test-mode events never record');
    }
    assert.equal(calls.length, 2);
    calls.pop();

    const ignoredBody = JSON.stringify(sessionEvent({ type: 'customer.created' }));
    const ignored = await fetch(url, { method: 'POST', body: ignoredBody, headers: { 'Stripe-Signature': sign(ignoredBody) } });
    assert.deepEqual(await ignored.json(), { received: true, recorded: false });
    assert.equal(calls.length, 1);
  });

  const failing = { providerKey: 'STRIPE', async hasEvidenceForTransaction() { return false; }, async recordPendingStripeReversal(r) { (globalThis.__pending ||= []).push(r); }, async listPendingStripeReversals() { return []; }, async findIssuedInvoiceByPaymentTransaction() { return null; }, async ingestVerifiedStripe() { const e = new Error('ISSUED_INVOICE_NOT_FOUND'); e.name = 'PaymentEvidenceError'; e.code = 'ISSUED_INVOICE_NOT_FOUND'; e.statusCode = 404; throw e; } };
  await withWebhookServer(failing, async (url) => {
    const body = JSON.stringify(sessionEvent());
    const response = await fetch(url, { method: 'POST', body, headers: { 'Stripe-Signature': sign(body) } });
    assert.equal(response.status, 404);
  });
  const broken = { providerKey: 'STRIPE', async hasEvidenceForTransaction() { return false; }, async recordPendingStripeReversal(r) { (globalThis.__pending ||= []).push(r); }, async listPendingStripeReversals() { return []; }, async findIssuedInvoiceByPaymentTransaction() { return null; }, async ingestVerifiedStripe() { throw new Error('db host detail'); } };
  await withWebhookServer(broken, async (url) => {
    const body = JSON.stringify(sessionEvent());
    const response = await fetch(url, { method: 'POST', body, headers: { 'Stripe-Signature': sign(body) } });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'STORAGE_UNAVAILABLE' });
  });
  assert.throws(() => attachStripePaymentWebhook(http.createServer(() => {}), {
    secret: SECRET, businessId: BUSINESS, evidenceStore: { providerKey: 'SYNTHETIC_PROCESSOR', async hasEvidenceForTransaction() { return false; }, async recordPendingStripeReversal(r) { (globalThis.__pending ||= []).push(r); }, async listPendingStripeReversals() { return []; }, async findIssuedInvoiceByPaymentTransaction() { return null; }, async ingestVerifiedStripe() {} },
  }), TypeError);
});

async function createIssuedInvoice({pool,businessId}){
  const password='synthetic-payment-password-2026!';
  const auth=createStaffAuthStore({pool,businessId});
  const invitations=createStaffInvitationStore({pool,businessId});
  const drafts=createDraftStore({pool,businessId});
  const approvals=createDraftApprovalStore({pool,businessId});
  const authorizations=createIssuanceAuthorizationStore({pool,businessId});
  const attempts=createProviderIssuanceAttemptStore({pool,businessId});
  const registry=createIssuedInvoiceRegistry({pool,businessId});

  const owner=await auth.createPendingStaff({
    email:'payment-owner-'+crypto.randomUUID()+'@example.test',
    password,
    role:'OWNER',
  });
  const invitation=await invitations.issueInvitation({staffId:owner.id});
  await invitations.redeemInvitation({token:invitation.token,password});
  const session=await auth.authenticate({email:owner.email,password});
  const customerEmail='payment-client-'+crypto.randomUUID()+'@example.test';

  const draft=await drafts.createDraft({
    currency:'CAD',
    customer:{name:'Synthetic Payment Customer',email:customerEmail,address:'123 Example Street'},
    invoiceDate:'2026-09-26',
    dueDate:'2026-10-26',
    notes:'Synthetic payment evidence fixture',
    lines:[{description:'Synthetic service',quantity:1,unitPriceCents:10000,discountCents:0,taxable:false}],
    taxes:[],
  },'payment_'+crypto.randomBytes(16).toString('hex'));

  await approvals.approveDraft({
    confirmation:'APPROVE_DRAFT_ONLY',
    draftId:draft.id,
    ownerId:owner.id,
    sessionToken:session.token,
    expectedTotalCents:10000,
    expectedCustomerEmail:customerEmail,
  });

  const authorization=await authorizations.authorize({
    confirmation:'AUTHORIZE_ISSUANCE_PENDING_PROVIDER',
    draftId:draft.id,
    ownerId:owner.id,
    sessionToken:session.token,
    expectedTotalCents:10000,
    expectedCustomerEmail:customerEmail,
    provider:'WAVE',
  });

  const payload=buildWaveIssuancePreflight({
    businessId:'wave-business-payment',
    customerId:'wave-customer-payment',
    productIds:['wave-product-payment'],
    salesTaxes:{},
    snapshot:draft.preview,
  });
  const prepared=await attempts.prepare({
    authorizationId:authorization.id,
    providerPlanHash:payload.providerPlanHash,
  });
  const executor=createProviderIssuanceExecutor({
    attemptStore:attempts,
    adapter:{async createInvoice(){
      return {
        status:'CONFIRMED',
        providerInvoiceId:'wave-payment-'+crypto.randomUUID(),
        providerInvoiceNumber:'PAY-'+crypto.randomUUID().slice(0,8),
      };
    }},
  });
  const confirmed=await executor.execute({attemptId:prepared.id,payload});
  return registry.materialize({attemptId:confirmed.id});
}


test('disposable PostgreSQL: Stripe-signed payment becomes VERIFIED evidence end-to-end', { skip: !DATABASE }, async () => {
  const url = new URL(DATABASE);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.equal(url.pathname, '/facturations_test');
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DATABASE });
  const businessId = 'stripe-verified-' + crypto.randomUUID();
  try {
    const issued = await createIssuedInvoice({ pool, businessId });
    const stripeStore = createPaymentEvidenceStore({ pool, businessId, providerKey: 'STRIPE' });
    const summaries = createPaymentSummaryStore({ pool, businessId });
    const server = http.createServer((request, response) => { response.writeHead(404); response.end(); });
    attachStripePaymentWebhook(server, { secret: SECRET, businessId, evidenceStore: stripeStore });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/webhooks/stripe/payments';
    const post = (body) => fetch(endpoint, { method: 'POST', body, headers: { 'Stripe-Signature': sign(body) } });
    try {
      const paymentIntent = 'pi_' + crypto.randomBytes(12).toString('hex');
      const event = sessionEvent({}, { amount_total: 10000, payment_intent: paymentIntent,
        metadata: { facturations_business_id: businessId, facturations_issued_invoice_id: issued.id } });
      const body = JSON.stringify(event);
      assert.equal((await post(body)).status, 200);
      const summary = await summaries.getByIssuedInvoice({ issuedInvoiceId: issued.id });
      assert.equal(summary.financialState, 'PAID');
      assert.equal(summary.proofScope, 'VERIFIED_PROVIDER_PRESENT');
      assert.equal(summary.externallyVerified, true);
      assert.equal(summary.balanceCents, 0);

      // Stripe retries the same event: idempotent, still one payment.
      assert.equal((await post(body)).status, 200);
      assert.equal((await summaries.getByIssuedInvoice({ issuedInvoiceId: issued.id })).paidCents, 10000);

      // A different event reusing the same PaymentIntent is refused.
      const reuse = JSON.stringify(sessionEvent({}, { amount_total: 10000, payment_intent: paymentIntent,
        metadata: { facturations_business_id: businessId, facturations_issued_invoice_id: issued.id } }));
      assert.equal((await post(reuse)).status, 409);

      // Unknown invoice -> 404 so Stripe retries and an operator notices.
      const missing = JSON.stringify(sessionEvent({}, {
        metadata: { facturations_business_id: businessId, facturations_issued_invoice_id: crypto.randomUUID() } }));
      assert.equal((await post(missing)).status, 404);

      // Refunds: partial, replay via refund.updated, full, then foreign PI ignored.
      const partialRefund = JSON.stringify(refundEvent({ id: 're_partial000001', amount: 4000, payment_intent: paymentIntent }));
      assert.equal((await post(partialRefund)).status, 200);
      let afterRefund = await summaries.getByIssuedInvoice({ issuedInvoiceId: issued.id });
      assert.equal(afterRefund.refundedCents, 4000);
      assert.equal(afterRefund.balanceCents, 4000);
      assert.notEqual(afterRefund.financialState, 'PAID');
      assert.equal((await post(JSON.stringify(refundEvent({ id: 're_partial000001', amount: 4000, payment_intent: paymentIntent }, { type: 'refund.updated' })))).status, 200);
      assert.equal((await summaries.getByIssuedInvoice({ issuedInvoiceId: issued.id })).refundedCents, 4000, 'refund.updated is idempotent');
      assert.equal((await post(JSON.stringify(refundEvent({ id: 're_rest00000001', amount: 6000, payment_intent: paymentIntent })))).status, 200);
      afterRefund = await summaries.getByIssuedInvoice({ issuedInvoiceId: issued.id });
      assert.equal(afterRefund.financialState, 'FULLY_REFUNDED');
      assert.equal(afterRefund.proofScope, 'VERIFIED_PROVIDER_PRESENT');
      const foreignRefund = await post(JSON.stringify(refundEvent({ id: 're_foreign00001', payment_intent: 'pi_notfacturations1' })));
      assert.equal(foreignRefund.status, 200);
      assert.deepEqual(await foreignRefund.json(), { received: true, recorded: false, pending: true });

      // Second invoice: refund + dispute arrive BEFORE the payment, then the payment.
      const issued2 = await createIssuedInvoice({ pool, businessId });
      const pi2 = 'pi_' + crypto.randomBytes(12).toString('hex');
      const early = await post(JSON.stringify(refundEvent({ id: 're_early0000001', amount: 3000, payment_intent: pi2 })));
      assert.deepEqual(await early.json(), { received: true, recorded: false, pending: true });
      const failedEarly = await post(JSON.stringify(refundEvent({ id: 're_early0000001', amount: 3000, status: 'failed', payment_intent: pi2 }, { type: 'refund.failed' })));
      assert.deepEqual(await failedEarly.json(), { received: true, recorded: false, pending: true });
      assert.equal((await post(JSON.stringify(sessionEvent({}, { amount_total: 10000, payment_intent: pi2,
        metadata: { facturations_business_id: businessId, facturations_issued_invoice_id: issued2.id } })))).status, 200);
      let s2 = await summaries.getByIssuedInvoice({ issuedInvoiceId: issued2.id });
      assert.equal(s2.paidCents, 13000, 'payment 10000 + offset of the failed refund 3000');
      assert.equal(s2.refundedCents, 3000, 'pending refund applied once the payment arrived');
      assert.equal(s2.financialState, 'PAID', 'a refund that later failed leaves the invoice paid');
      const dispute = (type) => JSON.stringify({ id: 'evt_' + crypto.randomBytes(8).toString('hex'), type, livemode: true, created: Math.floor(Date.now() / 1000),
        data: { object: { object: 'dispute', id: 'dp_dispute000001', amount: 10000, currency: 'cad', payment_intent: pi2, created: 1790000200 } } });
      assert.equal((await post(dispute('charge.dispute.funds_withdrawn'))).status, 200);
      s2 = await summaries.getByIssuedInvoice({ issuedInvoiceId: issued2.id });
      assert.notEqual(s2.financialState, 'PAID', 'a chargeback means the money is gone');
      assert.equal(s2.balanceCents, 10000);
      assert.equal((await post(dispute('charge.dispute.funds_reinstated'))).status, 200);
      assert.equal((await post(dispute('charge.dispute.funds_reinstated'))).status, 200);
      s2 = await summaries.getByIssuedInvoice({ issuedInvoiceId: issued2.id });
      assert.equal(s2.financialState, 'PAID', 'a won dispute restores the payment, once');
      assert.equal(s2.balanceCents, 0);
      await assert.rejects(pool.query(`DELETE FROM facturations_stripe_pending_reversals WHERE business_id=$1`, [businessId]), /append only/);

      const stored = await pool.query(
        `SELECT source_mode, provider_key, verification_scheme, webhook_body_sha256
           FROM facturations_payment_evidence WHERE business_id=$1 AND issued_invoice_id=$2`, [businessId, issued.id]);
      assert.deepEqual(stored.rows.map(r => [r.source_mode, r.provider_key, r.verification_scheme]),
        Array(3).fill(['VERIFIED_PROVIDER_WEBHOOK', 'STRIPE', 'STRIPE_SIGNATURE_V1']));
      assert.ok(stored.rows.some(r => r.webhook_body_sha256 === crypto.createHash('sha256').update(body).digest('hex')));

      // Database refuses verified rows without Stripe provenance and synthetic rows with provenance.
      await assert.rejects(pool.query(
        `UPDATE facturations_payment_evidence SET verification_scheme='X' WHERE business_id=$1`, [businessId]));
      const syntheticStore = createPaymentEvidenceStore({ pool, businessId, providerKey: 'SYNTHETIC_PROCESSOR' });
      await assert.rejects(syntheticStore.ingestVerifiedStripe({ issuedInvoiceId: issued.id, event: {}, rawBodySha256: 'a'.repeat(64), verificationScheme: 'STRIPE_SIGNATURE_V1' }),
        error => error.code === 'PAYMENT_PROVIDER_KEY_MISMATCH');
      await assert.rejects(pool.query(
        `INSERT INTO facturations_payment_evidence (business_id,issued_invoice_id,provider_key,provider_event_id,provider_transaction_id,event_type,amount_cents,currency,occurred_at,source_mode,evidence_hash,webhook_body_sha256,verification_scheme)
         VALUES ($1,$2,'SYNTHETIC_PROCESSOR','evt-x','txn-x','PAYMENT_RECEIVED',1,'CAD',now(),'VERIFIED_PROVIDER_WEBHOOK',$3,$3,'STRIPE_SIGNATURE_V1')`,
        [businessId, issued.id, 'b'.repeat(64)]), error => error.code === '23514');
      await assert.rejects(pool.query(
        `INSERT INTO facturations_payment_evidence (business_id,issued_invoice_id,provider_key,provider_event_id,provider_transaction_id,event_type,amount_cents,currency,occurred_at,source_mode,evidence_hash,webhook_body_sha256,verification_scheme)
         VALUES ($1,$2,'SYNTHETIC_PROCESSOR','evt-y','txn-y','PAYMENT_RECEIVED',1,'CAD',now(),'SYNTHETIC_TEST',$3,$3,'STRIPE_SIGNATURE_V1')`,
        [businessId, issued.id, 'c'.repeat(64)]), error => error.code === '23514');

      // A mixed summary still says VERIFIED_PROVIDER_PRESENT. It must never price a live session.
      const lookup = { issuedInvoiceId: issued.id };
      const verified = await summaries.getForLiveCheckout(lookup);
      assert.equal(verified.issuedInvoiceId, issued.id);
      await syntheticStore.ingestSynthetic({ ...lookup, event: {
        providerKey: 'SYNTHETIC_PROCESSOR', eventId: 'evt-' + crypto.randomUUID(),
        providerTransactionId: 'txn-' + crypto.randomUUID(), eventType: 'PAYMENT_RECEIVED',
        amountCents: 1, currency: 'CAD', occurredAt: '2026-09-26T16:00:00.000Z',
      } });
      const mixed = await summaries.getByIssuedInvoice(lookup);
      assert.equal(mixed.proofScope, 'VERIFIED_PROVIDER_PRESENT');
      assert.equal(mixed.balanceCents, verified.balanceCents - 1);
      await assert.rejects(summaries.getForLiveCheckout(lookup),
        error => error.code === 'PAYMENT_SUMMARY_NOT_FOUND');
      assert.equal((await summaries.getForLiveCheckout({ issuedInvoiceId: issued2.id })).issuedInvoiceId, issued2.id);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    await pool.end();
  }
});



test('live Checkout query fails closed on incomplete Stripe provenance without changing ordinary reports', async () => {
  const issuedInvoiceId = crypto.randomUUID();
  const businessId = 'stripe-provenance-' + crypto.randomUUID();
  const calls = [];
  const transactions = [];
  const client = {
    async query(sql, params) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        transactions.push(sql);
        return { rows: [] };
      }
      if (sql.includes("set_config('app.business_id'")) {
        assert.deepEqual(params, [businessId]);
        transactions.push('tenant');
        return { rows: [{ business_id: businessId }] };
      }
      calls.push({ sql, params });
      // A matching incomplete-provenance row is excluded by the live-only
      // NOT EXISTS guard. Ordinary reporting keeps its unfiltered projection.
      return sql.includes('NOT EXISTS') ? { rows: [] } : {
        rows: [{
          issued_invoice_id: issuedInvoiceId,
          invoice_total_cents: '1000',
          paid_cents: '0',
          refunded_cents: '0',
          net_paid_cents: '0',
          balance_cents: '1000',
          evidence_count: '1',
          has_payment_evidence: true,
          has_refund_evidence: false,
          has_verified_provider_evidence: true,
          financial_state: 'UNPAID',
          proof_scope: 'VERIFIED_PROVIDER_PRESENT',
          first_evidence_at: null,
          last_evidence_at: null,
        }],
      };
    },
    release() { transactions.push('release'); },
  };
  const pool = {
    async connect() { return client; },
    async query() { assert.fail('tenant lookup must not query the pool directly'); },
  };
  const summaries = createPaymentSummaryStore({ pool, businessId });
  const lookup = { issuedInvoiceId };

  await assert.rejects(summaries.getForLiveCheckout(lookup),
    error => error.code === 'PAYMENT_SUMMARY_NOT_FOUND');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, [businessId, issuedInvoiceId]);
  assert.match(calls[0].sql, /e\.source_mode = 'VERIFIED_PROVIDER_WEBHOOK'/);
  assert.match(calls[0].sql, /e\.verification_scheme = 'STRIPE_SIGNATURE_V1'/);
  assert.match(calls[0].sql, /IS NOT TRUE/);

  const report = await summaries.getByIssuedInvoice(lookup);
  assert.equal(report.evidenceCount, 1, 'ordinary reporting remains unchanged');
  assert.equal(report.proofScope, 'VERIFIED_PROVIDER_PRESENT');
  assert.doesNotMatch(calls[1].sql, /NOT EXISTS/,
    'ordinary reporting does not inherit the Checkout-only exclusion');
  assert.deepEqual(transactions, ['BEGIN', 'tenant', 'COMMIT', 'release', 'BEGIN', 'tenant', 'COMMIT', 'release']);
});

test('Stripe test-mode override accepts only explicit false livemode', () => {
  const staging = { allowTestMode: true };
  assert.deepEqual(stripeEventScope({ livemode: false }, staging), { accepted: true });
  assert.deepEqual(stripeEventScope({ livemode: true }, staging), { accepted: true });
  for (const livemode of [undefined, null, 0, 1, 'false', 'true', {}]) {
    assert.equal(
      stripeEventScope({ livemode }, staging).reason,
      'TEST_MODE_EVENT',
      'invalid livemode must not be recorded as a payment'
    );
  }
  assert.equal(stripeEventScope({}, staging).reason, 'TEST_MODE_EVENT');
  assert.equal(
    stripeEventScope({ livemode: false, account: 'acct_example' }, staging).reason,
    'CONNECTED_ACCOUNT_EVENT'
  );
});


test('signed Stripe JSON rejects malformed UTF-8 instead of silently replacing bytes', () => {
  const timestamp = Math.floor(Date.now() / 1000);
  const signRaw = bytes => {
    const signature = crypto.createHmac('sha256', SECRET)
      .update(String(timestamp) + '.')
      .update(bytes)
      .digest('hex');
    return 't=' + timestamp + ',v1=' + signature;
  };
  const valid = Buffer.from(JSON.stringify(sessionEvent({ description: 'Café Démo' })), 'utf8');
  const index = valid.indexOf(Buffer.from('é', 'utf8'));
  assert.notEqual(index, -1);

  const good = verifyStripeWebhook({
    rawBody: valid,
    signatureHeader: signRaw(valid),
    secret: SECRET,
  });
  assert.equal(good.event.description, 'Café Démo');

  const malformed = Buffer.from(valid);
  malformed[index + 1] = 0x20; // Invalid UTF-8 continuation byte.
  assert.throws(
    () => verifyStripeWebhook({
      rawBody: malformed,
      signatureHeader: signRaw(malformed), // HMAC valid for the exact bad bytes.
      secret: SECRET,
    }),
    error => error instanceof StripeWebhookError && error.code === 'INVALID_WEBHOOK_JSON'
  );
});
