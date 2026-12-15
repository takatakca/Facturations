'use strict';

// OWNER-only page that creates a Stripe Checkout link for the exact open balance of
// one issued invoice, plus a neutral public /pay/return page. Creating a link charges
// nothing and sends nothing: the OWNER copies the link and delivery to a customer
// stays a separate, explicit approval. Payment is only ever confirmed by the signed
// Stripe webhook, never by this page or by the return URL.
const crypto = require('node:crypto');
const { languageNav } = require('./browser-language');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml } = require('./dashboard-view');
const { shared } = require('./browser-recurring-invoices');

const { HEADERS, readForm, sameOrigin, strictForm } = shared;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CSRF = /^[A-Za-z0-9_-]{43}$/;
const FIELDS = Object.freeze(['csrf', 'intent', 'invoice']);

const COPY = Object.freeze({
  fr: {
    title: 'Lien de paiement', dashboard: 'Tableau de bord', invoice: 'Facture', balance: 'Solde exigible',
    notice: 'Créer un lien ne débite rien et n’envoie rien. Le lien est affiché ici pour que vous le copiiez; son envoi à un client reste une autorisation distincte. Le paiement n’est confirmé que par le webhook signé de Stripe.',
    create: 'Créer le lien de paiement', link: 'Lien de paiement (à ne partager qu’avec le client concerné)', mode: 'Mode',
    test: 'ESSAI (aucun vrai débit)', live: 'RÉEL',
    returnSuccess: 'Merci. Votre paiement a été transmis à Stripe. Il sera confirmé sur la facture une fois la confirmation signée reçue; cela peut prendre quelques instants.',
    returnCancel: 'Le paiement a été annulé. Aucun montant n’a été débité. Vous pouvez reprendre le lien reçu pour réessayer.',
    unavailable: 'Cette facture n’est pas payable en ligne en ce moment.',
  },
  en: {
    title: 'Payment link', dashboard: 'Dashboard', invoice: 'Invoice', balance: 'Balance due',
    notice: 'Creating a link charges nothing and sends nothing. The link is shown here for you to copy; sending it to a customer remains a separate authorization. Payment is only confirmed by Stripe’s signed webhook.',
    create: 'Create payment link', link: 'Payment link (share only with the customer concerned)', mode: 'Mode',
    test: 'TEST (no real charge)', live: 'LIVE',
    returnSuccess: 'Thank you. Your payment was submitted to Stripe. It will show on the invoice once the signed confirmation arrives; this can take a moment.',
    returnCancel: 'The payment was cancelled. Nothing was charged. You can reuse the link you received to try again.',
    unavailable: 'This invoice cannot be paid online right now.',
  },
  es: {
    title: 'Enlace de pago', dashboard: 'Panel de control', invoice: 'Factura', balance: 'Saldo pendiente',
    notice: 'Crear un enlace no cobra ni envía nada. El enlace se muestra aquí para que lo copie; enviarlo a un cliente requiere una autorización distinta. El pago solo se confirma mediante el webhook firmado de Stripe.',
    create: 'Crear enlace de pago', link: 'Enlace de pago (compártalo solo con el cliente correspondiente)', mode: 'Modo',
    test: 'PRUEBA (sin cobro real)', live: 'REAL',
    returnSuccess: 'Gracias. Su pago fue enviado a Stripe. Aparecerá en la factura cuando llegue la confirmación firmada; puede tardar un momento.',
    returnCancel: 'El pago fue cancelado. No se cobró nada. Puede volver a usar el enlace recibido para reintentar.',
    unavailable: 'Esta factura no se puede pagar en línea por ahora.',
  },
});

function reply(res, status, type, body, extra = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, ...extra, 'Content-Type': type });
  res.end(body);
}
const deny = (res, status) => reply(res, status, 'text/plain; charset=utf-8', 'Payment link unavailable');
const csrfFor = (key, token) => crypto.createHmac('sha256', key).update('facturations-pay-link-v1:').update(token).digest('base64url');
const money = cents => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

function shell(lang, title, body, nav = '') {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#0a1330;color:#eef3ff}main{max-width:40rem;margin:0 auto;padding:1rem}a{color:#5aa9ff}.notice{background:#14214a;padding:.75rem;border-radius:.5rem}.ok{border-left:4px solid #2fbf71}code{word-break:break-all;display:block;background:#14214a;padding:.5rem;border-radius:.5rem}button{min-height:44px;padding:0 1rem;font:inherit;background:#1e6bff;color:#fff;border:0;border-radius:.5rem}</style></head><body><main><header><b>GROUPE TAKATAK</b> ${nav}</header><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
}

function renderReturn(lang, status) {
  const t = COPY[lang];
  const message = status === 'success' ? t.returnSuccess : t.returnCancel;
  return shell(lang, t.title, `<p class="notice" role="status">${escapeHtml(message)}</p>`);
}

