'use strict';

// All writers use the same transaction-scoped lock. Call only inside the
// OWNER-authorized transaction. No UPDATE grant on immutable history is needed.
function lockReceipt(client, tenant, receiptId) {
  return client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    ['expense-review:' + tenant + ':' + receiptId]);
}

async function readForPosting(client, tenant, draftId, recheckOwner) {
  const draft = await client.query(
    'SELECT d.receipt_file_id FROM facturations_expense_drafts d WHERE d.business_id=$1 AND d.id=$2',
    [tenant, draftId]);
  if (!draft.rows.length) return draft;
  await lockReceipt(client, tenant, draft.rows[0].receipt_file_id);
  await recheckOwner();
  // A second statement sees the committed history after waiting under READ COMMITTED.
  return client.query(
    `SELECT d.id, d.expense_date::text AS date, d.vendor, d.total_cents, d.currency, v.decision,
            EXISTS (
              SELECT 1 FROM facturations_expense_drafts other
              JOIN facturations_expense_reviews approval
                ON approval.business_id=other.business_id AND approval.expense_draft_id=other.id
              WHERE other.business_id=d.business_id AND other.receipt_file_id=d.receipt_file_id
                AND other.id<>d.id AND approval.decision='APPROVED_FOR_ENTRY_REVIEW'
            ) AS multiple_approvals
       FROM facturations_expense_drafts d
       JOIN facturations_expense_reviews v ON v.business_id=d.business_id AND v.expense_draft_id=d.id
      WHERE d.business_id=$1 AND d.id=$2`, [tenant, draftId]);
}

module.exports = { lockReceipt, readForPosting };
