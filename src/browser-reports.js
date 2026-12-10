'use strict';

// OWNER-only READ-ONLY page: TPS/TVQ, receivables aging, cash flow, sales by client.
// GET only: no form, no POST, nothing is sent, issued, charged or written. Figures are
// indicative (recorded evidence only) and are not a tax return or accounting advice.
const { languageNav } = require('./browser-language');
const { readStaffSessionCookie } = require('./staff-session-cookie');
const { escapeHtml } = require('./dashboard-view');
const { shared } = require('./browser-recurring-invoices');
const { torontoDate } = require('./recurring-scheduler');
const { ReportsStoreError } = require('./reports-store');
const { dayNumber } = require('./sales-reports');
const { buildCsv, REPORTS: CSV_REPORTS } = require('./report-csv');

const { HEADERS } = shared;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const COPY = Object.freeze({
  fr: {
    title: 'Rapports (lecture seule)', dashboard: 'Tableau de bord',
    notice: 'Lecture seule : cette page n’envoie rien, n’émet rien, ne prélève rien et n’écrit rien. Les montants viennent des factures émises et des preuves de paiement enregistrées; ils sont indicatifs et ne constituent ni une déclaration de taxes ni un avis comptable.',
    from: 'Du', to: 'Au', asOf: 'Solde au', apply: 'Afficher', none: 'Aucune donnée.',
    taxTitle: 'Taxes de vente (TPS / TVQ)', taxNote: 'Taxes facturées selon la date de facture; taxes payées selon les dépenses approuvées. Remboursements non déduits; admissibilité aux crédits non évaluée; validation fiscale humaine requise.',
    sales: 'Ventes (avant taxes)', taxable: 'Ventes taxables', invoices: 'Factures', collected: 'Taxes facturées', paidExp: 'Taxes payées (dépenses approuvées)', net: 'Écart indicatif (facturé − payé)',
    agingTitle: 'Comptes à recevoir (vieillissement)', agingNote: 'Solde = total facturé − paiements nets enregistrés. « Sans preuve de paiement » ne veut pas dire impayée.',
    current: 'Non échu', d1_30: '1–30 j', d31_60: '31–60 j', d61_90: '61–90 j', d90_plus: '90 j +', outstanding: 'Total à recevoir', credits: 'Crédits (trop-perçus)', noEvidence: 'Factures sans preuve de paiement', due: 'Échéance', late: 'Jours de retard', balance: 'Solde', client: 'Client',
    cashTitle: 'Flux de trésorerie', cashNote: 'Deux vues séparées à ne pas additionner : paiements clients enregistrés, et mouvements des fichiers bancaires CSV importés.',
    month: 'Mois', receipts: 'Paiements reçus', refunds: 'Remboursements', bankIn: 'Banque : entrées', bankOut: 'Banque : sorties', total: 'Total',
    clientsTitle: 'Ventes par client', count: 'Factures', invoiced: 'Facturé (taxes incl.)', paid: 'Payé (net)',
    productsTitle: 'Ventes par produit ou service', productsNote: 'Regroupé par description de ligne (les lignes de facture ne portent pas d’identifiant de catalogue).', product: 'Produit / service', qty: 'Quantité', noLines: 'Factures sans détail de lignes (non comptées) :',
    proposalsTitle: 'Écritures de revenus proposées (aperçu, rien n’est comptabilisé)', proposalsNote: 'Aperçu équilibré par facture émise. Les rôles ci-dessous ne sont pas des comptes : l’association aux comptes et la règle de comptabilisation exigent l’approbation du propriétaire et d’un comptable avant tout posting.', role_RECEIVABLE: 'Comptes clients', role_REVENUE: 'Revenus', role_TPS_PAYABLE: 'TPS à payer', role_TVQ_PAYABLE: 'TVQ à payer', debit: 'Débit', credit: 'Crédit', refused: 'Factures refusées (taxe non prise en charge ou écriture déséquilibrée) :', date: 'Date',
    stTitle: 'Relevés de compte client', stNote: 'Pour chaque client : solde d’ouverture, factures, paiements vérifiés et remboursements de la période, avec solde courant. Rien n’est envoyé au client.', opening: 'Ouverture', closing: 'Fermeture', kind_INVOICE: 'Facture', kind_PAYMENT: 'Paiement', kind_REFUND: 'Remboursement', csv_statements: 'Relevés',
    csv: 'Exporter (CSV)', csv_tax: 'TPS/TVQ', csv_receivables: 'À recevoir', csv_cashflow: 'Flux de trésorerie', csv_clients: 'Clients', csv_products: 'Produits', csv_proposals: 'Écritures proposées',
    synthetic: 'Preuves de test exclues des montants :', err_period: 'Période invalide (dates réelles, du ≤ au, 24 mois maximum pour le flux de trésorerie).', err_large: 'Trop de lignes pour ce rapport : réduisez la période ou contactez l’administrateur.',
  },
  en: {
    title: 'Reports (read-only)', dashboard: 'Dashboard',
    notice: 'Read-only: this page sends nothing, issues nothing, charges nothing and writes nothing. Amounts come from issued invoices and recorded payment evidence; they are indicative and are neither a tax return nor accounting advice.',
    from: 'From', to: 'To', asOf: 'Balance as of', apply: 'Show', none: 'No data.',
    taxTitle: 'Sales taxes (GST / QST)', taxNote: 'Taxes billed by invoice date; taxes paid from approved expenses. Refunds are not netted; credit eligibility is not assessed; human tax review required.',
    sales: 'Sales (before tax)', taxable: 'Taxable sales', invoices: 'Invoices', collected: 'Taxes billed', paidExp: 'Taxes paid (approved expenses)', net: 'Indicative difference (billed − paid)',
    agingTitle: 'Accounts receivable (aging)', agingNote: 'Balance = invoiced total − recorded net payments. “No payment evidence” does not mean unpaid.',
    current: 'Not yet due', d1_30: '1–30 d', d31_60: '31–60 d', d61_90: '61–90 d', d90_plus: '90 d +', outstanding: 'Total receivable', credits: 'Credits (overpayments)', noEvidence: 'Invoices with no payment evidence', due: 'Due', late: 'Days late', balance: 'Balance', client: 'Client',
    cashTitle: 'Cash flow', cashNote: 'Two separate views, do not add them: recorded customer payments, and movements from imported bank CSV files.',
    month: 'Month', receipts: 'Payments received', refunds: 'Refunds', bankIn: 'Bank: inflows', bankOut: 'Bank: outflows', total: 'Total',
    clientsTitle: 'Sales by client', count: 'Invoices', invoiced: 'Invoiced (tax incl.)', paid: 'Paid (net)',
    productsTitle: 'Sales by product or service', productsNote: 'Grouped by line description (invoice lines carry no catalog id).', product: 'Product / service', qty: 'Quantity', noLines: 'Invoices without line detail (not counted):',
    proposalsTitle: 'Proposed revenue entries (preview, nothing is posted)', proposalsNote: 'Balanced preview per issued invoice. The roles below are not accounts: account mapping and the recognition rule need owner and accountant approval before any posting.', role_RECEIVABLE: 'Accounts receivable', role_REVENUE: 'Revenue', role_TPS_PAYABLE: 'GST payable', role_TVQ_PAYABLE: 'QST payable', debit: 'Debit', credit: 'Credit', refused: 'Invoices refused (unsupported tax or unbalanced entry):', date: 'Date',
    stTitle: 'Customer account statements', stNote: 'Per customer: opening balance, invoices, verified payments and refunds in the period, with running balance. Nothing is sent to the customer.', opening: 'Opening', closing: 'Closing', kind_INVOICE: 'Invoice', kind_PAYMENT: 'Payment', kind_REFUND: 'Refund', csv_statements: 'Statements',
    csv: 'Export (CSV)', csv_tax: 'TPS/TVQ', csv_receivables: 'Receivables', csv_cashflow: 'Cash flow', csv_clients: 'Clients', csv_products: 'Products', csv_proposals: 'Proposed entries',
    synthetic: 'Test evidence excluded from amounts:', err_period: 'Invalid period (real dates, from ≤ to, 24 months maximum for cash flow).', err_large: 'Too many rows for this report: shorten the period or contact the administrator.',
  },
  es: {
    title: 'Informes (solo lectura)', dashboard: 'Panel',
    notice: 'Solo lectura: esta página no envía nada, no emite nada, no cobra nada y no escribe nada. Los importes provienen de facturas emitidas y pruebas de pago registradas; son indicativos y no constituyen una declaración de impuestos ni asesoría contable.',
    from: 'Desde', to: 'Hasta', asOf: 'Saldo al', apply: 'Mostrar', none: 'Sin datos.',
    taxTitle: 'Impuestos de venta (TPS / TVQ)', taxNote: 'Impuestos facturados por fecha de factura; impuestos pagados según gastos aprobados. Reembolsos no deducidos; elegibilidad de créditos no evaluada; requiere revisión fiscal humana.',
    sales: 'Ventas (antes de impuestos)', taxable: 'Ventas gravables', invoices: 'Facturas', collected: 'Impuestos facturados', paidExp: 'Impuestos pagados (gastos aprobados)', net: 'Diferencia indicativa (facturado − pagado)',
    agingTitle: 'Cuentas por cobrar (antigüedad)', agingNote: 'Saldo = total facturado − pagos netos registrados. «Sin prueba de pago» no significa impagada.',
    current: 'No vencido', d1_30: '1–30 d', d31_60: '31–60 d', d61_90: '61–90 d', d90_plus: '90 d +', outstanding: 'Total por cobrar', credits: 'Créditos (cobros en exceso)', noEvidence: 'Facturas sin prueba de pago', due: 'Vence', late: 'Días de atraso', balance: 'Saldo', client: 'Cliente',
    cashTitle: 'Flujo de caja', cashNote: 'Dos vistas separadas que no deben sumarse: pagos de clientes registrados y movimientos de archivos bancarios CSV importados.',
    month: 'Mes', receipts: 'Pagos recibidos', refunds: 'Reembolsos', bankIn: 'Banco: entradas', bankOut: 'Banco: salidas', total: 'Total',
    clientsTitle: 'Ventas por cliente', count: 'Facturas', invoiced: 'Facturado (con impuestos)', paid: 'Pagado (neto)',
    productsTitle: 'Ventas por producto o servicio', productsNote: 'Agrupado por descripción de línea (las líneas de factura no llevan identificador de catálogo).', product: 'Producto / servicio', qty: 'Cantidad', noLines: 'Facturas sin detalle de líneas (no contadas):',
    proposalsTitle: 'Asientos de ingresos propuestos (vista previa, nada se contabiliza)', proposalsNote: 'Vista previa equilibrada por factura emitida. Los roles siguientes no son cuentas: la asignación de cuentas y la regla de reconocimiento requieren aprobación del propietario y de un contador antes de cualquier registro.', role_RECEIVABLE: 'Cuentas por cobrar', role_REVENUE: 'Ingresos', role_TPS_PAYABLE: 'TPS por pagar', role_TVQ_PAYABLE: 'TVQ por pagar', debit: 'Débito', credit: 'Crédito', refused: 'Facturas rechazadas (impuesto no admitido o asiento desequilibrado):', date: 'Fecha',
    stTitle: 'Estados de cuenta de clientes', stNote: 'Por cliente: saldo inicial, facturas, pagos verificados y reembolsos del periodo, con saldo acumulado. No se envía nada al cliente.', opening: 'Inicial', closing: 'Final', kind_INVOICE: 'Factura', kind_PAYMENT: 'Pago', kind_REFUND: 'Reembolso', csv_statements: 'Estados de cuenta',
    csv: 'Exportar (CSV)', csv_tax: 'TPS/TVQ', csv_receivables: 'Por cobrar', csv_cashflow: 'Flujo de caja', csv_clients: 'Clientes', csv_products: 'Productos', csv_proposals: 'Asientos propuestos',
    synthetic: 'Pruebas de ensayo excluidas de los importes:', err_period: 'Período no válido (fechas reales, desde ≤ hasta, máximo 24 meses para el flujo de caja).', err_large: 'Demasiadas filas para este informe: acorte el período o contacte al administrador.',
  },
});

