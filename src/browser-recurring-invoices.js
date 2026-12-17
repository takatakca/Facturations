'use strict';

// OWNER-only page for recurring invoice templates. It only stores templates and
// creates DRAFTS: nothing here issues an invoice, sends an email or takes a payment.
// Each real issuance/delivery stays a separate, explicit OWNER approval.
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const { languageNav } = require('./browser-language');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml } = require('./dashboard-view');
const { torontoDate } = require('./recurring-scheduler');
const { occurrenceDate } = require('./recurring-schedule');
const { RecurringInvoiceError } = require('./recurring-invoice-store');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CSRF = /^[A-Za-z0-9_-]{43}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BYTES = 16384;
const FREQUENCIES = Object.freeze(['MONTHLY', 'QUARTERLY', 'ANNUAL']);
const CREATE_FIELDS = Object.freeze(['csrf', 'intent', 'customer', 'frequency', 'start', 'end', 'terms',
  'description', 'quantity', 'price', 'taxable', 'notes']);
const EVENT_FIELDS = Object.freeze(['csrf', 'intent', 'tid', 'event']);
const PLAN_FIELDS = Object.freeze(['csrf', 'intent']);
const MAX_TEMPLATES = 100; // Only the rendered list is capped, not the planning run.
const PLAN_ERRORS = Object.freeze({
  RECURRING_CUSTOMER_MISMATCH: 'customer',
  RECURRING_DRAFT_MISMATCH: 'draft',
  SNAPSHOT_INTEGRITY: 'integrity',
});
const TAXES = Object.freeze([
  Object.freeze({ code: 'TPS', label: 'TPS', rateMilliPercent: 5000 }),
  Object.freeze({ code: 'TVQ', label: 'TVQ', rateMilliPercent: 9975 }),
]);

