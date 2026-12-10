'use strict';

// Creates a Stripe Checkout Session for the outstanding balance of ONE issued
// invoice. Creating a session charges nothing: the customer pays on Stripe's
// page, and the money only counts once the signed webhook
// (src/stripe-payment-webhook.js) is verified. No SDK, no retry loop, no logging
// of the key or of Stripe's response. The HTTP client is injected (fetch).
// Safe to retry: the Idempotency-Key is derived from tenant + invoice + balance.

const crypto = require('node:crypto');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const KEY = /^(?:sk|rk)_(live|test)_[A-Za-z0-9]{16,}$/;
const PAYABLE = new Set(['NO_EVIDENCE', 'UNPAID', 'PARTIALLY_PAID']);
const MAX_CENTS = 99999999;
const ENDPOINT = 'https://api.stripe.com/v1/checkout/sessions';

class StripeCheckoutError extends Error {
  constructor(code, statusCode = 422) {
    super(code);
    this.name = 'StripeCheckoutError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function createStripeCheckout({ secretKey, businessId, publicOrigin, summaryStore, fetchImpl = globalThis.fetch,
  productionMode = false, timeoutMs = 10000 } = {}) {
  const match = typeof secretKey === 'string' ? KEY.exec(secretKey) : null;
  if (!match || typeof businessId !== 'string' || !businessId.trim() || !summaryStore ||
      typeof summaryStore.getByIssuedInvoice !== 'function' || typeof fetchImpl !== 'function') {
    throw new TypeError('Stripe key, business ID, payment summary store and fetch are required');
  }
  const livemode = match[1] === 'live';
  if (livemode && typeof summaryStore.getForLiveCheckout !== 'function') {
    throw new TypeError('Live Checkout requires a provenance-filtered summary');
  }
  if (productionMode && !livemode) throw new TypeError('Production forbids a Stripe test key');
  let origin;
  try {
    const url = new URL(publicOrigin);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('x');
    origin = url.origin;
  } catch { throw new TypeError('HTTPS public origin required'); }
  const tenant = businessId.trim();

  async function createCheckoutLink({ issuedInvoiceId, invoiceLabel }) {
    if (typeof issuedInvoiceId !== 'string' || !UUID.test(issuedInvoiceId)) throw new StripeCheckoutError('INVALID_ISSUED_INVOICE_ID');
    if (typeof invoiceLabel !== 'string' || !/^[A-Za-z0-9 ._#-]{1,40}$/.test(invoiceLabel)) throw new StripeCheckoutError('INVALID_INVOICE_LABEL');
    const invoiceId = issuedInvoiceId.toLowerCase();
    const summary = livemode
      ? await summaryStore.getForLiveCheckout({ issuedInvoiceId: invoiceId })
      : await summaryStore.getByIssuedInvoice({ issuedInvoiceId: invoiceId });
    if (!summary || summary.issuedInvoiceId !== invoiceId ||
        (livemode && !['NONE', 'VERIFIED_PROVIDER_PRESENT'].includes(summary.proofScope))) {
      throw new StripeCheckoutError('INVOICE_SUMMARY_UNSAFE', 409);
    }
    if (!PAYABLE.has(summary.financialState)) throw new StripeCheckoutError('INVOICE_NOT_PAYABLE', 409);
    const amount = summary.balanceCents;
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_CENTS) throw new StripeCheckoutError('INVALID_BALANCE', 409);

    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('line_items[0][quantity]', '1');
    form.set('line_items[0][price_data][currency]', 'cad');
    form.set('line_items[0][price_data][unit_amount]', String(amount));
    form.set('line_items[0][price_data][product_data][name]', `Facture ${invoiceLabel}`);
    for (const prefix of ['metadata', 'payment_intent_data[metadata]']) {
      form.set(`${prefix}[facturations_business_id]`, tenant);
      form.set(`${prefix}[facturations_issued_invoice_id]`, invoiceId);
    }
    form.set('success_url', `${origin}/pay/return?status=success`);
    form.set('cancel_url', `${origin}/pay/return?status=cancel`);
    const idempotencyKey = 'fct-' + crypto.createHash('sha256').update(`${tenant}\0${invoiceId}\0${amount}`).digest('hex').slice(0, 48);

    let response;
    try {
      response = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey },
        body: form.toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new StripeCheckoutError('STRIPE_UNREACHABLE_RETRY_SAFE', 503); }
    if (!response || response.status < 200 || response.status >= 300) {
      throw new StripeCheckoutError(response && response.status >= 500 ? 'STRIPE_UNAVAILABLE' : 'STRIPE_REFUSED', 502);
    }
    let session;
    try { session = await response.json(); } catch { throw new StripeCheckoutError('STRIPE_RESPONSE_INVALID', 502); }
    let sessionUrl = null;
    try { sessionUrl = new URL(session && session.url); } catch { /* checked below */ }
    if (!session || session.object !== 'checkout.session' || typeof session.id !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(session.id) ||
        !sessionUrl || sessionUrl.protocol !== 'https:' || sessionUrl.origin !== 'https://checkout.stripe.com' || sessionUrl.username || sessionUrl.password ||
        session.metadata?.facturations_business_id !== tenant ||
        session.metadata?.facturations_issued_invoice_id !== invoiceId ||
        session.livemode !== livemode || session.amount_total !== amount || session.currency !== 'cad' ||
        session.mode !== 'payment' || session.status !== 'open' || session.payment_status !== 'unpaid') {
      throw new StripeCheckoutError('STRIPE_RESPONSE_MISMATCH', 502);
    }
    return Object.freeze({ sessionId: session.id, url: sessionUrl.href, amountCents: amount, currency: 'CAD', livemode });
  }

  return Object.freeze({ createCheckoutLink });
}

module.exports = { createStripeCheckout, StripeCheckoutError };
