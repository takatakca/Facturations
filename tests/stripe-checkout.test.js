'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createStripeCheckout, StripeCheckoutError } = require('../src/stripe-checkout');
const { loadConfig } = require('../src/config');

const KEY_TEST = 'sk_test_' + 'a'.repeat(24);
const KEY_LIVE = 'rk_live_' + 'b'.repeat(24);
const ID = '11111111-1111-4111-8111-111111111111';
const store = (over = {}) => {
  const read = async () => ({ issuedInvoiceId: ID, financialState: 'UNPAID',
    proofScope: 'VERIFIED_PROVIDER_PRESENT', balanceCents: 114975, ...over });
  return { getByIssuedInvoice: read, getForLiveCheckout: read };
};
const reply = (over = {}, status = 200) => async () => ({ status, json: async () => ({ object: 'checkout.session',
  id: 'cs_test_abc123', url: 'https://checkout.stripe.com/c/pay/cs_test_abc123', livemode: false,
  amount_total: 114975, currency: 'cad', mode: 'payment', payment_status: 'unpaid', status: 'open',
  metadata: { facturations_business_id: 'tenant-x', facturations_issued_invoice_id: ID }, ...over }) });
const make = (extra = {}) => createStripeCheckout({ secretKey: KEY_TEST, businessId: 'tenant-x',
  publicOrigin: 'https://facturations.example.test', summaryStore: store(), fetchImpl: reply(), ...extra });
const fail = async (promise, code) => assert.rejects(promise, e => e instanceof StripeCheckoutError && e.code === code);

test('request: exact balance in cents CAD, webhook metadata, idempotency key, no key in body', async () => {
  let seen;
  const c = make({ fetchImpl: async (url, init) => { seen = { url, init }; return reply()(); } });
  const link = await c.createCheckoutLink({ issuedInvoiceId: ID.toUpperCase(), invoiceLabel: 'FAC-2026-0001' });
  assert.deepEqual({ ...link }, { sessionId: 'cs_test_abc123', url: 'https://checkout.stripe.com/c/pay/cs_test_abc123',
    amountCents: 114975, currency: 'CAD', livemode: false });
  assert.equal(seen.url, 'https://api.stripe.com/v1/checkout/sessions');
  const body = new URLSearchParams(seen.init.body);
  assert.equal(body.get('line_items[0][price_data][unit_amount]'), '114975');
  assert.equal(body.get('line_items[0][price_data][currency]'), 'cad');
  assert.equal(body.get('metadata[facturations_issued_invoice_id]'), ID);
  assert.equal(body.get('payment_intent_data[metadata][facturations_business_id]'), 'tenant-x');
  assert.equal(body.get('success_url'), 'https://facturations.example.test/pay/return?status=success');
  assert.equal(body.get('cancel_url'), 'https://facturations.example.test/pay/return?status=cancel');
  assert.equal(seen.init.headers.Authorization, `Bearer ${KEY_TEST}`);
  assert.ok(!seen.init.body.includes(KEY_TEST));
  assert.equal(seen.init.redirect, 'error');
  const again = await make({ fetchImpl: async (u, i) => { assert.equal(i.headers['Idempotency-Key'], seen.init.headers['Idempotency-Key']); return reply()(); } })
    .createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'FAC-2026-0001' });
  assert.equal(again.sessionId, 'cs_test_abc123');
});

