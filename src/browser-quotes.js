'use strict';

// OWNER-only page for quotes (devis). It stores a quote and records the OWNER's
// internal approval. Nothing here sends a quote to a customer, issues an invoice,
// emails or charges: customer delivery/acceptance are not built and need Matt's
// explicit approval per quote.
const crypto = require('node:crypto');
const { languageNav } = require('./browser-language');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml } = require('./dashboard-view');
const { QuoteError } = require('./quote-store');
const { parseCents, shared } = require('./browser-recurring-invoices');

const { HEADERS, TAXES, readForm, sameOrigin, strictForm } = shared;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CSRF = /^[A-Za-z0-9_-]{43}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STATES = Object.freeze(['DRAFT', 'INTERNALLY_APPROVED', 'ISSUED_AS_QUOTE', 'ACCEPTED', 'REFUSED', 'EXPIRED', 'CONVERTED']);

const COPY = Object.freeze({
  fr: {
    title: 'Devis', dashboard: 'Tableau de bord',
    notice: 'Un devis ici est un document interne : l’approbation interne n’envoie rien au client, n’émet aucune facture et ne prélève rien. L’envoi d’un devis et son acceptation par le client ne sont pas encore disponibles et exigeront votre autorisation distincte pour chaque devis.',
    new: 'Nouveau devis', customer: 'Client', expires: 'Valide jusqu’au', description: 'Description de la ligne', quantity: 'Quantité',
    price: 'Prix unitaire ($ CAD)', taxable: 'Appliquer TPS 5 % et TVQ 9,975 %', notes: 'Notes (facultatif)', save: 'Enregistrer le devis (brouillon)',
    list: 'Devis enregistrés', none: 'Aucun devis.', total: 'Total', status: 'État', approve: 'Approuver en interne', convert: 'Créer un brouillon de facture', converted: 'Brouillon créé', prepare: 'Préparer la livraison (brouillon, rien n’est envoyé)', prepared: 'Livraison préparée — non envoyée', noCustomer: 'Aucun client : créez-en un dans le répertoire clients.',
    oneLine: 'Une seule ligne par devis dans cette version.',
    err_draft: 'Le brouillon de facture ne correspond pas au devis. La conversion est bloquée. Demandez à l’administrateur de vérifier le lien entre les deux documents.',
    err_expired: 'Ce devis est expiré : aucun brouillon n’a été créé.', err_state: 'Action refusée : l’état du devis ne le permet pas (approbation interne requise, ou déjà traité).', err_integrity: 'Refusé : le contenu enregistré de ce devis ne correspond plus à son empreinte. Aucun brouillon créé; avertir l’administrateur.', err_invalid: 'Devis invalide : vérifiez les champs (dates, montants, client).',
    DRAFT: 'Brouillon', INTERNALLY_APPROVED: 'Approuvé en interne', ISSUED_AS_QUOTE: 'Envoyé', ACCEPTED: 'Accepté', REFUSED: 'Refusé', EXPIRED: 'Expiré', CONVERTED: 'Converti',
  },
  en: {
    title: 'Quotes', dashboard: 'Dashboard',
    notice: 'A quote here is an internal document: internal approval sends nothing to the customer, issues no invoice and charges nothing. Sending a quote and customer acceptance are not available yet and will need your separate authorization for each quote.',
    new: 'New quote', customer: 'Customer', expires: 'Valid until', description: 'Line description', quantity: 'Quantity',
    price: 'Unit price (CAD $)', taxable: 'Apply GST 5% and QST 9.975%', notes: 'Notes (optional)', save: 'Save quote (draft)',
    list: 'Saved quotes', none: 'No quote.', total: 'Total', status: 'Status', approve: 'Approve internally', convert: 'Create an invoice draft', converted: 'Draft created', prepare: 'Prepare delivery (draft, nothing is sent)', prepared: 'Delivery prepared — not sent', noCustomer: 'No customer: create one in the customer directory.',
    oneLine: 'One line per quote in this version.',
    err_draft: 'The invoice draft does not match the quote. Conversion is blocked. Ask the administrator to check the link between the two documents.',
    err_expired: 'This quote has expired: no draft was created.', err_state: 'Action refused: the quote state does not allow it (internal approval required, or already handled).', err_integrity: 'Refused: this quote’s stored content no longer matches its fingerprint. No draft created; notify the administrator.', err_invalid: 'Invalid quote: check the fields (dates, amounts, customer).',
    DRAFT: 'Draft', INTERNALLY_APPROVED: 'Internally approved', ISSUED_AS_QUOTE: 'Sent', ACCEPTED: 'Accepted', REFUSED: 'Refused', EXPIRED: 'Expired', CONVERTED: 'Converted',
  },
  es: {
    title: 'Presupuestos', dashboard: 'Panel de control',
    notice: 'Un presupuesto aquí es un documento interno: la aprobación interna no envía nada al cliente, no emite facturas y no cobra. El envío del presupuesto y su aceptación por el cliente aún no están disponibles y requerirán su autorización distinta para cada presupuesto.',
    new: 'Nuevo presupuesto', customer: 'Cliente', expires: 'Válido hasta', description: 'Descripción de la línea', quantity: 'Cantidad',
    price: 'Precio unitario ($ CAD)', taxable: 'Aplicar TPS 5 % y TVQ 9,975 %', notes: 'Notas (opcional)', save: 'Guardar presupuesto (borrador)',
    list: 'Presupuestos guardados', none: 'Ningún presupuesto.', total: 'Total', status: 'Estado', approve: 'Aprobar internamente', convert: 'Crear un borrador de factura', converted: 'Borrador creado', prepare: 'Preparar el envío (borrador, no se envía nada)', prepared: 'Envío preparado — no enviado', noCustomer: 'Sin clientes: cree uno en el directorio de clientes.',
    oneLine: 'Una sola línea por presupuesto en esta versión.',
    err_draft: 'El borrador de factura no coincide con el presupuesto. La conversión está bloqueada. Pida al administrador que revise el vínculo entre los dos documentos.',
    err_expired: 'Este presupuesto venció: no se creó ningún borrador.', err_state: 'Acción rechazada: el estado del presupuesto no lo permite (requiere aprobación interna, o ya procesado).', err_integrity: 'Rechazado: el contenido guardado de este presupuesto ya no coincide con su huella. No se creó ningún borrador; avise al administrador.', err_invalid: 'Presupuesto no válido: revise los campos (fechas, importes, cliente).',
    DRAFT: 'Borrador', INTERNALLY_APPROVED: 'Aprobado internamente', ISSUED_AS_QUOTE: 'Enviado', ACCEPTED: 'Aceptado', REFUSED: 'Rechazado', EXPIRED: 'Vencido', CONVERTED: 'Convertido',
  },
});

