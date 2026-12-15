'use strict';

// Creates a Stripe Checkout Session for the outstanding balance of ONE issued
// invoice. Creating a session charges nothing: the customer pays on Stripe's
// page, and the money only counts once the signed webhook
// (src/stripe-payment-webhook.js) is verified. No SDK, no retry loop, no logging
// of the key or of Stripe's response. The HTTP client is injected (fetch).
// Retrials for one tenant/invoice share a key even when the amount changes.

const crypto = require('node:crypto');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SESSION_ID = /^cs_[A-Za-z0-9_]{1,200}$/;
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

  function invoiceIdOf(value) {
    if (typeof value !== 'string' || !UUID.test(value)) throw new StripeCheckoutError('INVALID_ISSUED_INVOICE_ID');
    return value.toLowerCase();
  }

  async function payableSummary(invoiceId) {
    const summary = livemode
      ? await summaryStore.getForLiveCheckout({ issuedInvoiceId: invoiceId })
      : await summaryStore.getByIssuedInvoice({ issuedInvoiceId: invoiceId });
    if (!summary || summary.issuedInvoiceId !== invoiceId || !Number.isSafeInteger(summary.evidenceCount) || summary.evidenceCount < 0 ||
        (livemode && !['NONE', 'VERIFIED_PROVIDER_PRESENT'].includes(summary.proofScope))) {
      throw new StripeCheckoutError('INVOICE_SUMMARY_UNSAFE', 409);
    }
    if (!PAYABLE.has(summary.financialState)) throw new StripeCheckoutError('INVOICE_NOT_PAYABLE', 409);
    if (!Number.isSafeInteger(summary.balanceCents) || summary.balanceCents < 1 || summary.balanceCents > MAX_CENTS) {
      throw new StripeCheckoutError('INVALID_BALANCE', 409);
    }
    return summary;
  }

  async function stripeRequest(url, { method, idempotencyKey, body }) {
    const requestHeaders = { Authorization: `Bearer ${secretKey}` };
    if (idempotencyKey) requestHeaders['Idempotency-Key'] = idempotencyKey;
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
    let response;
    try {
      response = await fetchImpl(url, { method, headers: requestHeaders, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    } catch { throw new StripeCheckoutError('STRIPE_UNREACHABLE_RETRY_SAFE', 503); }
    if (!response || !Number.isInteger(response.status) || response.status < 200 || response.status >= 300) {
      throw new StripeCheckoutError(response && response.status >= 500 ? 'STRIPE_UNAVAILABLE' : 'STRIPE_REFUSED', 502);
    }
    try { return await response.json(); } catch { throw new StripeCheckoutError('STRIPE_RESPONSE_INVALID', 502); }
  }

  function verifyBinding(session, invoiceId, expectedId) {
    if (!session || session.object !== 'checkout.session' || typeof session.id !== 'string' ||
        !SESSION_ID.test(session.id) || (expectedId !== undefined && session.id !== expectedId) ||
        session.livemode !== livemode || session.mode !== 'payment' || session.currency !== 'cad' ||
        session.metadata?.facturations_business_id !== tenant || session.metadata?.facturations_issued_invoice_id !== invoiceId) {
      throw new StripeCheckoutError('STRIPE_RESPONSE_MISMATCH', 502);
    }
  }

  function payableUrl(session, amount) {
    let url;
    try { url = new URL(session.url); } catch { /* checked below */ }
    if (!url || url.protocol !== 'https:' || url.origin !== 'https://checkout.stripe.com' || url.username || url.password ||
        session.status !== 'open' || session.payment_status !== 'unpaid' || session.amount_total !== amount) {
      throw new StripeCheckoutError('STRIPE_RESPONSE_MISMATCH', 502);
    }
    return url.href;
  }

  async function revokeCheckoutLink({ issuedInvoiceId, sessionId }) {
    const invoiceId = invoiceIdOf(issuedInvoiceId);
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) throw new StripeCheckoutError('INVALID_CHECKOUT_SESSION_ID');
    const endpoint = `${ENDPOINT}/${sessionId}`;
    const current = await stripeRequest(endpoint, { method: 'GET' });
    verifyBinding(current, invoiceId, sessionId);
    if (current.status !== 'expired') {
      if (current.status !== 'open' || current.payment_status !== 'unpaid') throw new StripeCheckoutError('SESSION_NOT_REVOCABLE', 409);
      const expired = await stripeRequest(`${endpoint}/expire`, {
        method: 'POST', idempotencyKey: `fct-expire-${sessionId}`,
      });
      verifyBinding(expired, invoiceId, sessionId);
      if (expired.status !== 'expired') throw new StripeCheckoutError('EXPIRATION_UNCONFIRMED', 502);
    }
    return Object.freeze({ sessionId, status: 'expired' });
  }

  async function createCheckoutLink({ issuedInvoiceId, invoiceLabel }) {
    const invoiceId = invoiceIdOf(issuedInvoiceId);
    if (typeof invoiceLabel !== 'string' || !/^[A-Za-z0-9 ._#-]{1,40}$/.test(invoiceLabel)) throw new StripeCheckoutError('INVALID_INVOICE_LABEL');
    const summary = await payableSummary(invoiceId);
    const amount = summary.balanceCents;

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
    // A different amount must not obtain a second link just because two callers
    // observed different balances. Stripe rejects changed parameters on this key.
    const idempotencyKey = 'fct-' + crypto.createHash('sha256').update(`${tenant}\0${invoiceId}`).digest('hex').slice(0, 48);
    const created = await stripeRequest(ENDPOINT, { method: 'POST', idempotencyKey, body: form.toString() });
    verifyBinding(created, invoiceId);
    payableUrl(created, amount);

    // Stripe may replay the original create response even when the session has
    // since expired or completed. Only the retrieved session can supply the URL.
    const current = await stripeRequest(`${ENDPOINT}/${created.id}`, { method: 'GET' });
    verifyBinding(current, invoiceId, created.id);
    const url = payableUrl(current, amount);
    const latest = await payableSummary(invoiceId);
    if (latest.balanceCents !== amount || latest.evidenceCount !== summary.evidenceCount) {
      throw new StripeCheckoutError('INVOICE_BALANCE_CHANGED', 409);
    }
    return Object.freeze({ sessionId: current.id, url, amountCents: amount, currency: 'CAD', livemode });
  }

  return Object.freeze({ createCheckoutLink, revokeCheckoutLink });
}

module.exports = { createStripeCheckout, StripeCheckoutError };