test('only unpaid or partly paid invoices with a positive balance get a link', async () => {
  for (const state of ['PAID', 'OVERPAID', 'FULLY_REFUNDED', 'REFUND_EXCEEDS_PAYMENTS']) {
    await fail(make({ summaryStore: store({ financialState: state }) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'INVOICE_NOT_PAYABLE');
  }
  for (const bad of [0, -5, 1.5, 100000000]) {
    await fail(make({ summaryStore: store({ balanceCents: bad }) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'INVALID_BALANCE');
  }
  await fail(make().createCheckoutLink({ issuedInvoiceId: 'nope', invoiceLabel: 'F1' }), 'INVALID_ISSUED_INVOICE_ID');
  await fail(make().createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'a&b=c' }), 'INVALID_INVOICE_LABEL');
});

test('Stripe response is distrusted: amount, mode, currency, host, livemode, paid state', async () => {
  for (const over of [{ amount_total: 1 }, { currency: 'usd' }, { mode: 'subscription' }, { livemode: true },
    { url: 'https://evil.example.test/pay' }, { url: 'http://checkout.stripe.com/x' }, { id: 'x' }, { object: 'event' }, { payment_status: 'paid' }]) {
    await fail(make({ fetchImpl: reply(over) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'STRIPE_RESPONSE_MISMATCH');
  }
  await fail(make({ fetchImpl: reply({}, 402) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'STRIPE_REFUSED');
  await fail(make({ fetchImpl: reply({}, 503) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'STRIPE_UNAVAILABLE');
  await fail(make({ fetchImpl: async () => { throw new Error('socket'); } }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'STRIPE_UNREACHABLE_RETRY_SAFE');
  await fail(make({ fetchImpl: async () => ({ status: 200, json: async () => { throw new Error('x'); } }) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'STRIPE_RESPONSE_INVALID');
});

test('construction: live key must be live in production, https origin, valid key', () => {
  assert.throws(() => make({ productionMode: true }), TypeError);
  assert.throws(() => make({ secretKey: 'whsec_xxx' }), TypeError);
  assert.throws(() => make({ publicOrigin: 'http://facturations.example.test' }), TypeError);
  assert.throws(() => make({ publicOrigin: 'https://facturations.example.test/path' }), TypeError);
  assert.throws(() => make({ publicOrigin: 'https://:word@facturations.example.test' }), TypeError);
  assert.doesNotThrow(() => make({ secretKey: KEY_LIVE, productionMode: true }));
});

test('config: key needs webhook secret; test key needs staging switch; production forbids test key', () => {
  const db = { FACTURATIONS_DATABASE_URL: 'postgresql://db.example.test/facturations', WAVE_BUSINESS_ID: 'business-one' };
  const hook = { ...db, FACTURATIONS_STRIPE_WEBHOOK_SECRET: 'whsec_' + 'c'.repeat(32) };
  assert.throws(() => loadConfig({ ...db, FACTURATIONS_STRIPE_SECRET_KEY: KEY_LIVE }), /requires FACTURATIONS_STRIPE_WEBHOOK_SECRET/);
  assert.throws(() => loadConfig({ ...hook, FACTURATIONS_STRIPE_SECRET_KEY: 'pk_live_' + 'd'.repeat(24) }), /must be a Stripe secret/);
  assert.throws(() => loadConfig({ ...hook, FACTURATIONS_STRIPE_SECRET_KEY: KEY_TEST }), /test key requires/);
  assert.equal(loadConfig({ ...hook, FACTURATIONS_STRIPE_SECRET_KEY: KEY_LIVE }).stripeSecretKey, KEY_LIVE);
  assert.equal(loadConfig({ ...hook, FACTURATIONS_STRIPE_SECRET_KEY: KEY_TEST, FACTURATIONS_STRIPE_ALLOW_TEST_MODE: '1', NODE_ENV: 'test' }).stripeSecretKey, KEY_TEST);
  assert.throws(() => loadConfig({ ...hook, FACTURATIONS_STRIPE_SECRET_KEY: KEY_TEST, FACTURATIONS_STRIPE_ALLOW_TEST_MODE: '1', NODE_ENV: 'production',
    PORT: '3000', FACTURATIONS_PUBLIC_ORIGIN: 'https://facturations.example.test', FACTURATIONS_TOTP_ENCRYPTION_KEY: 'ab'.repeat(32), FACTURATIONS_TRUST_PROXY: '1' }),
    /Production forbids/);
});

test('Checkout refuses stale or unbound responses even with an identical balance', async () => {
  for (const over of [
    { payment_status: undefined }, { payment_status: 'no_payment_required' }, { status: 'expired' },
    { status: 'complete' }, { status: null }, { url: 'https://checkout.stripe.com:444/pay' },
    { url: 'https://user@checkout.stripe.com/pay' }, { url: 'blob:https://checkout.stripe.com/pay' }, { metadata: null },
    { metadata: { facturations_business_id: 'other', facturations_issued_invoice_id: ID } },
    { metadata: { facturations_business_id: 'tenant-x', facturations_issued_invoice_id: 'other' } },
  ]) {
    await fail(make({ fetchImpl: reply(over) }).createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }),
      'STRIPE_RESPONSE_MISMATCH');
  }
});

test('a live key cannot use a synthetic, missing or wrong invoice summary', async () => {
  let calls = 0;
  for (const over of [{ proofScope: 'SYNTHETIC_ONLY' }, { proofScope: undefined }, { issuedInvoiceId: 'other' }]) {
    const checkout = make({ secretKey: KEY_LIVE, summaryStore: store(over),
      fetchImpl: async () => { calls++; throw new Error('Unexpected request'); } });
    await fail(checkout.createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), 'INVOICE_SUMMARY_UNSAFE');
  }
  assert.equal(calls, 0);
});

test('the same invoice binding also accepts an open, unpaid session for an independently verified balance', async () => {
  const checkout = make({ secretKey: KEY_LIVE, productionMode: true,
    summaryStore: store({ financialState: 'PARTIALLY_PAID', proofScope: 'VERIFIED_PROVIDER_PRESENT' }),
    fetchImpl: reply({ livemode: true, id: 'cs_live_synthetic', url: 'https://checkout.stripe.com/c/pay/cs_live_synthetic' }) });
  const result = await checkout.createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' });
  assert.equal(result.amountCents, 114975);
  assert.equal(result.livemode, true);
});

test('a live key can never fall back to the ordinary mixed-evidence report', async () => {
  const ordinaryOnly = { getByIssuedInvoice: async () => assert.fail('ordinary read') };
  assert.throws(() => make({ secretKey: KEY_LIVE, summaryStore: ordinaryOnly }), /provenance-filtered/);
  const summaryStore = { ...ordinaryOnly, async getForLiveCheckout(input) {
    assert.deepEqual(input, { issuedInvoiceId: ID });
    throw new Error('Mixed evidence');
  } };
  let requests = 0;
  const checkout = make({ secretKey: KEY_LIVE, summaryStore, fetchImpl: async () => { requests++; } });
  await assert.rejects(checkout.createCheckoutLink({ issuedInvoiceId: ID, invoiceLabel: 'F1' }), /Mixed evidence/);
  assert.equal(requests, 0);
});