const COPY = Object.freeze({
  fr: {
    title: 'Factures récurrentes', dashboard: 'Tableau de bord',
    notice: 'Un modèle récurrent ne produit que des BROUILLONS à la date prévue. Rien n’est émis, envoyé ni facturé automatiquement : chaque brouillon exige votre approbation d’émission, puis une autorisation d’envoi distincte.',
    new: 'Nouveau modèle', customer: 'Client', frequency: 'Fréquence', start: 'Première date', end: 'Dernière date (facultatif)',
    terms: 'Délai de paiement (jours)', description: 'Description de la ligne', quantity: 'Quantité', price: 'Prix unitaire ($ CAD)',
    taxable: 'Appliquer TPS 5 % et TVQ 9,975 %', notes: 'Notes (facultatif)', save: 'Enregistrer le modèle (brouillon)',
    list: 'Modèles', none: 'Aucun modèle.', total: 'Total par facture', status: 'État', drafts: 'Brouillons créés',
    noCustomer: 'Aucun client : créez-en un dans le répertoire clients.', plan: 'Créer les brouillons dus aujourd’hui', planHint: 'Crée seulement des brouillons pour les modèles approuvés dont la date est échue; relançable sans doublon.',
    oneLine: 'Une seule ligne par modèle dans cette version.',
    MONTHLY: 'Mensuelle', QUARTERLY: 'Trimestrielle', ANNUAL: 'Annuelle',
    CREATED: 'En attente d’approbation', APPROVED: 'Approuvé', PAUSED: 'En pause', STOPPED: 'Arrêté',
    APPROVE: 'Approuver', PAUSE: 'Mettre en pause', RESUME: 'Reprendre', STOP: 'Arrêter',
    done: 'Échéances traitées', doneNone: 'Aucune échéance à traiter.',
    err_customer: 'Les renseignements du client du modèle ne concordent pas.',
    err_draft: 'Le brouillon existant ne correspond pas à l’échéance prévue.',
    err_integrity: 'La vérification de l’intégrité du modèle a échoué.',
    partial: 'D’autres modèles ont pu être traités. Vérifiez les brouillons avant de relancer la planification.',
  },
  en: {
    title: 'Recurring invoices', dashboard: 'Dashboard',
    notice: 'A recurring template only produces DRAFTS on the scheduled date. Nothing is issued, emailed or charged automatically: each draft needs your issuance approval, then a separate delivery authorization.',
    new: 'New template', customer: 'Customer', frequency: 'Frequency', start: 'First date', end: 'Last date (optional)',
    terms: 'Payment terms (days)', description: 'Line description', quantity: 'Quantity', price: 'Unit price (CAD $)',
    taxable: 'Apply GST 5% and QST 9.975%', notes: 'Notes (optional)', save: 'Save template (draft)',
    list: 'Templates', none: 'No template.', total: 'Total per invoice', status: 'Status', drafts: 'Drafts created',
    noCustomer: 'No customer: create one in the customer directory.', plan: 'Create drafts due today', planHint: 'Only creates drafts for approved templates whose date has come; safe to repeat, no duplicates.',
    oneLine: 'One line per template in this version.',
    MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', ANNUAL: 'Annual',
    CREATED: 'Awaiting approval', APPROVED: 'Approved', PAUSED: 'Paused', STOPPED: 'Stopped',
    APPROVE: 'Approve', PAUSE: 'Pause', RESUME: 'Resume', STOP: 'Stop',
    done: 'Occurrences processed', doneNone: 'No occurrences to process.',
    err_customer: 'The details for the customer on the template do not match.',
    err_draft: 'The existing draft does not match the scheduled occurrence.',
    err_integrity: 'The template integrity check failed.',
    partial: 'Other templates may have been processed. Review the drafts before running the planner again.',
  },
  es: {
    title: 'Facturas recurrentes', dashboard: 'Panel de control',
    notice: 'Una plantilla recurrente solo genera BORRADORES en la fecha prevista. Nada se emite, envía ni cobra automáticamente: cada borrador requiere su aprobación de emisión y luego una autorización de envío distinta.',
    new: 'Nueva plantilla', customer: 'Cliente', frequency: 'Frecuencia', start: 'Primera fecha', end: 'Última fecha (opcional)',
    terms: 'Plazo de pago (días)', description: 'Descripción de la línea', quantity: 'Cantidad', price: 'Precio unitario ($ CAD)',
    taxable: 'Aplicar TPS 5 % y TVQ 9,975 %', notes: 'Notas (opcional)', save: 'Guardar plantilla (borrador)',
    list: 'Plantillas', none: 'Ninguna plantilla.', total: 'Total por factura', status: 'Estado', drafts: 'Borradores creados',
    noCustomer: 'Sin clientes: cree uno en el directorio de clientes.', plan: 'Crear los borradores que vencen hoy', planHint: 'Solo crea borradores de plantillas aprobadas cuya fecha ya llegó; repetible sin duplicados.',
    oneLine: 'Una sola línea por plantilla en esta versión.',
    MONTHLY: 'Mensual', QUARTERLY: 'Trimestral', ANNUAL: 'Anual',
    CREATED: 'Pendiente de aprobación', APPROVED: 'Aprobada', PAUSED: 'En pausa', STOPPED: 'Detenida',
    APPROVE: 'Aprobar', PAUSE: 'Pausar', RESUME: 'Reanudar', STOP: 'Detener',
    done: 'Vencimientos procesados', doneNone: 'No hay vencimientos que procesar.',
    err_customer: 'Los datos del cliente de la plantilla no coinciden.',
    err_draft: 'El borrador existente no coincide con el vencimiento previsto.',
    err_integrity: 'No se pudo verificar la integridad de la plantilla.',
    partial: 'Es posible que se hayan procesado otras plantillas. Revise los borradores antes de volver a ejecutar la planificación.',
  },
});
const HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
});
// Event buttons: which transitions the UI offers per current status.
const ACTIONS = Object.freeze({
  CREATED: [['APPROVED', 'APPROVE'], ['STOPPED', 'STOP']],
  APPROVED: [['PAUSED', 'PAUSE'], ['STOPPED', 'STOP']],
  PAUSED: [['APPROVED', 'RESUME'], ['STOPPED', 'STOP']],
  STOPPED: [],
});

function reply(res, status, type, body, extra = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, ...extra, 'Content-Type': type });
  res.end(body);
}
const deny = (res, status) => reply(res, status, 'text/plain; charset=utf-8', 'Recurring invoices unavailable');

function csrfFor(key, token) {
  return crypto.createHmac('sha256', key).update('facturations-recurring-v1:').update(token).digest('base64url');
}

function money(cents) { return (cents / 100).toFixed(2); }

function parseCents(value) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, frac = ''] = value.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

function addDays(day, days) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  // Extended ISO years would otherwise be truncated to a malformed date.
  if (d.getUTCFullYear() > 9999) throw 422;
  return d.toISOString().slice(0, 10);
}