function reply(res, status, type, body, extra = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, ...extra, 'Content-Type': type });
  res.end(body);
}
const deny = (res, status) => reply(res, status, 'text/plain; charset=utf-8', 'Quotes unavailable');
const csrfFor = (key, token) => crypto.createHmac('sha256', key).update('facturations-quotes-v1:').update(token).digest('base64url');

const ERRORS = Object.freeze({ QUOTE_EXPIRED: 'expired', QUOTE_NOT_APPROVED: 'state', INVALID_TRANSITION: 'state', SNAPSHOT_INTEGRITY: 'integrity', QUOTE_DRAFT_MISMATCH: 'draft' });
const ERROR_KEYS = Object.freeze([...Object.values(ERRORS), 'invalid']);

function renderPage({ quotes, customers, lang = 'fr', csrf, error = null }) {
  if (!Object.hasOwn(COPY, lang) || (error !== null && !ERROR_KEYS.includes(error)) || !Array.isArray(quotes) || !Array.isArray(customers) ||
      quotes.length > 100 || customers.length > 200 || !CSRF.test(csrf || '')) {
    throw new TypeError('Private quotes page required');
  }
  const t = COPY[lang];
  const rows = quotes.map((q) => {
    if (!UUID.test(q.id) || !STATES.includes(q.state)) throw new TypeError('Invalid quote row');
    const post = (intent, label) => `<form method="post" action="/internal/quotes?lang=${lang}" class="inline">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="${intent}"><input type="hidden" name="qid" value="${q.id}"><button type="submit" class="small">${label}</button></form>`;
    const approved = q.state === 'INTERNALLY_APPROVED';
    const parts = [];
    if (approved) parts.push(q.converted ? t.converted : post('CONVERT', t.convert));
    if (approved || q.deliveryPrepared) parts.push(q.deliveryPrepared ? t.prepared : post('PREPARE_DELIVERY', t.prepare));
    const action = parts.length ? parts.join('<br>') : (q.converted ? t.converted : (q.state === 'DRAFT' ? post('APPROVE', t.approve) : ''));
    return `<tr><td data-l="${t.customer}">${escapeHtml(q.customerName)}</td><td data-l="${t.description}">${escapeHtml(q.description)}</td><td data-l="${t.expires}">${escapeHtml(q.expiresOn)}</td><td data-l="${t.total}">${q.totalCents === null ? '—' : `${(q.totalCents / 100).toFixed(2)} $`}</td><td data-l="${t.status}">${t[q.state]}</td><td>${action}</td></tr>`;
  }).join('');
  const options = customers.map((c) => {
    if (!UUID.test(c.id)) throw new TypeError('Invalid customer row');
    return `<option value="${c.id}">${escapeHtml(c.name)} — ${escapeHtml(c.email)}</option>`;
  }).join('');
  const form = customers.length === 0 ? `<p>${t.noCustomer}</p>` : `<form method="post" action="/internal/quotes?lang=${lang}" autocomplete="off">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="CREATE">
<label>${t.customer}<select name="customer" required>${options}</select></label>
<label>${t.expires}<input name="expires" type="date" required></label>
<p class="muted">${t.oneLine}</p>
<label>${t.description}<input name="description" type="text" maxlength="250" required></label>
<div class="grid"><label>${t.quantity}<input name="quantity" type="text" inputmode="numeric" pattern="[0-9]{1,4}" value="1" required></label>
<label>${t.price}<input name="price" type="text" inputmode="decimal" pattern="[0-9]{1,7}([.][0-9]{1,2})?" required></label></div>
<label class="check"><input type="checkbox" name="taxable" value="1" checked> ${t.taxable}</label>
<label>${t.notes}<textarea name="notes" maxlength="1000" rows="3"></textarea></label>
<button type="submit">${t.save}</button></form>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title} — GROUPE TAKATAK</title><style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0}main{max-width:1080px;margin:auto;padding:clamp(18px,4vw,50px)}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px}.brand{font-weight:800;color:#164b9b;letter-spacing:.1em}nav{display:flex;gap:18px}a{color:#164b9b;font-weight:700}h1{font-size:clamp(1.8rem,4vw,2.7rem)}.panel{background:#fff;border:1px solid #dce5ef;border-radius:16px;padding:clamp(18px,3vw,30px);margin:20px 0}.notice{border-left:4px solid #164b9b;background:#eaf1ff;padding:16px;border-radius:8px;line-height:1.5}.muted{color:#5a6b85}.err{border-left-color:#b3261e;background:#fdecea}label{font-weight:650;display:block;margin-top:16px}.check{font-weight:500}input:not([type=checkbox]),select,textarea{display:block;width:100%;padding:11px;margin-top:5px;border:1px solid #b3c2d6;border-radius:8px;font:inherit}button{background:#164b9b;color:#fff;border:0;border-radius:9px;padding:12px 18px;margin-top:20px;font:inherit;font-weight:700;cursor:pointer}button.small{padding:7px 10px;margin:2px;font-size:.9rem}form.inline{display:inline}a:focus-visible,input:focus-visible,button:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #3567b7;outline-offset:3px}table{border-collapse:collapse;width:100%;min-width:680px}th,td{text-align:left;border-bottom:1px solid #e2e9f2;padding:12px;vertical-align:middle}.scroll{overflow-x:auto}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}@media(max-width:650px){.grid{grid-template-columns:1fr}table{min-width:0}thead{display:none}table,tbody,tr,td{display:block}tr{border-bottom:2px solid #dce5ef;padding:8px 0}td{border:0;padding:4px 0}td[data-l]::before{content:attr(data-l) ' : ';font-weight:700;color:#5a6b85}}
</style></head><body><main><header><div class="brand">GROUPE TAKATAK</div><nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a>${languageNav('/internal/quotes', lang, null)}</nav></header><h1>${t.title}</h1><p class="notice">${t.notice}</p>${error ? `<p class="notice err" role="alert">${escapeHtml(t['err_' + error])}</p>` : ''}
<section class="panel"><h2>${t.new}</h2>${form}</section>
<section class="panel"><h2>${t.list}</h2><div class="scroll"><table><thead><tr><th>${t.customer}</th><th>${t.description}</th><th>${t.expires}</th><th>${t.total}</th><th>${t.status}</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="6">${t.none}</td></tr>`}</tbody></table></div></section></main></body></html>`;
}

function buildCreate(params, customers, today) {
  strictForm(params, ['csrf', 'intent', 'customer', 'expires', 'description', 'quantity', 'price'], ['taxable', 'notes']);
  const customer = UUID.test(params.get('customer')) ? customers.find(c => c.id === params.get('customer').toLowerCase()) : null;
  const expires = params.get('expires');
  const quantity = params.get('quantity');
  const cents = parseCents(params.get('price'));
  const taxable = params.get('taxable');
  if (!customer || !DAY.test(expires) || !/^\d{1,4}$/.test(quantity) || cents === null || ![null, '1'].includes(taxable)) throw 422;
  return {
    customerId: customer.id, expiresOn: expires,
    payload: {
      currency: 'CAD',
      customer: { name: customer.name, email: customer.email, address: customer.address || null },
      invoiceDate: today, dueDate: today, notes: params.get('notes') || null,
      lines: [{ description: params.get('description'), quantity: Number(quantity), unitPriceCents: cents, discountCents: 0, taxable: taxable === '1' }],
      taxes: taxable === '1' ? TAXES.map(tax => ({ ...tax })) : [],
    },
  };
}

function attachBrowserQuotes(server, { origin, businessId, encryptionKeyHex, staffAuthStore, quoteStore, customerDirectory, now = () => new Date() }) {
  let valid = false;
  try { valid = new URL(origin).origin === origin && origin.startsWith('https://'); } catch { /* invalid origin */ }
  if (!server || typeof server.listeners !== 'function' || server.listeners('request').length !== 1 || !valid ||
      !businessId || !(/^[a-f0-9]{64}$/i).test(encryptionKeyHex || '') ||
      !staffAuthStore || typeof staffAuthStore.getSession !== 'function' ||
      !quoteStore || !['listQuotes', 'createQuote', 'approveInternally', 'convertToDraft', 'prepareDelivery'].every(x => typeof quoteStore[x] === 'function') ||
      !customerDirectory || typeof customerDirectory.listCustomers !== 'function') {
    throw new TypeError('Quotes require dedicated owner and DB configuration');
  }
  const key = crypto.createHmac('sha256', Buffer.from(encryptionKeyHex, 'hex')).update('facturations-quotes-csrf-key-v1').digest();
  const previous = server.listeners('request')[0];
  server.removeListener('request', previous);
  const loadCustomers = async () => (await customerDirectory.listCustomers({ page: 1, pageSize: 200, offset: 0, search: null })).customers;
  server.on('request', async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return previous(req, res); }
    if (url.pathname !== '/internal/quotes') return previous(req, res);
    if (!['GET', 'POST'].includes(req.method)) return deny(res, 405);
    if (url.hash || [...url.searchParams.keys()].some(k => !['lang', 'err'].includes(k) || url.searchParams.getAll(k).length !== 1)) return deny(res, 422);
    const lang = url.searchParams.get('lang') || 'fr';
    const err = url.searchParams.get('err');
    if (!Object.hasOwn(COPY, lang) || (err !== null && !ERROR_KEYS.includes(err))) return deny(res, 422);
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
      const access = { sessionToken: token, ownerId: owner.id };
      const csrf = csrfFor(key, token);
      if (req.method === 'GET') {
        const [quotes, customers] = await Promise.all([quoteStore.listQuotes(access), loadCustomers()]);
        return reply(res, 200, 'text/html; charset=utf-8', renderPage({ quotes, customers, lang, csrf, error: err }));
      }
      const params = await readForm(req);
      const supplied = params.get('csrf');
      if (!CSRF.test(supplied || '') || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(csrf))) return deny(res, 403);
      const back = (error = null) => reply(res, 303, 'text/plain; charset=utf-8', '', { Location: `/internal/quotes?lang=${lang}${error ? `&err=${error}` : ''}` });
      const intent = params.get('intent');
      if (intent === 'CREATE') {
        await quoteStore.createQuote({ ...access, ...buildCreate(params, await loadCustomers(), now().toISOString().slice(0, 10)) });
        return back();
      }
      if (intent === 'APPROVE') {
        strictForm(params, ['csrf', 'intent', 'qid']);
        if (!UUID.test(params.get('qid'))) return deny(res, 422);
        await quoteStore.approveInternally({ ...access, quoteId: params.get('qid') });
        return back();
      }
      if (intent === 'CONVERT') {
        strictForm(params, ['csrf', 'intent', 'qid']);
        if (!UUID.test(params.get('qid'))) return deny(res, 422);
        await quoteStore.convertToDraft({ ...access, quoteId: params.get('qid') });
        return back();
      }
      if (intent === 'PREPARE_DELIVERY') {
        strictForm(params, ['csrf', 'intent', 'qid']);
        if (!UUID.test(params.get('qid'))) return deny(res, 422);
        await quoteStore.prepareDelivery({ ...access, quoteId: params.get('qid') });
        return back();
      }
      return deny(res, 422);
    } catch (error) {
      if (error instanceof QuoteError && req.method === 'POST' && [409, 422, 503].includes(error.statusCode) && error.code !== 'OWNER_AUTH_REQUIRED') {
        return reply(res, 303, 'text/plain; charset=utf-8', '', { Location: `/internal/quotes?lang=${lang}&err=${ERRORS[error.code] || 'invalid'}` });
      }
      if (error instanceof QuoteError && [401, 403, 404, 409, 422].includes(error.statusCode)) return deny(res, error.statusCode);
      if ([400, 413, 422].includes(error)) return deny(res, error);
      return deny(res, 503);
    }
  });
  return server;
}

module.exports = { attachBrowserQuotes, renderPage, csrfFor, buildCreate };
