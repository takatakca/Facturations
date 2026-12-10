'use strict';

// CSV serialisation of the read-only reports. Pure: no I/O. Text cells are neutralised against
// spreadsheet formula injection (customer names and product descriptions are user data); money
// cells are integer cents rendered as plain decimals. UTF-8 with BOM and CRLF for spreadsheet apps.

const REPORTS = Object.freeze(['tax', 'receivables', 'cashflow', 'clients', 'products', 'proposals', 'statements']);

class Money { constructor(cents) { if (!Number.isSafeInteger(cents)) throw new TypeError('Invalid amount'); this.cents = cents; } }
const money = (cents) => new Money(cents);

function decimal(cents) {
  const a = Math.abs(cents);
  return `${cents < 0 ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

function cell(value) {
  if (value instanceof Money) return decimal(value.cents);
  if (Number.isSafeInteger(value)) return String(value);
  let text = value === null || value === undefined ? '' : String(value);
  // Neutralise formulas: = + - @ and control characters that spreadsheets treat as a formula start.
  if (/^[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

const line = (cells) => cells.map(cell).join(',');

function buildCsv(report, reports) {
  if (!REPORTS.includes(report) || !reports || typeof reports !== 'object') throw new TypeError('Unknown report');
  const rows = [];
  if (report === 'tax') {
    const t = reports.tax;
    rows.push(['period_from', 'period_to', 'invoices', 'sales', 'taxable_sales', 'tps_billed', 'tvq_billed', 'tps_paid_approved_expenses', 'tvq_paid_approved_expenses', 'tps_indicative_difference', 'tvq_indicative_difference']);
    rows.push([t.period.from, t.period.to, t.invoiceCount, money(t.salesCents), money(t.taxableSalesCents), money(t.collected.tpsCents), money(t.collected.tvqCents), money(t.paidOnApprovedExpenses.tpsCents), money(t.paidOnApprovedExpenses.tvqCents), money(t.indicativeNet.tpsCents), money(t.indicativeNet.tvqCents)]);
  } else if (report === 'receivables') {
    rows.push(['as_of', 'client', 'invoice_number', 'due_date', 'days_past_due', 'bucket', 'total', 'net_paid', 'balance', 'has_payment_evidence']);
    for (const l of reports.receivables.lines) rows.push([reports.receivables.asOf, l.customerName, l.number, l.dueDate, Math.max(l.daysPastDue, 0), l.bucket, money(l.totalCents), money(l.netPaidCents), money(l.balanceCents), l.hasPaymentEvidence ? 'yes' : 'no']);
  } else if (report === 'cashflow') {
    rows.push(['month', 'customer_payments', 'customer_refunds', 'bank_inflows', 'bank_outflows']);
    for (const m of reports.cashFlow.months) rows.push([m.month, money(m.customerReceiptsCents), money(m.customerRefundsCents), money(m.bankInflowCents), money(m.bankOutflowCents)]);
  } else if (report === 'clients') {
    rows.push(['client', 'invoices', 'sales', 'invoiced_tax_included', 'net_paid', 'balance']);
    for (const c of reports.salesByClient.clients) rows.push([c.customerName, c.invoiceCount, money(c.salesCents), money(c.invoicedCents), money(c.netPaidCents), money(c.balanceCents)]);
  } else if (report === 'products') {
    rows.push(['product_or_service', 'quantity', 'sales', 'taxable_sales', 'invoices']);
    for (const p of reports.salesByProduct.products) rows.push([p.description, p.quantity, money(p.salesCents), money(p.taxableSalesCents), p.invoiceCount]);
  } else if (report === 'statements') {
    rows.push(['client', 'date', 'type', 'invoice_number', 'debit', 'credit', 'balance']);
    for (const st of reports.statements.statements) {
      rows.push([st.customerName, reports.statements.period.from, 'OPENING', '', money(0), money(0), money(st.openingCents)]);
      for (const l of st.lines) rows.push([st.customerName, l.date, l.kind, l.number ?? '', money(l.debitCents), money(l.creditCents), money(l.balanceCents)]);
    }
  } else {
    rows.push(['date', 'client', 'invoice_number', 'side', 'role', 'amount', 'posted']);
    for (const p of reports.revenueProposals.proposals) {
      for (const d of p.debit) rows.push([p.date, p.customerName, p.number, 'DEBIT', d.role, money(d.amountCents), 'no']);
      for (const c of p.credit) rows.push([p.date, p.customerName, p.number, 'CREDIT', c.role, money(c.amountCents), 'no']);
    }
  }
  return `﻿${rows.map(line).join('\r\n')}\r\n`;
}

module.exports = { buildCsv, REPORTS, cell, decimal };
