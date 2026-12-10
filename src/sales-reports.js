'use strict';

// Pure, read-only sales/receivable/cash-flow/tax computations. No database, no network,
// no e-mail, no write. Money is integer cents (CAD). Inputs come from issued invoices and
// recorded payment evidence; nothing here is a tax return or accounting advice: the figures
// are indicative and need human tax review before any filing (docs/AUDIT_PARITE_WAVE_2026-12-10.md).

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_MONTHS = 24;
const BUCKETS = Object.freeze(['CURRENT', 'D1_30', 'D31_60', 'D61_90', 'D90_PLUS']);

class ReportError extends Error {
  constructor(code) { super(code); this.name = 'ReportError'; this.code = code; }
}

function dayNumber(value, code = 'INVALID_DATE') {
  const m = DAY.exec(typeof value === 'string' ? value : '');
  if (!m) throw new ReportError(code);
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (new Date(t).toISOString().slice(0, 10) !== value) throw new ReportError(code);
  return t / 86400000;
}
function period(from, to) {
  const a = dayNumber(from, 'INVALID_PERIOD'), b = dayNumber(to, 'INVALID_PERIOD');
  if (b < a || b - a > 3660) throw new ReportError('INVALID_PERIOD');
  return { from, to };
}
function cents(value, code = 'INVALID_AMOUNT') {
  if (!Number.isSafeInteger(value)) throw new ReportError(code);
  return value;
}
function add(a, b) {
  const s = a + b;
  if (!Number.isSafeInteger(s)) throw new ReportError('AMOUNT_OVERFLOW');
  return s;
}
const inRange = (d, from, to) => d >= from && d <= to;

function checkInvoice(i) {
  if (!i || typeof i !== 'object' || typeof i.id !== 'string') throw new ReportError('INVALID_INVOICE');
  dayNumber(i.invoiceDate, 'INVALID_INVOICE'); dayNumber(i.dueDate, 'INVALID_INVOICE');
  ['subtotalCents', 'taxableSubtotalCents', 'totalCents'].forEach((k) => cents(i[k], 'INVALID_INVOICE'));
  if (!Array.isArray(i.taxes)) throw new ReportError('INVALID_INVOICE');
  i.taxes.forEach((t) => cents(t.amountCents, 'INVALID_INVOICE'));
  return i;
}
// SYNTHETIC_TEST evidence never counts toward real figures; it is only counted and reported.
function usableEvidence(evidence) {
  const rows = []; let excludedSynthetic = 0;
  for (const e of evidence) {
    if (!e || !['PAYMENT_RECEIVED', 'REFUND_ISSUED'].includes(e.type)) throw new ReportError('INVALID_EVIDENCE');
    dayNumber(e.date, 'INVALID_EVIDENCE'); cents(e.amountCents, 'INVALID_EVIDENCE');
    if (e.verified !== true) { excludedSynthetic += 1; continue; }
    rows.push(e);
  }
  return { rows, excludedSynthetic };
}
function netPaid(rows, invoiceId, asOf) {
  let n = 0;
  for (const e of rows) {
    if (e.invoiceId !== invoiceId || e.date > asOf) continue;
    n = add(n, e.type === 'PAYMENT_RECEIVED' ? e.amountCents : -e.amountCents);
  }
  return n;
}

function taxReport({ invoices, expenses = [], from, to }) {
  period(from, to);
  const collected = new Map();
  let sales = 0, taxable = 0, count = 0, invoicedTotal = 0;
  for (const raw of invoices) {
    const i = checkInvoice(raw);
    if (!inRange(i.invoiceDate, from, to)) continue;
    count += 1; sales = add(sales, i.subtotalCents); taxable = add(taxable, i.taxableSubtotalCents); invoicedTotal = add(invoicedTotal, i.totalCents);
    for (const t of i.taxes) collected.set(t.code, add(collected.get(t.code) || 0, t.amountCents));
  }
  let purchases = 0, tpsPaid = 0, tvqPaid = 0, expenseCount = 0;
  for (const x of expenses) {
    dayNumber(x.date, 'INVALID_EXPENSE');
    if (!inRange(x.date, from, to)) continue;
    expenseCount += 1; purchases = add(purchases, cents(x.subtotalCents, 'INVALID_EXPENSE'));
    tpsPaid = add(tpsPaid, cents(x.tpsCents, 'INVALID_EXPENSE')); tvqPaid = add(tvqPaid, cents(x.tvqCents, 'INVALID_EXPENSE'));
  }
  const tps = collected.get('TPS') || 0, tvq = collected.get('TVQ') || 0;
  const other = [...collected].filter(([code]) => code !== 'TPS' && code !== 'TVQ').map(([code, amountCents]) => ({ code, amountCents }));
  return Object.freeze({
    period: { from, to }, basis: 'INVOICE_DATE',
    invoiceCount: count, salesCents: sales, taxableSalesCents: taxable, invoicedTotalCents: invoicedTotal,
    collected: { tpsCents: tps, tvqCents: tvq, other },
    paidOnApprovedExpenses: { expenseCount, purchasesCents: purchases, tpsCents: tpsPaid, tvqCents: tvqPaid },
    indicativeNet: { tpsCents: tps - tpsPaid, tvqCents: tvq - tvqPaid },
    notes: Object.freeze(['INDICATIVE_NOT_A_RETURN', 'REFUNDS_NOT_NETTED_FROM_TAX', 'ITC_ITR_ELIGIBILITY_NOT_ASSESSED']),
  });
}

