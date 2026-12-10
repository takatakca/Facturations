'use strict';

// OWNER-only READ-ONLY overview (GET only). Nothing is sent, issued, charged or written; no reminder is
// created. Figures come from issued invoices and recorded payment evidence and are indicative.
const { languageNav } = require('./browser-language');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml } = require('./dashboard-view');
const { shared } = require('./browser-recurring-invoices');
const { torontoDate } = require('./recurring-scheduler');
const { ReportsStoreError } = require('./reports-store');
const { computeOverview } = require('./overview');
const { money } = require('./browser-reports');
const { HEADERS } = shared;

const COPY = Object.freeze({
  fr: { title: 'Vue d’ensemble (lecture seule)', dashboard: 'Tableau de bord', reports: 'Rapports', notice: 'Lecture seule : cette page n’envoie rien, n’émet rien, ne crée aucun rappel et n’écrit rien. Montants indicatifs, issus des factures émises et des preuves de paiement enregistrées.',
    month: 'Mois en cours', sales: 'Ventes (avant taxes)', tax: 'Taxes facturées', invoices: 'Factures émises', payments: 'Paiements reçus', refunds: 'Remboursements',
    ar: 'À recevoir', outstanding: 'Total à recevoir', overdue: 'dont en retard', overdueCount: 'Factures en retard', noEvidence: 'Sans preuve de paiement (ne veut pas dire impayée)',
    review: 'À réviser', drafts: 'Brouillons en attente de votre revue', recurring: 'Modèles récurrents approuvés', recurringDrafts: 'Brouillons créés par récurrence (total)',
    nDrafts: 'Des brouillons attendent votre revue : rien n’a été émis ni envoyé.', nOverdue: 'Des factures sont en retard : aucun rappel n’est envoyé sans votre décision.', none: 'Rien à signaler.', error: 'Vue d’ensemble indisponible.' },
  en: { title: 'Overview (read-only)', dashboard: 'Dashboard', reports: 'Reports', notice: 'Read-only: this page sends nothing, issues nothing, creates no reminder and writes nothing. Figures are indicative, from issued invoices and recorded payment evidence.',
    month: 'This month', sales: 'Sales (before tax)', tax: 'Tax billed', invoices: 'Invoices issued', payments: 'Payments received', refunds: 'Refunds',
    ar: 'Receivable', outstanding: 'Total receivable', overdue: 'of which overdue', overdueCount: 'Overdue invoices', noEvidence: 'No payment evidence (does not mean unpaid)',
    review: 'To review', drafts: 'Drafts awaiting your review', recurring: 'Approved recurring templates', recurringDrafts: 'Drafts created by recurrence (total)',
    nDrafts: 'Drafts are waiting for your review: nothing has been issued or sent.', nOverdue: 'Some invoices are overdue: no reminder is sent without your decision.', none: 'Nothing to report.', error: 'Overview unavailable.' },
  es: { title: 'Resumen (solo lectura)', dashboard: 'Panel', reports: 'Informes', notice: 'Solo lectura: esta página no envía, no emite, no crea recordatorios y no escribe. Importes indicativos, de facturas emitidas y pagos registrados.',
    month: 'Mes en curso', sales: 'Ventas (sin impuestos)', tax: 'Impuestos facturados', invoices: 'Facturas emitidas', payments: 'Pagos recibidos', refunds: 'Reembolsos',
    ar: 'Por cobrar', outstanding: 'Total por cobrar', overdue: 'de los cuales vencido', overdueCount: 'Facturas vencidas', noEvidence: 'Sin prueba de pago (no significa impagada)',
    review: 'Por revisar', drafts: 'Borradores pendientes de su revisión', recurring: 'Plantillas recurrentes aprobadas', recurringDrafts: 'Borradores creados por recurrencia (total)',
    nDrafts: 'Hay borradores pendientes de revisión: no se ha emitido ni enviado nada.', nOverdue: 'Hay facturas vencidas: no se envía ningún recordatorio sin su decisión.', none: 'Nada que señalar.', error: 'Resumen no disponible.' },
});