function renderPage({ lang, csrf, invoice, link, livemodeLabel }) {
  const t = COPY[lang];
  const nav = `<nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a> ${languageNav('/internal/pay-link', lang, invoice.id)}</nav>`;
  const form = `<form method="post" action="/internal/pay-link?lang=${lang}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="CREATE"><input type="hidden" name="invoice" value="${invoice.id}"><button type="submit">${t.create}</button></form>`;
  const out = link ? `<p class="notice ok" role="status">${t.mode}: ${livemodeLabel}</p><p>${t.link}</p><code>${escapeHtml(link.url)}</code>` : form;
  return shell(lang, t.title, `<p class="notice">${t.notice}</p><p>${t.invoice}: <b>${escapeHtml(invoice.label)}</b></p><p>${t.balance}: <b>${money(invoice.balanceCents)} $ CAD</b></p>${out}`, nav);
}

function attachBrowserPayLink(server, { origin, businessId, encryptionKeyHex, staffAuthStore, registry, summaryStore, checkout }) {
  let valid = false;
  try { valid = new URL(origin).origin === origin && origin.startsWith('https://'); } catch { /* invalid origin */ }
  if (!server || typeof server.listeners !== 'function' || server.listeners('request').length !== 1 || !valid ||
      !businessId || !(/^[a-f0-9]{64}$/i).test(encryptionKeyHex || '') ||
      !staffAuthStore || typeof staffAuthStore.getSession !== 'function' ||
      !registry || typeof registry.getById !== 'function' ||
      !summaryStore || typeof summaryStore.getByIssuedInvoice !== 'function' ||
      !checkout || typeof checkout.createCheckoutLink !== 'function') {
    throw new TypeError('Payment links require dedicated owner and DB configuration');
  }
  const key = crypto.createHmac('sha256', Buffer.from(encryptionKeyHex, 'hex'))
    .update('facturations-pay-link-csrf-key-v1').digest();
  const previous = server.listeners('request')[0];
  server.removeListener('request', previous);

  async function loadInvoice(id) {
    const issued = await registry.getById({ id });
    const summary = await summaryStore.getByIssuedInvoice({ issuedInvoiceId: id });
    return { id: issued.id, label: issued.officialInvoiceNumber, balanceCents: summary.balanceCents };
  }

  server.on('request', async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return previous(req, res); }
    if (url.pathname === '/pay/return') {
      if (req.method !== 'GET') return deny(res, 405);
      const lang = url.searchParams.get('lang') || 'fr';
      const status = url.searchParams.get('status');
      if (!Object.hasOwn(COPY, lang) || !['success', 'cancel'].includes(status) ||
          [...url.searchParams.keys()].some(k => !['lang', 'status'].includes(k))) return deny(res, 422);
      return reply(res, 200, 'text/html; charset=utf-8', renderReturn(lang, status));
    }
    if (url.pathname !== '/internal/pay-link') return previous(req, res);
    if (!['GET', 'POST'].includes(req.method)) return deny(res, 405);
    const lang = url.searchParams.get('lang') || 'fr';
    if (url.hash || !Object.hasOwn(COPY, lang) ||
        [...url.searchParams.keys()].some(k => !['lang', 'id'].includes(k) || url.searchParams.getAll(k).length !== 1)) return deny(res, 422);
    if (req.headers.authorization !== undefined || req.headers['x-admin-key'] !== undefined) return deny(res, 401);
    const token = readStaffSessionCookie(req.headers.cookie);
    if (!token) return deny(res, 401);
    if (req.method === 'POST') {
      if (!sameOrigin(req, origin)) return deny(res, 403);
      if (!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')) return deny(res, 415);
    }
    try {
      const owner = await staffAuthStore.getSession(token);
      if (!owner || owner.businessId !== businessId) return deny(res, 401);
      if (owner.role !== 'OWNER') return deny(res, 403);
      const csrf = csrfFor(key, token);
      if (req.method === 'GET') {
        const id = url.searchParams.get('id');
        if (!id || !UUID.test(id)) return deny(res, 422);
        return reply(res, 200, 'text/html; charset=utf-8', renderPage({ lang, csrf, invoice: await loadInvoice(id.toLowerCase()) }));
      }
      const params = await readForm(req);
      strictForm(params, FIELDS);
      const supplied = params.get('csrf');
      if (!CSRF.test(supplied || '') || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(csrf))) return deny(res, 403);
      const id = params.get('invoice');
      if (params.get('intent') !== 'CREATE' || !id || !UUID.test(id)) return deny(res, 422);
      const invoice = await loadInvoice(id.toLowerCase());
      const link = await checkout.createCheckoutLink({ issuedInvoiceId: invoice.id, invoiceLabel: invoice.label });
      return reply(res, 200, 'text/html; charset=utf-8', renderPage({ lang, csrf, invoice, link,
        livemodeLabel: link.livemode ? COPY[lang].live : COPY[lang].test }));
    } catch (error) {
      const status = Number(error && error.statusCode);
      if ([401, 403, 404, 409, 422].includes(status)) return deny(res, status);
      if ([400, 413, 415, 422].includes(error)) return deny(res, error);
      return deny(res, 503);
    }
  });
  return server;
}

module.exports = { attachBrowserPayLink, renderPage, renderReturn, csrfFor };