function money(c) {
  if (!Number.isSafeInteger(c)) throw new TypeError('Invalid amount');
  const sign = c < 0 ? '−' : '';
  const a = Math.abs(c);
  return `${sign}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')} $`;
}
const m = (c) => escapeHtml(money(c));

function renderPage({ reports, lang = 'fr', from, to, asOf, error = null }) {
  if (!Object.hasOwn(COPY, lang) || !DAY.test(from || '') || !DAY.test(to || '') || !DAY.test(asOf || '') ||
      (error !== null && !['period', 'large'].includes(error))) throw new TypeError('Private reports page required');
  const t = COPY[lang];
  const form = `<form method="get" action="/internal/reports" class="filters"><input type="hidden" name="lang" value="${lang}">
<label>${t.from}<input type="date" name="from" value="${from}" required></label><label>${t.to}<input type="date" name="to" value="${to}" required></label>
<label>${t.asOf}<input type="date" name="asOf" value="${asOf}" required></label><button type="submit">${t.apply}</button></form>`;
  const exportLinks = reports ? `<p class="exports">${t.csv} : ${CSV_REPORTS.map((r) => `<a href="/internal/reports.csv?report=${r}&amp;from=${from}&amp;to=${to}&amp;asOf=${asOf}">${t['csv_' + r]}</a>`).join(' · ')}</p>` : '';
  let body = '';
  if (reports) {
    const { tax, receivables: ar, cashFlow: cf, salesByClient: sc } = reports;
    const synth = ar.excludedSyntheticEvidence + cf.excludedSyntheticEvidence + sc.excludedSyntheticEvidence;
    const cell = (label, value) => `<td data-l="${escapeHtml(label)}">${value}</td>`;
    body += `<section class="panel"><h2>${t.taxTitle}</h2><p class="muted">${t.taxNote}</p><div class="scroll"><table><thead><tr><th></th><th>TPS</th><th>TVQ</th></tr></thead><tbody>
<tr><th>${t.collected}</th>${cell('TPS', m(tax.collected.tpsCents))}${cell('TVQ', m(tax.collected.tvqCents))}</tr>
<tr><th>${t.paidExp}</th>${cell('TPS', m(tax.paidOnApprovedExpenses.tpsCents))}${cell('TVQ', m(tax.paidOnApprovedExpenses.tvqCents))}</tr>
<tr><th>${t.net}</th>${cell('TPS', m(tax.indicativeNet.tpsCents))}${cell('TVQ', m(tax.indicativeNet.tvqCents))}</tr></tbody></table></div>
<p>${t.invoices}: ${tax.invoiceCount} · ${t.sales}: ${m(tax.salesCents)} · ${t.taxable}: ${m(tax.taxableSalesCents)}</p>${tax.collected.other.length ? `<p>${tax.collected.other.map((o) => `${escapeHtml(o.code)}: ${m(o.amountCents)}`).join(' · ')}</p>` : ''}</section>`;
    const b = ar.buckets;
    const lines = ar.lines.slice(0, 200).map((l) => `<tr><td data-l="${t.client}">${escapeHtml(l.customerName)}</td><td data-l="${t.due}">${escapeHtml(l.dueDate)}</td><td data-l="${t.late}">${Math.max(l.daysPastDue, 0)}</td><td data-l="${t.balance}">${m(l.balanceCents)}</td></tr>`).join('');
    body += `<section class="panel"><h2>${t.agingTitle}</h2><p class="muted">${t.agingNote}</p><div class="scroll"><table><thead><tr><th>${t.current}</th><th>${t.d1_30}</th><th>${t.d31_60}</th><th>${t.d61_90}</th><th>${t.d90_plus}</th><th>${t.outstanding}</th></tr></thead><tbody>
<tr>${cell(t.current, m(b.CURRENT))}${cell(t.d1_30, m(b.D1_30))}${cell(t.d31_60, m(b.D31_60))}${cell(t.d61_90, m(b.D61_90))}${cell(t.d90_plus, m(b.D90_PLUS))}${cell(t.outstanding, m(ar.outstandingCents))}</tr></tbody></table></div>
<p>${t.credits}: ${m(ar.creditsCents)} · ${t.noEvidence}: ${ar.invoicesWithoutPaymentEvidence}</p>
<div class="scroll"><table><thead><tr><th>${t.client}</th><th>${t.due}</th><th>${t.late}</th><th>${t.balance}</th></tr></thead><tbody>${lines || `<tr><td colspan="4">${t.none}</td></tr>`}</tbody></table></div></section>`;
    const months = cf.months.map((x) => `<tr>${cell(t.month, escapeHtml(x.month))}${cell(t.receipts, m(x.customerReceiptsCents))}${cell(t.refunds, m(x.customerRefundsCents))}${cell(t.bankIn, m(x.bankInflowCents))}${cell(t.bankOut, m(x.bankOutflowCents))}</tr>`).join('');
    body += `<section class="panel"><h2>${t.cashTitle}</h2><p class="muted">${t.cashNote}</p><div class="scroll"><table><thead><tr><th>${t.month}</th><th>${t.receipts}</th><th>${t.refunds}</th><th>${t.bankIn}</th><th>${t.bankOut}</th></tr></thead><tbody>${months}
<tr class="total"><td><strong>${t.total}</strong></td>${cell(t.receipts, m(cf.totals.customerReceiptsCents))}${cell(t.refunds, m(cf.totals.customerRefundsCents))}${cell(t.bankIn, m(cf.totals.bankInflowCents))}${cell(t.bankOut, m(cf.totals.bankOutflowCents))}</tr></tbody></table></div></section>`;
    const clients = sc.clients.slice(0, 200).map((c) => `<tr>${cell(t.client, escapeHtml(c.customerName))}${cell(t.count, c.invoiceCount)}${cell(t.sales, m(c.salesCents))}${cell(t.invoiced, m(c.invoicedCents))}${cell(t.paid, m(c.netPaidCents))}${cell(t.balance, m(c.balanceCents))}</tr>`).join('');
    body += `<section class="panel"><h2>${t.clientsTitle}</h2><div class="scroll"><table><thead><tr><th>${t.client}</th><th>${t.count}</th><th>${t.sales}</th><th>${t.invoiced}</th><th>${t.paid}</th><th>${t.balance}</th></tr></thead><tbody>${clients || `<tr><td colspan="6">${t.none}</td></tr>`}</tbody></table></div></section>`;
    const { salesByProduct: sp, revenueProposals: rp } = reports;
    const products = sp.products.slice(0, 200).map((p) => `<tr>${cell(t.product, escapeHtml(p.description))}${cell(t.qty, p.quantity)}${cell(t.sales, m(p.salesCents))}${cell(t.taxable, m(p.taxableSalesCents))}</tr>`).join('');
    body += `<section class="panel"><h2>${t.productsTitle}</h2><p class="muted">${t.productsNote}</p><div class="scroll"><table><thead><tr><th>${t.product}</th><th>${t.qty}</th><th>${t.sales}</th><th>${t.taxable}</th></tr></thead><tbody>${products || `<tr><td colspan="4">${t.none}</td></tr>`}</tbody></table></div>${sp.invoicesWithoutLines ? `<p>${t.noLines} ${sp.invoicesWithoutLines}</p>` : ''}</section>`;
    const side = (list) => list.map((x) => `${escapeHtml(t['role_' + x.role])} ${m(x.amountCents)}`).join('<br>');
    const props = rp.proposals.slice(0, 100).map((p) => `<tr>${cell(t.date, escapeHtml(p.date))}${cell(t.client, escapeHtml(p.customerName))}${cell(t.debit, side(p.debit))}${cell(t.credit, side(p.credit))}</tr>`).join('');
    body += `<section class="panel"><h2>${t.proposalsTitle}</h2><p class="muted">${t.proposalsNote}</p><div class="scroll"><table><thead><tr><th>${t.date}</th><th>${t.client}</th><th>${t.debit}</th><th>${t.credit}</th></tr></thead><tbody>${props || `<tr><td colspan="4">${t.none}</td></tr>`}</tbody></table></div>
<p>${t.debit}: ${m(rp.totals.debitCents)} · ${t.credit}: ${m(rp.totals.creditCents)}</p>${rp.refused.length ? `<p>${t.refused} ${rp.refused.length}</p>` : ''}</section>`;
    const stRows = reports.statements.statements.slice(0, 100).map((st) => `<h3>${escapeHtml(st.customerName)}</h3><p>${t.opening}: ${m(st.openingCents)} · ${t.closing}: ${m(st.closingCents)}</p><div class="scroll"><table><thead><tr><th>${t.date}</th><th></th><th>${t.debit}</th><th>${t.credit}</th><th>${t.balance}</th></tr></thead><tbody>${st.lines.slice(0, 200).map((l) => `<tr>${cell(t.date, escapeHtml(l.date))}${cell('', `${t['kind_' + l.kind]} ${escapeHtml(l.number ?? '')}`)}${cell(t.debit, m(l.debitCents))}${cell(t.credit, m(l.creditCents))}${cell(t.balance, m(l.balanceCents))}</tr>`).join('')}</tbody></table></div>`).join('');
    body += `<section class="panel"><h2>${t.stTitle}</h2><p class="muted">${t.stNote}</p>${stRows || `<p>${t.none}</p>`}</section>`;
    if (synth) body += `<p class="notice">${t.synthetic} ${synth}</p>`;
  }
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title} — GROUPE TAKATAK</title><style>
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#192a44;background:#f3f6fa}*{box-sizing:border-box}body{margin:0}main{max-width:1080px;margin:auto;padding:clamp(18px,4vw,50px)}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px}.brand{font-weight:800;color:#164b9b;letter-spacing:.1em}nav{display:flex;gap:18px}a{color:#164b9b;font-weight:700}h1{font-size:clamp(1.6rem,4vw,2.3rem)}.panel{background:#fff;border:1px solid #dce5ef;border-radius:14px;padding:18px;margin:16px 0}.notice{background:#eaf1ff;padding:14px;border-left:4px solid #3567b7}.notice.err{background:#fdeaea;border-color:#b3261e}.muted{color:#52647c}.filters{display:flex;flex-wrap:wrap;gap:12px;align-items:end}label{font-weight:650}input{display:block;padding:9px;border:1px solid #b3c2d6;border-radius:8px;font:inherit}button{background:#164b9b;color:#fff;border:0;border-radius:8px;padding:11px 16px;font:inherit;font-weight:700}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:9px;border-top:1px solid #e5ebf2}.scroll{overflow-x:auto}.total td{font-weight:700}
@media(max-width:640px){table,thead,tbody,tr,th,td{display:block}thead{position:absolute;left:-9999px}tr{border-top:2px solid #dce5ef;padding:6px 0}td,th{border:0;padding:3px 0}td[data-l]::before{content:attr(data-l) " : ";font-weight:700;color:#52647c}}
</style></head><body><main><header><div class="brand">GROUPE TAKATAK</div><nav><a href="/internal/dashboard?lang=${lang}">${t.dashboard}</a>${languageNav('/internal/reports', lang, null)}</nav></header><h1>${t.title}</h1><p class="notice">${t.notice}</p>${error ? `<p class="notice err" role="alert">${escapeHtml(t['err_' + error])}</p>` : ''}<section class="panel">${form}${exportLinks}</section>${body}</main></body></html>`;
}

function reply(res, status, type, body, extra = {}) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, ...extra, 'Content-Type': type });
  res.end(body);
}
const deny = (res, status) => reply(res, status, 'text/plain; charset=utf-8', 'Reports unavailable');

function defaults(now) {
  const to = torontoDate(now());
  const start = new Date(dayNumber(to) * 86400000 - 89 * 86400000).toISOString().slice(0, 10);
  return { from: start, to, asOf: to };
}

function attachBrowserReports(server, { origin, businessId, staffAuthStore, reportsStore, now = () => new Date() }) {
  let valid = false;
  try { valid = new URL(origin).origin === origin && origin.startsWith('https://'); } catch { /* invalid origin */ }
  if (!server || typeof server.listeners !== 'function' || server.listeners('request').length !== 1 || !valid || !businessId ||
      !staffAuthStore || typeof staffAuthStore.getSession !== 'function' || !reportsStore || typeof reportsStore.getReports !== 'function') {
    throw new TypeError('Reports require dedicated owner and DB configuration');
  }
  const previous = server.listeners('request')[0];
  server.removeListener('request', previous);
  server.on('request', async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return previous(req, res); }
    const isCsv = url.pathname === '/internal/reports.csv';
    if (url.pathname !== '/internal/reports' && !isCsv) return previous(req, res);
    if (req.method !== 'GET') return deny(res, 405);
    const allowed = isCsv ? ['report', 'from', 'to', 'asOf'] : ['lang', 'from', 'to', 'asOf'];
    if (url.hash || [...url.searchParams.keys()].some((k) => !allowed.includes(k) || url.searchParams.getAll(k).length !== 1)) return deny(res, 422);
    if (isCsv && !CSV_REPORTS.includes(url.searchParams.get('report'))) return deny(res, 422);
    const lang = url.searchParams.get('lang') || 'fr';
    if (!Object.hasOwn(COPY, lang)) return deny(res, 422);
    if (req.headers.authorization !== undefined || req.headers['x-admin-key'] !== undefined) return deny(res, 401);
    const token = readStaffSessionCookie(req.headers.cookie);
    if (!token) return deny(res, 401);
    const d = defaults(now);
    const range = { from: url.searchParams.get('from') ?? d.from, to: url.searchParams.get('to') ?? d.to, asOf: url.searchParams.get('asOf') ?? d.asOf };
    try {
      const owner = await staffAuthStore.getSession(token);
      if (!owner || owner.businessId !== businessId) return deny(res, 401);
      if (owner.role !== 'OWNER') return deny(res, 403);
      if (isCsv && (!DAY.test(range.from) || !DAY.test(range.to) || !DAY.test(range.asOf))) return deny(res, 422);
      if (!DAY.test(range.from) || !DAY.test(range.to) || !DAY.test(range.asOf)) {
        return reply(res, 422, 'text/html; charset=utf-8', renderPage({ reports: null, lang, ...d, error: 'period' }));
      }
      try {
        const reports = await reportsStore.getReports({ sessionToken: token, ownerId: owner.id, ...range });
        if (isCsv) {
          const report = url.searchParams.get('report');
          return reply(res, 200, 'text/csv; charset=utf-8', buildCsv(report, reports), { 'Content-Disposition': `attachment; filename="facturations-${report}-${range.to}.csv"` });
        }
        return reply(res, 200, 'text/html; charset=utf-8', renderPage({ reports, lang, ...range }));
      } catch (error) {
        if (isCsv && error instanceof ReportsStoreError) return deny(res, [401, 403, 422].includes(error.statusCode) ? error.statusCode : 503);
        if (error instanceof ReportsStoreError && error.statusCode === 422) {
          return reply(res, 422, 'text/html; charset=utf-8', renderPage({ reports: null, lang, ...range, error: 'period' }));
        }
        if (error instanceof ReportsStoreError && error.code === 'REPORT_TOO_LARGE') {
          return reply(res, 503, 'text/html; charset=utf-8', renderPage({ reports: null, lang, ...range, error: 'large' }));
        }
        throw error;
      }
    } catch (error) {
      if (error instanceof ReportsStoreError && [401, 403].includes(error.statusCode)) return deny(res, error.statusCode);
      return deny(res, 503);
    }
  });
}

module.exports = { attachBrowserReports, renderPage, money };
