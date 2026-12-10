'use strict';

// OWNER-only, READ-ONLY reports over issued invoices, recorded payment evidence, approved
// expenses and imported bank rows. SELECT only inside a READ ONLY transaction: it cannot
// change, issue, send or charge anything. Tenant-scoped on every query; fails closed (no
// silent truncation) when a tenant has more rows than a report can safely load.
const crypto = require('node:crypto');
const { taxReport, receivablesAging, cashFlow, salesByClient, salesByProduct, revenueEntryProposals, customerStatements, ReportError, dayNumber } = require('./sales-reports');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const LIMIT = 5000;

class ReportsStoreError extends Error {
  constructor(code, statusCode = 422) { super(code); this.name = 'ReportsStoreError'; this.code = code; this.statusCode = statusCode; }
}

function createReportsStore({ pool, businessId } = {}) {
  if (!pool?.connect || typeof businessId !== 'string' || !businessId.trim()) {
    throw new TypeError('Dedicated PostgreSQL and tenant required');
  }
  const tenant = businessId.trim();
  const num = (v, code) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new ReportsStoreError(code, 503); return n; };

  async function getReports({ sessionToken, ownerId, from, to, asOf } = {}) {
    if (!TOKEN.test(sessionToken || '') || !UUID.test(ownerId || '')) throw new ReportsStoreError('OWNER_SESSION_REQUIRED', 401);
    try { dayNumber(from, 'INVALID_PERIOD'); dayNumber(to, 'INVALID_PERIOD'); dayNumber(asOf, 'INVALID_AS_OF'); } catch (e) { throw new ReportsStoreError(e.code || 'INVALID_PERIOD'); }
    const client = await pool.connect();
    let begun = false;
    try {
      await client.query('BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ');
      begun = true;
      const hash = crypto.createHash('sha256').update(sessionToken).digest();
      const auth = await client.query(
        `SELECT u.id FROM facturations_staff_sessions s
           JOIN facturations_staff_users u ON u.business_id=s.business_id AND u.id=s.user_id
          WHERE s.business_id=$1 AND s.user_id=$2 AND s.token_hash=$3 AND s.revoked_at IS NULL
            AND s.expires_at>now() AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'`,
        [tenant, ownerId, hash]);
      if (auth.rows.length !== 1) throw new ReportsStoreError('OWNER_AUTH_REQUIRED', 403);

      const inv = (await client.query(
        `SELECT i.id,d.customer_id,i.official_invoice_number,i.issued_snapshot
           FROM facturations_issued_invoices i
           JOIN invoice_drafts d ON d.business_id=i.business_id AND d.id=i.draft_id
          WHERE i.business_id=$1 ORDER BY i.provider_confirmed_at,i.id LIMIT ${LIMIT + 1}`, [tenant])).rows;
      const evi = (await client.query(
        `SELECT issued_invoice_id,event_type,amount_cents::text AS amount_cents,
                (occurred_at AT TIME ZONE 'America/Toronto')::date::text AS day,source_mode
           FROM facturations_payment_evidence WHERE business_id=$1 ORDER BY occurred_at,id LIMIT ${LIMIT * 4 + 1}`, [tenant])).rows;
      const exp = (await client.query(
        `SELECT DISTINCT ON (e.receipt_file_id) e.expense_date::text AS day,e.subtotal_cents::text AS subtotal,
                e.tps_cents::text AS tps,e.tvq_cents::text AS tvq
           FROM facturations_expense_drafts e
           JOIN facturations_expense_reviews r ON r.business_id=e.business_id AND r.expense_draft_id=e.id
          WHERE e.business_id=$1 AND r.decision='APPROVED_FOR_ENTRY_REVIEW'
          ORDER BY e.receipt_file_id,e.revision DESC LIMIT ${LIMIT + 1}`, [tenant])).rows;
      const bank = (await client.query(
        `SELECT transaction_date::text AS day,amount_cents::text AS amount
           FROM facturations_bank_transactions WHERE business_id=$1 AND transaction_date BETWEEN $2 AND $3
          ORDER BY transaction_date,id LIMIT ${LIMIT + 1}`, [tenant, from, to])).rows;
      if (inv.length > LIMIT || evi.length > LIMIT * 4 || exp.length > LIMIT || bank.length > LIMIT) throw new ReportsStoreError('REPORT_TOO_LARGE', 503);

      const invoices = inv.map((r) => {
        const s = r.issued_snapshot || {};
        return {
          id: r.id, customerId: r.customer_id ?? null, number: r.official_invoice_number, customerName: String(s.customer?.name ?? ''),
          invoiceDate: s.invoiceDate, dueDate: s.dueDate, subtotalCents: s.subtotalCents, taxableSubtotalCents: s.taxableSubtotalCents,
          totalCents: s.totalCents, lines: Array.isArray(s.lines) ? s.lines.map((l) => ({ description: l.description, quantity: l.quantity, taxable: l.taxable, lineTotalCents: l.lineTotalCents })) : null, taxes: Array.isArray(s.taxes) ? s.taxes.map((t) => ({ code: String(t.code), amountCents: t.amountCents })) : null,
        };
      });
      const evidence = evi.map((r) => ({ invoiceId: r.issued_invoice_id, type: r.event_type, amountCents: num(r.amount_cents, 'INVALID_EVIDENCE'), date: r.day, verified: r.source_mode === 'VERIFIED_PROVIDER_WEBHOOK' }));
      const expenses = exp.map((r) => ({ date: r.day, subtotalCents: num(r.subtotal, 'INVALID_EXPENSE'), tpsCents: num(r.tps, 'INVALID_EXPENSE'), tvqCents: num(r.tvq, 'INVALID_EXPENSE') }));
      const bankTransactions = bank.map((r) => ({ date: r.day, amountCents: num(r.amount, 'INVALID_BANK_TRANSACTION') }));
      await client.query('COMMIT');
      begun = false;
      try {
        return Object.freeze({
          tax: taxReport({ invoices, expenses, from, to }),
          receivables: receivablesAging({ invoices, evidence, asOf }),
          cashFlow: cashFlow({ evidence, bankTransactions, from, to }),
          salesByClient: salesByClient({ invoices, evidence, from, to }),
          salesByProduct: salesByProduct({ invoices, from, to }),
          statements: customerStatements({ invoices, evidence, from, to }),
          revenueProposals: revenueEntryProposals({ invoices, from, to }),
          readOnly: true,
        });
      } catch (error) {
        if (error instanceof ReportError) throw new ReportsStoreError(error.code, error.code === 'AMOUNT_OVERFLOW' ? 503 : 422);
        throw error;
      }
    } catch (error) {
      if (begun) { try { await client.query('ROLLBACK'); } catch { /* keep original error */ } }
      throw error;
    } finally { client.release(); }
  }
  return Object.freeze({ getReports });
}

module.exports = { createReportsStore, ReportsStoreError };
