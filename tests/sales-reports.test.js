'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { taxReport, receivablesAging, cashFlow, salesByClient, ReportError } = require('../src/sales-reports');

const inv = (o) => ({ number: null, taxes: [], taxableSubtotalCents: 0, ...o });
const invoices = [
  inv({ id: 'a', customerId: 'c1', customerName: 'Alpha', invoiceDate: '2026-10-15', dueDate: '2026-11-14', subtotalCents: 10000, taxableSubtotalCents: 10000, taxes: [{ code: 'TPS', amountCents: 500 }, { code: 'TVQ', amountCents: 998 }], totalCents: 11498 }),
  inv({ id: 'b', customerId: 'c1', customerName: 'Alpha', invoiceDate: '2026-11-20', dueDate: '2026-12-20', subtotalCents: 20000, taxableSubtotalCents: 20000, taxes: [{ code: 'TPS', amountCents: 1000 }, { code: 'TVQ', amountCents: 1995 }], totalCents: 22995 }),
  inv({ id: 'c', customerId: 'c2', customerName: 'Beta', invoiceDate: '2026-09-01', dueDate: '2026-09-30', subtotalCents: 5000, totalCents: 5000 }),
];
const ev = (invoiceId, type, amountCents, date, verified = true) => ({ invoiceId, type, amountCents, date, verified });
const evidence = [
  ev('a', 'PAYMENT_RECEIVED', 5000, '2026-11-01'), ev('a', 'PAYMENT_RECEIVED', 6498, '2026-12-05'),
  ev('b', 'PAYMENT_RECEIVED', 10000, '2026-12-01'), ev('b', 'PAYMENT_RECEIVED', 99999, '2026-12-02', false),
];

test('tax report: collected by invoice date, paid on approved expenses, indicative only', () => {
  const r = taxReport({ invoices, from: '2026-10-01', to: '2026-12-31', expenses: [
    { date: '2026-11-05', subtotalCents: 4000, tpsCents: 200, tvqCents: 399 }, { date: '2026-09-01', subtotalCents: 1, tpsCents: 1, tvqCents: 1 }] });
  assert.deepEqual([r.invoiceCount, r.salesCents, r.taxableSalesCents, r.collected.tpsCents, r.collected.tvqCents], [2, 30000, 30000, 1500, 2993]);
  assert.deepEqual(r.paidOnApprovedExpenses, { expenseCount: 1, purchasesCents: 4000, tpsCents: 200, tvqCents: 399 });
  assert.deepEqual(r.indicativeNet, { tpsCents: 1300, tvqCents: 2594 });
  assert.ok(r.notes.includes('INDICATIVE_NOT_A_RETURN'));
  assert.deepEqual(taxReport({ invoices: [], from: '2026-01-01', to: '2026-01-31' }).collected, { tpsCents: 0, tvqCents: 0, other: [] });
});

test('aging: buckets by days past due, excludes synthetic evidence, flags missing evidence', () => {
  const r = receivablesAging({ invoices, evidence, asOf: '2026-12-10' });
  assert.equal(r.outstandingCents, 17995);
  assert.deepEqual(r.buckets, { CURRENT: 12995, D1_30: 0, D31_60: 0, D61_90: 5000, D90_PLUS: 0 });
  assert.equal(r.invoicesWithoutPaymentEvidence, 1);
  assert.equal(r.excludedSyntheticEvidence, 1);
  assert.deepEqual(r.lines.map(l => l.invoiceId), ['c', 'b']);
  const earlier = receivablesAging({ invoices, evidence, asOf: '2026-11-15' });
  assert.deepEqual(earlier.buckets, { CURRENT: 0, D1_30: 6498, D31_60: 5000, D61_90: 0, D90_PLUS: 0 });
  assert.equal(earlier.lines.length, 2);
  assert.ok(r.notes.includes('NO_EVIDENCE_DOES_NOT_MEAN_UNPAID'));
});

