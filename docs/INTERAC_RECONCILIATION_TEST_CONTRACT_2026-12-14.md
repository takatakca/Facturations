# Interac invoice reconciliation — test contract (2026-12-14)

Status: **test/specification only**. Nothing in this document enables Interac payment reconciliation, marks an invoice paid, issues an invoice, sends email, changes production data, or performs a financial operation.

## Current fail-closed behavior verified

The existing bank import path is an OWNER-only import/reconciliation tool for bank statement rows. Outgoing negative rows may be manually reconciled to an approved expense only when the amount/date/vendor evidence is sufficient. Incoming positive rows are retained as bank evidence but are rejected by the expense reconciliation path with `BANK_LINE_NOT_EXPENSE`.

The bank path does not write `facturations_payment_evidence` or `facturations_payment_evidence_summary`. Therefore an incoming Interac line, even if its amount equals an invoice total, cannot currently move an invoice to `PARTIALLY_PAID`, `PAID`, or `OVERPAID`.

Bank line fingerprints are deterministic, business-scoped, and include date, exact integer-cent amount, normalized description, and an occurrence index for truly identical same-day rows. This supports duplicate suppression across overlapping imports while preserving two legitimate identical rows in the same statement.

## Minimum contract before any future Interac-to-invoice feature

1. **Explicit source identity.** A candidate must retain the immutable bank transaction id, bank-import fingerprint, line fingerprint, statement date, exact integer-cent amount, and original normalized description.
2. **Verifiable transfer reference.** A normalized Interac/bank confirmation reference must be captured from a source field that can be audited. A match must never be accepted from amount alone or from a guessed substring.
3. **Issued invoice only.** Matching may target an existing tenant-scoped issued invoice; drafts and foreign-tenant invoices are ineligible.
4. **Fail closed on ambiguity.** Missing reference, multiple invoice candidates, reference conflict, currency mismatch, unsafe amount, or tenant mismatch must produce no payment evidence.
5. **Idempotency and race safety.** A business-scoped unique key must prevent the same bank transaction/reference from being accepted twice, including concurrent confirmation.
6. **Append-only audit.** Confirmation must create immutable evidence linking the bank transaction and issued invoice. It must not mutate the bank row or rewrite prior evidence.
7. **Derived financial state only.** Invoice payment state must remain a projection from accepted payment evidence. No bank import or candidate-matching code may directly set a `PAID` flag.
8. **Owner confirmation.** Any future match must remain an explicit authenticated OWNER action with a review screen showing invoice identity, amount, date, reference and source transaction.
9. **No external action.** Reconciliation itself sends no email, initiates no Interac transfer, creates no charge/refund and performs no provider API call.

## Required edge/regression matrix

- positive Interac deposit stays bank evidence only;
- amount-only coincidence never creates payment evidence;
- same transaction present in overlapping statement files remains idempotent;
- two legitimate identical same-day deposits remain distinct;
- same date/amount but different references remain distinct;
- partial payment and overpayment are represented only after valid evidence exists;
- missing/ambiguous reference fails closed;
- foreign business/invoice fails closed;
- unissued draft fails closed;
- duplicate confirmation and concurrent confirmation produce at most one evidence record;
- later reversal/refund requires explicit lineage and never deletes prior evidence;
- audit history remains append-only.

## Evidence in this branch

- `tests/interac-reconciliation-boundaries.test.js`: incoming Interac deposit cannot enter expense reconciliation or payment-evidence tables; overlapping-import fingerprint stability; distinct-reference fingerprint regression.
- Existing `tests/bank-csv-import.test.js`: exact cents, deterministic fingerprints, tenant scoping, duplicate identical-line occurrence handling, hostile CSV/description boundaries.
- Existing `tests/bank-import-store.test.js`: file import idempotency, OWNER gate, insufficient-evidence rejection and manual expense reconciliation.
- Existing `tests/bank-reconciliation-schema.test.js`: tenant constraints and immutable bank/reconciliation history in isolated PostgreSQL.
- Existing `tests/payment-evidence-store.integration.test.js`: append-only evidence, transaction reuse conflict, idempotent events, partial/paid/overpaid/refund projections, tenant isolation.

This contract intentionally leaves the production implementation absent until a verifiable Interac reference source and an owner-reviewed persistence design are available.
