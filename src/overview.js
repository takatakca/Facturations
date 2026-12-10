'use strict';

// Pure OWNER overview: month-to-date figures, receivables and the drafts waiting for the OWNER's
// review. Read-only; draft totals are never presented as revenue. No e-mail, no push: the "notification"
// is only what the OWNER sees when opening the page.

function computeOverview({ reports, templates, summary }) {
  if (!reports || !reports.tax || !reports.receivables || !reports.cashFlow) throw new TypeError('Invalid reports');
  if (!Array.isArray(templates)) throw new TypeError('Invalid templates');
  const ar = reports.receivables;
  const overdueLines = ar.lines.filter((l) => l.daysPastDue > 0);
  const approved = templates.filter((t) => t.status === 'APPROVED');
  const recurringDraftsCreated = templates.reduce((n, t) => n + (Number.isSafeInteger(t.drafts) ? t.drafts : 0), 0);
  const draftCount = Number(summary?.draftCount);
  return Object.freeze({
    period: reports.tax.period,
    monthSalesCents: reports.tax.salesCents,
    monthTaxBilledCents: reports.tax.collected.tpsCents + reports.tax.collected.tvqCents,
    monthInvoiceCount: reports.tax.invoiceCount,
    monthPaymentsCents: reports.cashFlow.totals.customerReceiptsCents,
    monthRefundsCents: reports.cashFlow.totals.customerRefundsCents,
    outstandingCents: ar.outstandingCents,
    overdueCents: ar.outstandingCents - ar.buckets.CURRENT,
    overdueCount: overdueLines.length,
    invoicesWithoutPaymentEvidence: ar.invoicesWithoutPaymentEvidence,
    draftsAwaitingReview: Number.isSafeInteger(draftCount) && draftCount >= 0 ? draftCount : 0,
    recurringApprovedTemplates: approved.length,
    recurringDraftsCreated,
    notices: Object.freeze([
      ...(draftCount > 0 ? ['DRAFTS_AWAIT_REVIEW'] : []),
      ...(overdueLines.length > 0 ? ['OVERDUE_INVOICES'] : []),
    ]),
  });
}

module.exports = { computeOverview };