test('aging: refunds reopen a balance, overpayment is a credit not a receivable', () => {
  const refunded = receivablesAging({ invoices: [invoices[0]], evidence: [ev('a', 'PAYMENT_RECEIVED', 11498, '2026-11-01'), ev('a', 'REFUND_ISSUED', 1000, '2026-12-01')], asOf: '2026-12-10' });
  assert.equal(refunded.outstandingCents, 1000);
  const over = receivablesAging({ invoices: [invoices[0]], evidence: [ev('a', 'PAYMENT_RECEIVED', 12000, '2026-11-01')], asOf: '2026-12-10' });
  assert.deepEqual([over.outstandingCents, over.creditsCents, over.lines.length], [0, 502, 0]);
  const ninety = receivablesAging({ invoices: [invoices[2]], evidence: [], asOf: '2027-02-01' });
  assert.equal(ninety.buckets.D90_PLUS, 5000);
});

test('cash flow: monthly, customer and bank views kept separate, synthetic excluded', () => {
  const r = cashFlow({ evidence, from: '2026-10-01', to: '2026-12-31', bankTransactions: [
    { date: '2026-11-10', amountCents: 5000 }, { date: '2026-11-12', amountCents: -3000 }, { date: '2026-12-20', amountCents: -4000 }, { date: '2027-01-01', amountCents: 9 }] });
  assert.deepEqual(r.months.map(m => m.month), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(r.months.map(m => m.customerNetCents), [0, 5000, 16498]);
  assert.deepEqual([r.totals.bankInflowCents, r.totals.bankOutflowCents, r.totals.bankNetCents], [5000, 7000, -2000]);
  assert.equal(r.totals.customerNetCents, 21498);
  assert.equal(r.excludedSyntheticEvidence, 1);
  assert.ok(r.notes.includes('CUSTOMER_AND_BANK_VIEWS_ARE_SEPARATE_DO_NOT_ADD'));
  assert.throws(() => cashFlow({ evidence: [], from: '2026-12-31', to: '2026-01-01' }), { code: 'INVALID_PERIOD' });
  assert.throws(() => cashFlow({ evidence: [], from: '2024-01-01', to: '2026-12-31' }), { code: 'PERIOD_TOO_LONG' });
});

test('sales by client: totals, paid and balance as of period end, largest first', () => {
  const r = salesByClient({ invoices, evidence, from: '2026-09-01', to: '2026-12-31' });
  assert.deepEqual(r.clients.map(c => [c.customerName, c.invoiceCount, c.salesCents, c.invoicedCents, c.netPaidCents, c.balanceCents]),
    [['Alpha', 2, 30000, 34493, 21498, 12995], ['Beta', 1, 5000, 5000, 0, 5000]]);
  assert.deepEqual(r.totals, { invoiceCount: 3, salesCents: 35000, invoicedCents: 39493, netPaidCents: 21498, balanceCents: 17995 });
  assert.equal(salesByClient({ invoices, evidence, from: '2026-11-01', to: '2026-11-30' }).clients.length, 1);
});

test('invalid inputs fail closed', () => {
  assert.throws(() => taxReport({ invoices, from: '2026-02-30', to: '2026-03-01' }), ReportError);
  assert.throws(() => taxReport({ invoices, from: '2026-03-02', to: '2026-03-01' }), { code: 'INVALID_PERIOD' });
  assert.throws(() => receivablesAging({ invoices, evidence, asOf: 'x' }), { code: 'INVALID_AS_OF' });
  assert.throws(() => receivablesAging({ invoices: [{ ...invoices[0], totalCents: 1.5 }], evidence: [], asOf: '2026-12-10' }), { code: 'INVALID_INVOICE' });
  assert.throws(() => receivablesAging({ invoices, evidence: [{ ...evidence[0], type: 'GIFT' }], asOf: '2026-12-10' }), { code: 'INVALID_EVIDENCE' });
  assert.throws(() => receivablesAging({ invoices: [{ ...invoices[0], totalCents: Number.MAX_SAFE_INTEGER }, { ...invoices[1], totalCents: Number.MAX_SAFE_INTEGER, id: 'z' }], evidence: [], asOf: '2026-12-10' }), { code: 'AMOUNT_OVERFLOW' });
});

const { salesByProduct, revenueEntryProposals } = require('../src/sales-reports');
const line = (description, quantity, lineTotalCents, taxable = true) => ({ description, quantity, taxable, lineTotalCents });

test('sales by product: grouped by normalized description, quantities and taxable share, legacy invoices counted', () => {
  const withLines = [
    { ...invoices[0], lines: [line('Web  design', 1, 6000), line('Hosting', 2, 4000, false)] },
    { ...invoices[1], lines: [line(' web  design'.replace('  ', ' '), 1, 1000), line('Hosting', 1, 19000)] },
    { ...invoices[2] }, // no lines in snapshot (legacy): counted, never guessed
  ];
  const r = salesByProduct({ invoices: withLines, from: '2026-09-01', to: '2026-12-31' });
  assert.deepEqual(r.products.map(p => [p.description, p.quantity, p.salesCents, p.taxableSalesCents, p.invoiceCount]),
    [['Hosting', 3, 23000, 19000, 2], ['Web  design', 1, 6000, 6000, 1], ['web design', 1, 1000, 1000, 1]]);
  assert.equal(r.invoicesWithoutLines, 1);
  assert.equal(r.totals.salesCents, 30000);
  assert.throws(() => salesByProduct({ invoices: [{ ...invoices[0], lines: [line('', 1, 5)] }], from: '2026-09-01', to: '2026-12-31' }), { code: 'INVALID_INVOICE' });
});

test('revenue proposals: balanced preview with roles only, never posted, refuses odd taxes', () => {
  const odd = { ...invoices[0], id: 'odd', taxes: [{ code: 'GST2', amountCents: 1498 }] };
  const bad = { ...invoices[1], id: 'bad', totalCents: 1 };
  const r = revenueEntryProposals({ invoices: [invoices[0], odd, bad], from: '2026-10-01', to: '2026-12-31' });
  assert.equal(r.posted, false);
  assert.equal(r.proposals.length, 1);
  assert.deepEqual(r.proposals[0].debit, [{ role: 'RECEIVABLE', amountCents: 11498 }]);
  assert.deepEqual(r.proposals[0].credit.map(c => [c.role, c.amountCents]), [['REVENUE', 10000], ['TPS_PAYABLE', 500], ['TVQ_PAYABLE', 998]]);
  assert.deepEqual(r.totals, { debitCents: 11498, creditCents: 11498, balanced: true });
  assert.deepEqual(r.refused.map(x => x.reason).sort(), ['UNBALANCED_OR_EMPTY', 'UNSUPPORTED_TAX_CODE']);
  assert.ok(r.proposals.every(p => p.posted === false && !('accountId' in p)));
  assert.ok(r.notes.includes('PROPOSAL_ONLY_NOTHING_POSTED'));
});

test('customer statements: opening balance, chronological lines, running balance, synthetic excluded', () => {
  const { customerStatements } = require('../src/sales-reports');
  const inv = (id, n, date, total, cid = 'c1', name = 'Alpha') => ({ id, customerId: cid, customerName: name, number: n, invoiceDate: date, dueDate: date, subtotalCents: total, taxableSubtotalCents: total, totalCents: total, taxes: [] });
  const invoices = [inv('a', 'F-1', '2026-09-15', 10000), inv('b', 'F-2', '2026-11-01', 5000), inv('c', 'F-3', '2026-11-02', 700, 'c2', 'Beta')];
  const evidence = [
    { invoiceId: 'a', type: 'PAYMENT_RECEIVED', amountCents: 4000, date: '2026-10-01', verified: true },
    { invoiceId: 'b', type: 'PAYMENT_RECEIVED', amountCents: 5000, date: '2026-11-10', verified: true },
    { invoiceId: 'b', type: 'REFUND_ISSUED', amountCents: 500, date: '2026-11-20', verified: true },
    { invoiceId: 'c', type: 'PAYMENT_RECEIVED', amountCents: 700, date: '2026-11-03', verified: false },
  ];
  const r = customerStatements({ invoices, evidence, from: '2026-11-01', to: '2026-11-30' });
  const alpha = r.statements.find((s) => s.customerName === 'Alpha');
  assert.equal(alpha.openingCents, 6000);
  assert.deepEqual(alpha.lines.map((l) => [l.kind, l.balanceCents]), [['INVOICE', 11000], ['PAYMENT', 6000], ['REFUND', 6500]]);
  assert.equal(alpha.closingCents, 6500);
  const beta = r.statements.find((s) => s.customerName === 'Beta');
  assert.equal(beta.closingCents, 700);
  assert.equal(r.excludedSyntheticEvidence, 1);
  assert.deepEqual(customerStatements({ invoices, evidence, from: '2025-01-01', to: '2025-01-31' }).statements, []);
  assert.throws(() => customerStatements({ invoices, evidence, from: '2026-12-01', to: '2026-11-01' }), { code: 'INVALID_PERIOD' });
});