function renderPage({ templates, customers, lang = 'fr', csrf, notice = null, error = null }) {
  if (!Object.hasOwn(COPY, lang) || !Array.isArray(templates) || !Array.isArray(customers) ||
      (error !== null && !Object.values(PLAN_ERRORS).includes(error)) ||
      templates.length > MAX_TEMPLATES || customers.length > 200 || !CSRF.test(csrf || '')) {
    throw new TypeError('Private recurring invoices page required');
  }
  const t = COPY[lang];
  const rows = templates.map((item) => {
    if (!UUID.test(item.id) || !ACTIONS[item.status]) throw new TypeError('Invalid template row');
    const buttons = ACTIONS[item.status].map(([event, label]) => `<form method="post" action="/internal/recurring?lang=${lang}" class="inline">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="EVENT"><input type="hidden" name="tid" value="${item.id}"><input type="hidden" name="event" value="${event}"><button type="submit" class="small">${t[label]}</button></form>`).join('');
    return `<tr><td>${escapeHtml(item.customerName)}</td><td>${t[item.frequency] || ''}</td><td>${escapeHtml(item.startDate)}${item.endDate ? ` → ${escapeHtml(item.endDate)}` : ''}</td><td>${item.totalCents === null ? '—' : `${money(item.totalCents)} $`}</td><td>${t[item.status]}</td><td>${item.draftsPlanned}</td><td>${buttons}</td></tr>`;
  }).join('');
  const options = customers.map((c) => {
    if (!UUID.test(c.id)) throw new TypeError('Invalid customer row');
    return `<option value="${c.id}">${escapeHtml(c.name)} — ${escapeHtml(c.email)}</option>`;
  }).join('');
  const form = customers.length === 0 ? `<p>${t.noCustomer}</p>` : `<form method="post" action="/internal/recurring?lang=${lang}" autocomplete="off">
<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="CREATE">
<label>${t.customer}<select name="customer" required>${options}</select></label>
<div class="grid"><label>${t.frequency}<select name="frequency">${FREQUENCIES.map(f => `<option value="${f}">${t[f]}</option>`).join('')}</select></label>
<label>${t.terms}<input name="terms" type="text" inputmode="numeric" pattern="[0-9]{1,2}" value="30" required></label></div>
<div class="grid"><label>${t.start}<input name="start" type="date" required></label><label>${t.end}<input name="end" type="date"></label></div>
<p class="muted">${t.oneLine}</p>
<label>${t.description}<input name="description" type="text" maxlength="250" required></label>
<div class="grid"><label>${t.quantity}<input name="quantity" type="text" inputmode="numeric" pattern="[0-9]{1,4}" value="1" required></label>
<label>${t.price}<input name="price" type="text" inputmode="decimal" pattern="[0-9]{1,7}([.][0-9]{1,2})?" required></label></div>
<label class="check"><input type="checkbox" name="taxable" value="1" checked> ${t.taxable}</label>
<label>${t.notes}<textarea name="notes" maxlength="1000" rows="3"></textarea></label>
<button type="submit">${t.save}</button></form>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title} — GROUPE TAKATAK</title><style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0}main{max-width:1080px;margin:auto;padding:clamp(18px,4vw,50px)}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px}.brand{font-weight:800;color:#164b9b;letter-spacing:.1em}nav{display:flex;gap:18px}a{color:#164b9b;font-weight:700}h1{font-size:clamp(1.8rem,4vw,2.7rem)}.panel{background:#fff;border:1px solid #dce5ef;border-radius:16px;padding:clamp(18px,3vw,30px);margin:20px 0}.notice{border-left:4px solid #164b9b;background:#eaf1ff;padding:16px;border-radius:8px;line-height:1.5}.ok{border-left-color:#1a7f4b;background:#e8f6ee}.muted{color:#5a6b85}label{font-weight:650;display:block;margin-top:16px}.check{font-weight:500}input:not([type=checkbox]),select,textarea{display:block;width:100%;padding:11px;margin-top:5px;border:1px solid #b3c2d6;border-radius:8px;font:inherit}button{background:#164b9b;color:#fff;border:0;border-radius:9px;padding:12px 18px;margin-top:20px;font:inherit;font-weight:700;cursor:pointer}button.small{padding:7px 10px;margin:2px;font-size:.9rem}form.inline{display:inline}a:focus-visible,input:focus-visible,button:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #3567b7;outline-offset:3px}table{border-collapse:collapse;width:100%;min-width:700px}th,td{text-align:left;border-bottom:1px solid #e2e9f2;padding:12px;vertical-align:middle}.scroll{overflow-x:auto}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}@media(max-width:650px){.grid{grid-template-columns:1fr}}
</style></head><body><main><header><div class="brand">GROUPE TAKATAK</div><nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a>${languageNav('/internal/recurring', lang, null)}</nav></header><h1>${t.title}</h1><p class="notice">${t.notice}</p>${error ? `<p class="notice" role="alert">${escapeHtml(t['err_' + error])} ${escapeHtml(t.partial)}</p>` : notice ? `<p class="notice ok" role="status">${escapeHtml(notice)}</p>` : ''}
<section class="panel"><h2>${t.new}</h2>${form}</section>
<section class="panel"><h2>${t.list}</h2><div class="scroll"><table><thead><tr><th>${t.customer}</th><th>${t.frequency}</th><th>${t.start}</th><th>${t.total}</th><th>${t.status}</th><th>${t.drafts}</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="7">${t.none}</td></tr>`}</tbody></table></div>
<form method="post" action="/internal/recurring?lang=${lang}"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="intent" value="PLAN"><p class="muted">${t.planHint}</p><button type="submit">${t.plan}</button></form></section></main></body></html>`;
}

function sameOrigin(req, origin) {
  return req.headers.origin === origin && req.headers.host === new URL(origin).host &&
    (req.headers['sec-fetch-site'] === undefined || req.headers['sec-fetch-site'] === 'same-origin');
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    let done = false;
    let size = 0;
    const chunks = [];
    const fail = (status) => { if (done) return; done = true; req.resume(); reject(status); };
    const length = req.headers['content-length'];
    if (length !== undefined && (!/^[0-9]+$/.test(length) || Number(length) > MAX_BYTES)) return fail(413);
    req.on('data', (chunk) => { if (done) return; size += chunk.length; if (size > MAX_BYTES) return fail(413); chunks.push(chunk); });
    req.on('aborted', () => fail(400));
    req.on('error', () => fail(400));
    req.on('close', () => { if (!req.complete) fail(400); });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { resolve(new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))); }
      catch { reject(422); }
    });
  });
}

// Every listed field exactly once, except `taxable` and `end`/`notes` which may be absent or empty.
function strictForm(params, fields, optional = []) {
  const allowed = [...fields, ...optional];
  if ([...params.keys()].some(key => !allowed.includes(key))) throw 422;
  for (const field of fields) if (params.getAll(field).length !== 1) throw 422;
  for (const field of optional) if (params.getAll(field).length > 1) throw 422;
  return params;
}

function buildCreate(params, customers) {
  strictForm(params, CREATE_FIELDS.filter(f => !['taxable', 'end', 'notes'].includes(f)), ['taxable', 'end', 'notes']);
  const customerId = params.get('customer');
  const customer = UUID.test(customerId) ? customers.find(c => c.id === customerId.toLowerCase()) : null;
  const frequency = params.get('frequency');
  const start = params.get('start');
  const end = params.get('end') || null;
  const terms = params.get('terms');
  const quantity = params.get('quantity');
  const cents = parseCents(params.get('price'));
  const taxable = params.get('taxable');
  if (!customer || !FREQUENCIES.includes(frequency) || !DAY.test(start) || (end !== null && (!DAY.test(end) || end < start)) ||
      !/^\d{1,2}$/.test(terms) || !/^\d{1,4}$/.test(quantity) || cents === null || ![null, '1'].includes(taxable)) throw 422;
  // Apply the store's calendar rules before Date can normalize an impossible day.
  try {
    occurrenceDate(start, frequency, 0);
    if (end !== null) occurrenceDate(end, frequency, 0);
  } catch (error) {
    if (error instanceof RangeError) throw 422;
    throw error;
  }
  return {
    customerId: customer.id, frequency, startDate: start, endDate: end,
    payload: {
      currency: 'CAD',
      customer: { name: customer.name, email: customer.email, address: customer.address || null },
      invoiceDate: start, dueDate: addDays(start, Number(terms)),
      notes: params.get('notes') || null,
      lines: [{ description: params.get('description'), quantity: Number(quantity), unitPriceCents: cents,
        discountCents: 0, taxable: taxable === '1' }],
      taxes: taxable === '1' ? TAXES.map(tax => ({ ...tax })) : [],
    },
  };
}

function attachBrowserRecurringInvoices(server, { origin, businessId, encryptionKeyHex, staffAuthStore, recurringStore, customerDirectory, now = () => new Date() }) {
  let valid = false;
  try { valid = new URL(origin).origin === origin && origin.startsWith('https://'); } catch { /* invalid origin */ }
  if (!server || typeof server.listeners !== 'function' || server.listeners('request').length !== 1 || !valid ||
      !businessId || !(/^[a-f0-9]{64}$/i).test(encryptionKeyHex || '') ||
      !staffAuthStore || typeof staffAuthStore.getSession !== 'function' ||
      !recurringStore || !['listTemplates', 'createTemplate', 'recordTemplateEvent', 'planDueDrafts'].every(x => typeof recurringStore[x] === 'function') ||
      !customerDirectory || typeof customerDirectory.listCustomers !== 'function') {
    throw new TypeError('Recurring invoices require dedicated owner and DB configuration');
  }
  const key = crypto.createHmac('sha256', Buffer.from(encryptionKeyHex, 'hex'))
    .update('facturations-recurring-csrf-key-v1').digest();
  const previous = server.listeners('request')[0];
  server.removeListener('request', previous);
  const loadCustomers = async () => (await customerDirectory.listCustomers({ page: 1, pageSize: 200, offset: 0, search: null })).customers;
  server.on('request', async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return previous(req, res); }
    if (url.pathname !== '/internal/recurring') return previous(req, res);
    if (!['GET', 'POST'].includes(req.method)) return deny(res, 405);
    if (url.hash || [...url.searchParams.keys()].some(k => !['lang', 'done', 'err'].includes(k) || url.searchParams.getAll(k).length !== 1)) return deny(res, 422);
    const lang = url.searchParams.get('lang') || 'fr';
    const done = url.searchParams.get('done');
    const error = url.searchParams.get('err');
    if (!Object.hasOwn(COPY, lang) || (error !== null && (!Object.values(PLAN_ERRORS).includes(error) || done !== null)) ||
        (done !== null && (!/^(?:0|[1-9]\d{0,9})$/.test(done) || Number(done) > 0xffffffff))) return deny(res, 422);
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
        const [templates, customers] = await Promise.all([recurringStore.listTemplates(access), loadCustomers()]);
        const notice = done === null ? null : (Number(done) > 0 ? `${COPY[lang].done} (${Number(done)})` : COPY[lang].doneNone);
        return reply(res, 200, 'text/html; charset=utf-8', renderPage({ templates, customers, lang, csrf, notice, error }));
      }
      const params = await readForm(req);
      const supplied = params.get('csrf');
      if (!CSRF.test(supplied || '') || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(csrf))) return deny(res, 403);
      const intent = params.get('intent');
      const back = (extra = '') => reply(res, 303, 'text/plain; charset=utf-8', '', { Location: `/internal/recurring?lang=${lang}${extra}` });
      if (intent === 'CREATE') {
        const input = buildCreate(params, await loadCustomers());
        await recurringStore.createTemplate({ ...access, ...input });
        return back();
      }
      if (intent === 'EVENT') {
        strictForm(params, EVENT_FIELDS);
        const event = params.get('event');
        if (!UUID.test(params.get('tid')) || !['APPROVED', 'PAUSED', 'STOPPED'].includes(event)) return deny(res, 422);
        await recurringStore.recordTemplateEvent({ ...access, templateId: params.get('tid'), eventType: event });
        return back();
      }
      if (intent === 'PLAN') {
        strictForm(params, PLAN_FIELDS);
        try {
          const processed = await recurringStore.planDueDrafts({ ...access, asOf: torontoDate(now()) });
          return back(`&done=${processed.length}`);
        } catch (failure) {
          if (failure instanceof RecurringInvoiceError && [409, 503].includes(failure.statusCode) &&
              Object.hasOwn(PLAN_ERRORS, failure.code)) return back(`&err=${PLAN_ERRORS[failure.code]}`);
          throw failure;
        }
      }
      return deny(res, 422);
    } catch (error) {
      if (error instanceof RecurringInvoiceError && [401, 403, 404, 409, 422].includes(error.statusCode)) return deny(res, error.statusCode);
      if ([400, 413, 422].includes(error)) return deny(res, error);
      return deny(res, 503);
    }
  });
  return server;
}

module.exports = { attachBrowserRecurringInvoices, renderPage, csrfFor, buildCreate, parseCents, shared: { HEADERS, TAXES, readForm, sameOrigin, strictForm, addDays } };