function bucketOf(daysPastDue) {
  if (daysPastDue <= 0) return 'CURRENT';
  if (daysPastDue <= 30) return 'D1_30';
  if (daysPastDue <= 60) return 'D31_60';
  if (daysPastDue <= 90) return 'D61_90';
  return 'D90_PLUS';
}

function receivablesAging({ invoices, evidence, asOf }) {
  dayNumber(asOf, 'INVALID_AS_OF');
  const { rows, excludedSynthetic } = usableEvidence(evidence);
  const totals = Object.fromEntries(BUCKETS.map((b) => [b, 0]));
  const lines = []; let credits = 0, outstanding = 0, noEvidence = 0;
  for (const raw of invoices) {
    const i = checkInvoice(raw);
    if (i.invoiceDate > asOf) continue;
    const paid = netPaid(rows, i.id, asOf);
    const balance = i.totalCents - paid;
    if (balance < 0) { credits = add(credits, -balance); continue; }
    if (balance === 0) continue;
    const hasEvidence = rows.some((e) => e.invoiceId === i.id && e.date <= asOf);
    if (!hasEvidence) noEvidence += 1;
    const daysPastDue = dayNumber(asOf) - dayNumber(i.dueDate);
    const bucket = bucketOf(daysPastDue);
    totals[bucket] = add(totals[bucket], balance); outstanding = add(outstanding, balance);
    lines.push({ invoiceId: i.id, number: i.number ?? null, customerId: i.customerId ?? null, customerName: i.customerName ?? '', dueDate: i.dueDate, totalCents: i.totalCents, netPaidCents: paid, balanceCents: balance, daysPastDue, bucket, hasPaymentEvidence: hasEvidence });
  }
  lines.sort((a, b) => b.daysPastDue - a.daysPastDue || b.balanceCents - a.balanceCents);
  return Object.freeze({
    asOf, outstandingCents: outstanding, buckets: totals, creditsCents: credits,
    invoicesWithoutPaymentEvidence: noEvidence, excludedSyntheticEvidence: excludedSynthetic, lines,
    notes: Object.freeze(['BALANCE_FROM_RECORDED_EVIDENCE_ONLY', 'NO_EVIDENCE_DOES_NOT_MEAN_UNPAID']),
  });
}