function renderPage({ overview, lang = 'fr', error = false }) {
  const t = COPY[lang];
  const card = (label, value) => `<div class="metric"><span class="label">${label}</span><strong>${value}</strong></div>`;
  let body = '';
  if (overview) {
    const o = overview;
    const notes = o.notices.map((n) => `<li>${n === 'DRAFTS_AWAIT_REVIEW' ? t.nDrafts : t.nOverdue}</li>`).join('');
    body = `<section class="panel"><h2>${t.review}</h2>${notes ? `<ul class="notices">${notes}</ul>` : `<p>${t.none}</p>`}<div class="grid">${card(t.drafts, o.draftsAwaitingReview)}${card(t.recurring, o.recurringApprovedTemplates)}${card(t.recurringDrafts, o.recurringDraftsCreated)}</div></section>
<section class="panel"><h2>${t.month} (${escapeHtml(o.period.from)} → ${escapeHtml(o.period.to)})</h2><div class="grid">${card(t.sales, money(o.monthSalesCents))}${card(t.tax, money(o.monthTaxBilledCents))}${card(t.invoices, o.monthInvoiceCount)}${card(t.payments, money(o.monthPaymentsCents))}${card(t.refunds, money(o.monthRefundsCents))}</div></section>
<section class="panel"><h2>${t.ar}</h2><div class="grid">${card(t.outstanding, money(o.outstandingCents))}${card(t.overdue, money(o.overdueCents))}${card(t.overdueCount, o.overdueCount)}${card(t.noEvidence, o.invoicesWithoutPaymentEvidence)}</div></section>`;
  } else if (error) body = `<p role="alert" class="notice">${t.error}</p>`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title} — GROUPE TAKATAK</title><style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0}main{max-width:1000px;margin:auto;padding:clamp(18px,4vw,50px)}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-bottom:18px}.brand{font-weight:800;color:#1255ff}nav{display:flex;gap:12px;flex-wrap:wrap}a{color:#0b3fb8;font-weight:700}h1{font-size:clamp(1.6rem,5vw,2.4rem)}.notice{background:#e8f0ff;border-left:4px solid #1255ff;padding:12px;border-radius:8px}.panel{background:#fff;border:1px solid #dce5ef;border-radius:14px;padding:18px;margin:16px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}.metric{border:1px solid #dce5ef;border-radius:10px;padding:12px}.label{display:block;color:#52647c;font-size:.9rem}.metric strong{font-size:1.4rem}.notices{padding-left:20px}
</style></head><body><main><header><div class="brand">GROUPE TAKATAK</div><nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a><a href="/internal/reports?lang=${lang}">${t.reports}</a>${languageNav('/internal/overview', lang, null)}</nav></header><h1>${t.title}</h1><p class="notice">${t.notice}</p>${body}</main></body></html>`;
}

function reply(res, status, type, body) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, 'Content-Type': type });
  res.end(body);
}
const deny = (res, status) => reply(res, status, 'text/plain; charset=utf-8', 'Overview unavailable');

function attachBrowserOverview(server, { origin, businessId, staffAuthStore, reportsStore, recurringStore, dashboardStore, now = () => new Date() }) {
  let valid = false;
  try { valid = new URL(origin).origin === origin && origin.startsWith('https://'); } catch { /* invalid origin */ }
  if (!server || typeof server.listeners !== 'function' || server.listeners('request').length !== 1 || !valid || !businessId ||
      !staffAuthStore || typeof staffAuthStore.getSession !== 'function' || !reportsStore || typeof reportsStore.getReports !== 'function' ||
      !recurringStore || typeof recurringStore.listTemplates !== 'function' || !dashboardStore || typeof dashboardStore.getSummary !== 'function') {
    throw new TypeError('Overview requires dedicated owner and DB configuration');
  }
  const previous = server.listeners('request')[0];
  server.removeListener('request', previous);
  server.on('request', async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return previous(req, res); }
    if (url.pathname !== '/internal/overview') return previous(req, res);
    if (req.method !== 'GET') return deny(res, 405);
    if (url.hash || [...url.searchParams.keys()].some((k) => k !== 'lang' || url.searchParams.getAll(k).length !== 1)) return deny(res, 422);
    const lang = url.searchParams.get('lang') || 'fr';
    if (!Object.hasOwn(COPY, lang)) return deny(res, 422);
    if (req.headers.authorization !== undefined || req.headers['x-admin-key'] !== undefined) return deny(res, 401);
    const token = readStaffSessionCookie(req.headers.cookie);
    if (!token) return deny(res, 401);
    try {
      const owner = await staffAuthStore.getSession(token);
      if (!owner || owner.businessId !== businessId) return deny(res, 401);
      if (owner.role !== 'OWNER') return deny(res, 403);
      const today = torontoDate(now());
      const access = { sessionToken: token, ownerId: owner.id };
      const [reports, templates, summary] = await Promise.all([
        reportsStore.getReports({ ...access, from: `${today.slice(0, 8)}01`, to: today, asOf: today }),
        recurringStore.listTemplates(access),
        dashboardStore.getSummary(),
      ]);
      return reply(res, 200, 'text/html; charset=utf-8', renderPage({ overview: computeOverview({ reports, templates, summary }), lang }));
    } catch (error) {
      if (error && [401, 403].includes(error.statusCode)) return deny(res, error.statusCode);
      if (error instanceof ReportsStoreError || error) return reply(res, 503, 'text/html; charset=utf-8', renderPage({ overview: null, lang, error: true }));
      return deny(res, 503);
    }
  });
}

module.exports = { attachBrowserOverview, renderPage, COPY };