function monthKey(d) { return d.slice(0, 7); }
function monthsBetween(from, to) {
  const out = []; let [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
  const end = to.slice(0, 7);
  for (;;) {
    const k = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
    out.push(k);
    if (k >= end) break;
    m += 1; if (m > 12) { m = 1; y += 1; }
    if (out.length > MAX_MONTHS) throw new ReportError('PERIOD_TOO_LONG');
  }
  return out;
}

function cashFlow({ evidence, bankTransactions = [], from, to }) {
  period(from, to);
  const { rows, excludedSynthetic } = usableEvidence(evidence);
  const months = new Map(monthsBetween(from, to).map((k) => [k, { month: k, customerReceiptsCents: 0, customerRefundsCents: 0, bankInflowCents: 0, bankOutflowCents: 0 }]));
  for (const e of rows) {
    if (!inRange(e.date, from, to)) continue;
    const m = months.get(monthKey(e.date));
    if (e.type === 'PAYMENT_RECEIVED') m.customerReceiptsCents = add(m.customerReceiptsCents, e.amountCents);
    else m.customerRefundsCents = add(m.customerRefundsCents, e.amountCents);
  }
  for (const b of bankTransactions) {
    dayNumber(b.date, 'INVALID_BANK_TRANSACTION'); cents(b.amountCents, 'INVALID_BANK_TRANSACTION');
    if (!inRange(b.date, from, to)) continue;
    const m = months.get(monthKey(b.date));
    if (b.amountCents > 0) m.bankInflowCents = add(m.bankInflowCents, b.amountCents);
    else m.bankOutflowCents = add(m.bankOutflowCents, -b.amountCents);
  }
  const list = [...months.values()].map((m) => ({ ...m, customerNetCents: m.customerReceiptsCents - m.customerRefundsCents, bankNetCents: m.bankInflowCents - m.bankOutflowCents }));
  const sum = (k) => list.reduce((a, m) => add(a, m[k]), 0);
  return Object.freeze({
    period: { from, to }, months: list,
    totals: { customerReceiptsCents: sum('customerReceiptsCents'), customerRefundsCents: sum('customerRefundsCents'), customerNetCents: sum('customerNetCents'), bankInflowCents: sum('bankInflowCents'), bankOutflowCents: sum('bankOutflowCents'), bankNetCents: sum('bankNetCents') },
    excludedSyntheticEvidence: excludedSynthetic,
    notes: Object.freeze(['CUSTOMER_AND_BANK_VIEWS_ARE_SEPARATE_DO_NOT_ADD', 'BANK_VIEW_ONLY_COVERS_IMPORTED_CSV_FILES']),
  });
}

function salesByClient({ invoices, evidence, from, to }) {
  period(from, to);
  const { rows, excludedSynthetic } = usableEvidence(evidence);
  const groups = new Map();
  for (const raw of invoices) {
    const i = checkInvoice(raw);
    if (!inRange(i.invoiceDate, from, to)) continue;
    const key = i.customerId || `name:${i.customerName || ''}`;
    const g = groups.get(key) || { customerId: i.customerId ?? null, customerName: i.customerName ?? '', invoiceCount: 0, salesCents: 0, taxCents: 0, invoicedCents: 0, netPaidCents: 0, balanceCents: 0, lastInvoiceDate: i.invoiceDate };
    g.invoiceCount += 1; g.salesCents = add(g.salesCents, i.subtotalCents);
    g.taxCents = add(g.taxCents, i.totalCents - i.subtotalCents); g.invoicedCents = add(g.invoicedCents, i.totalCents);
    const paid = netPaid(rows, i.id, to);
    g.netPaidCents = add(g.netPaidCents, paid); g.balanceCents = add(g.balanceCents, i.totalCents - paid);
    if (i.invoiceDate >= g.lastInvoiceDate) { g.lastInvoiceDate = i.invoiceDate; g.customerName = i.customerName ?? g.customerName; }
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.invoicedCents - a.invoicedCents || a.customerName.localeCompare(b.customerName));
  return Object.freeze({
    period: { from, to }, clients: list,
    totals: list.reduce((t, g) => ({ invoiceCount: t.invoiceCount + g.invoiceCount, salesCents: add(t.salesCents, g.salesCents), invoicedCents: add(t.invoicedCents, g.invoicedCents), netPaidCents: add(t.netPaidCents, g.netPaidCents), balanceCents: add(t.balanceCents, g.balanceCents) }), { invoiceCount: 0, salesCents: 0, invoicedCents: 0, netPaidCents: 0, balanceCents: 0 }),
    excludedSyntheticEvidence: excludedSynthetic,
  });
}

// Sales by product/service: grouped by the normalized line description of issued invoices
// (invoice lines carry no catalog id). Read-only; indicative.
function salesByProduct({ invoices, from, to }) {
  period(from, to);
  const groups = new Map(); let withoutLines = 0;
  for (const raw of invoices) {
    const i = checkInvoice(raw);
    if (!inRange(i.invoiceDate, from, to)) continue;
    if (!Array.isArray(i.lines)) { withoutLines += 1; continue; }
    for (const l of i.lines) {
      const description = typeof l.description === 'string' ? l.description.normalize('NFC').trim() : '';
      if (!description || !Number.isSafeInteger(l.quantity) || l.quantity < 0) throw new ReportError('INVALID_INVOICE');
      const lineTotal = cents(l.lineTotalCents, 'INVALID_INVOICE');
      const key = description.toLowerCase();
      const g = groups.get(key) || { description, lineCount: 0, quantity: 0, salesCents: 0, taxableSalesCents: 0, invoiceIds: new Set() };
      g.lineCount += 1; g.quantity = add(g.quantity, l.quantity); g.salesCents = add(g.salesCents, lineTotal);
      if (l.taxable === true) g.taxableSalesCents = add(g.taxableSalesCents, lineTotal);
      g.invoiceIds.add(i.id);
      groups.set(key, g);
    }
  }
  const list = [...groups.values()].map(({ invoiceIds, ...g }) => ({ ...g, invoiceCount: invoiceIds.size }))
    .sort((a, b) => b.salesCents - a.salesCents || a.description.localeCompare(b.description));
  return Object.freeze({
    period: { from, to }, products: list, invoicesWithoutLines: withoutLines,
    totals: { salesCents: list.reduce((a, g) => add(a, g.salesCents), 0), lineCount: list.reduce((a, g) => a + g.lineCount, 0) },
    notes: Object.freeze(['GROUPED_BY_LINE_DESCRIPTION_NOT_CATALOG_ID']),
  });
}

// Revenue journal-entry PROPOSALS for issued invoices. Pure preview: nothing is posted, stored or
// sent. Roles (RECEIVABLE, REVENUE, TPS_PAYABLE, TVQ_PAYABLE) are NOT account ids: the OWNER/
// accountant must map them to real accounts and approve the recognition rule before any posting.
function revenueEntryProposals({ invoices, from, to }) {
  period(from, to);
  const proposals = []; const refused = [];
  let debits = 0, credits = 0;
  for (const raw of invoices) {
    const i = checkInvoice(raw);
    if (!inRange(i.invoiceDate, from, to)) continue;
    const credit = [{ role: 'REVENUE', amountCents: i.subtotalCents }];
    let ok = true;
    for (const t of i.taxes) {
      if (t.code === 'TPS') credit.push({ role: 'TPS_PAYABLE', amountCents: t.amountCents });
      else if (t.code === 'TVQ') credit.push({ role: 'TVQ_PAYABLE', amountCents: t.amountCents });
      else ok = false;
    }
    const creditSum = credit.reduce((a, c) => add(a, c.amountCents), 0);
    if (!ok || creditSum !== i.totalCents || i.totalCents <= 0) { refused.push({ invoiceId: i.id, number: i.number ?? null, reason: ok ? 'UNBALANCED_OR_EMPTY' : 'UNSUPPORTED_TAX_CODE' }); continue; }
    debits = add(debits, i.totalCents); credits = add(credits, creditSum);
    proposals.push({ invoiceId: i.id, number: i.number ?? null, date: i.invoiceDate, customerName: i.customerName ?? '', debit: [{ role: 'RECEIVABLE', amountCents: i.totalCents }], credit, posted: false });
  }
  return Object.freeze({
    period: { from, to }, proposals, refused, totals: { debitCents: debits, creditCents: credits, balanced: debits === credits },
    posted: false,
    notes: Object.freeze(['PROPOSAL_ONLY_NOTHING_POSTED', 'ACCOUNT_MAPPING_AND_RECOGNITION_RULE_NEED_OWNER_AND_ACCOUNTANT_APPROVAL']),
  });
}

// Customer account statements: per customer, opening balance before `from`, then chronological
// invoice (debit), verified payment (credit) and refund (debit) lines with a running balance.
// Read-only; SYNTHETIC_TEST evidence is excluded and counted. Nothing is sent to the customer.
function customerStatements({ invoices, evidence, from, to }) {
  period(from, to);
  const { rows, excludedSynthetic } = usableEvidence(evidence);
  const byInvoice = new Map();
  const numbers = new Map();
  const groups = new Map();
  const group = (i) => {
    const key = i.customerId ?? `name:${(i.customerName ?? '').normalize('NFC').toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { customerId: i.customerId ?? null, customerName: i.customerName ?? '', events: [] });
    return groups.get(key);
  };
  for (const raw of invoices) {
    const i = checkInvoice(raw);
    const g = group(i);
    byInvoice.set(i.id, g); numbers.set(i.id, i.number ?? null);
    g.events.push({ date: i.invoiceDate, kind: 'INVOICE', number: i.number ?? null, debitCents: i.totalCents, creditCents: 0, order: 0 });
  }
  for (const e of rows) {
    const g = byInvoice.get(e.invoiceId);
    if (!g) continue;
    g.events.push(e.type === 'PAYMENT_RECEIVED'
      ? { date: e.date, kind: 'PAYMENT', number: numbers.get(e.invoiceId), debitCents: 0, creditCents: e.amountCents, order: 1 }
      : { date: e.date, kind: 'REFUND', number: numbers.get(e.invoiceId), debitCents: e.amountCents, creditCents: 0, order: 2 });
  }
  const statements = [];
  for (const g of groups.values()) {
    g.events.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    let balance = 0;
    const lines = [];
    let opening = 0;
    for (const ev of g.events) {
      const next = add(balance, ev.debitCents - ev.creditCents);
      if (ev.date < from) { opening = next; balance = next; continue; }
      if (ev.date > to) break;
      balance = next;
      lines.push({ date: ev.date, kind: ev.kind, number: ev.number, debitCents: ev.debitCents, creditCents: ev.creditCents, balanceCents: balance });
    }
    if (!lines.length && opening === 0) continue;
    statements.push({ customerId: g.customerId, customerName: g.customerName, openingCents: opening, closingCents: balance, lines });
  }
  statements.sort((a, b) => b.closingCents - a.closingCents || a.customerName.localeCompare(b.customerName));
  return Object.freeze({ period: { from, to }, statements, excludedSyntheticEvidence: excludedSynthetic, notes: Object.freeze(['INDICATIVE_NOT_SENT_TO_CUSTOMER']) });
}

module.exports = { customerStatements, taxReport, receivablesAging, cashFlow, salesByClient, salesByProduct, revenueEntryProposals, ReportError, BUCKETS, dayNumber };
