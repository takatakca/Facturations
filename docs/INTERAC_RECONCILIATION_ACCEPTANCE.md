# Interac reconciliation — acceptance specification (pre-implementation)

Status: design/test contract only. No Interac adapter, webhook, API call, migration, invoice status transition, payment event, or production write is implemented by this document.

## Supported rails must remain distinct
- Interac Business Request Money and an institution's Instant Payments API are separate products/contracts. Do not infer that access to one grants access to the other.
- No provider or rail is selected. Implementation is blocked until the owner supplies/approves the institution, product, mandate/contract, API version, sandbox, production onboarding and documented event semantics.
- If BMO Instant Payments is later selected, model its documented statuses explicitly: ACTC (initial validation) and ACSP (settlement in progress) are non-terminal; ACCC is the documented beneficiary-credit terminal status. Do not generalize these codes to another provider without its contract.

## Evidence required before a transaction can be considered settled
1. Authenticated provider provenance (approved OAuth/mTLS or signed callback per the selected contract; validate issuer, audience, signature/certificate, timestamp and replay window).
2. Stable immutable provider transaction identifier. If the provider does not expose one, automatic reconciliation is disabled; a free-text memo or email subject is not a substitute.
3. Provider account identity mapped to the exact Facturations tenant, without exposing bank account numbers in logs.
4. Provider status mapped through a versioned allowlist; only the contract-defined terminal beneficiary-credit state can become settlement evidence.
5. CAD currency, integer cents, exact positive amount, value/settlement date and the complete remittance/reference value as supplied by the provider.
6. Payload hash and redacted evidence locator sufficient for audit/replay investigation; never store credentials or unredacted secrets.

CSV/OFX imports, screenshots, email notifications, user-entered references and unverified statements remain evidence/candidates only. They must never create a payment event or set an invoice to PAID.

## Matching and idempotency invariants
- Scope every lookup and uniqueness rule by business/tenant.
- Canonical idempotency key: (tenant_id, provider_id, provider_account_ref, provider_transaction_id). Enforce with a database unique constraint; do not rely only on a pre-insert SELECT.
- Preserve the original provider reference byte-for-byte for audit; use a separately versioned normalized form for matching. Never silently trim, case-fold or discard significant characters.
- A duplicate delivery of the same provider event returns the original receipt/result and creates no second payment, ledger entry or audit event that implies a second settlement.
- Same idempotency key with a different amount, currency, beneficiary, invoice reference or payload identity is a conflict/quarantine, not an update.
- Match only within the same tenant and exact invoice reference, CAD currency and amount. A fuzzy name/date/amount match may suggest a human review candidate but cannot settle an invoice.
- Partial payments, overpayments, reversals, refunds and chargebacks require distinct explicit states and append-only compensating events. Never coerce them to full PAID.

## Audit and state transition
Append an immutable audit record for every received, verified, rejected, duplicate, matched, manually reviewed, settled, reversed or quarantined event. Record provider/rail/version, stable provider ID, tenant, invoice ID (if any), reference, amount/currency, provider status, evidence hash, event/received timestamps, verification outcome, actor/system identity, correlation/idempotency key and prior/new state. Redact bank credentials and personal account data.

Only a verified terminal settlement event plus exact tenant/invoice/reference/currency/amount match may create a payment event, and only after separate owner-approved implementation and test gates. Keep raw bank evidence distinct from invoice/payment ledger entries.

## Required isolated tests before any adapter exists
1. Missing/blank/oversized/malformed provider transaction ID fails closed.
2. Same event delivered twice sequentially and concurrently creates one receipt/payment/audit settlement.
3. Same ID with changed amount, currency, beneficiary, reference or payload hash is quarantined and cannot overwrite the first event.
4. Same provider ID under another tenant remains isolated; cross-tenant invoice/reference lookup is denied.
5. ACTC and ACSP (or equivalent non-terminal provider statuses) never settle; terminal beneficiary-credit status may proceed only after all exact matches.
6. Wrong invoice reference, amount by one cent, currency, beneficiary/account mapping or tenant blocks settlement.
7. Positive bank credits remain bank evidence only; expense reconciliation rejects them and rolls back (covered in PR #317). Overlapping statement imports keep a stable line fingerprint, two truly identical same-day credits retain distinct occurrence fingerprints, and equal date/amount with different reference text remains distinct. The disposable-PostgreSQL regression also requires two different statement files containing the same credit line to persist two import batches but only one copy of that overlapping transaction row.
8. Missing/unverified signature, wrong issuer/audience, expired timestamp, replay nonce, invalid certificate or revoked provider mapping is rejected.
9. Duplicate webhook after timeout/retry returns the original result without a second ledger/payment event.
10. Partial amount, overpayment, reversal, refund and out-of-order status transitions remain pending/review or append compensating events; no silent PAID.
11. Audit records are append-only, tenant-scoped, redacted and include rejection/duplicate outcomes.
12. Transaction rollback on any failed verification/match leaves invoice/payment/ledger state unchanged.

## Current code boundary and next gate
src/bank-import-store.js currently imports CSV/OFX using a SHA-256 whole-file fingerprint and per-line fingerprint; reconcile() is an expense-only workflow and explicitly rejects amount_cents >= 0 with BANK_LINE_NOT_EXPENSE. Its successful expense reconciliation returns ledgerPosted:false. This is not an Interac integration and must not be repurposed as one.

Next engineering step after owner-approved provider contract: add provider-neutral receipt/event model and isolated PostgreSQL constraints/tests on a dedicated disposable database; keep invoice payment-state mutation separate and disabled until the owner approves the precise rail, terminal status mapping and end-to-end sandbox evidence.

Safety: no merge, deployment, migration, provider call, email, invoice issuance, payment, refund, production database access or production write is authorized by this specification.

## Current regression evidence added in PR #317

The isolated test suite now exercises both positive-credit CSV shapes plus three fingerprint boundaries without a live database or provider: overlapping statement files preserve the same transaction fingerprint; repeated identical same-day credits remain separate occurrences; and same date/amount with distinct reference text cannot collapse to one fingerprint. These tests protect candidate evidence and deduplication behavior only. They do not promote CSV text to verified settlement evidence and do not enable invoice payment state changes.


## PostgreSQL synthetic-tenant regression added on 2026-12-14 (PR #317)

`tests/bank-import-store.integration.test.js` adds a real PostgreSQL integration test gated by `FACTURATIONS_TEST_DATABASE_URL`. It refuses non-local hosts, any database path other than `/facturations_test`, and any configured `FACTURATIONS_DATABASE_URL`.

- Creates two unique fictional tenants and verified synthetic OWNER sessions.
- Races two identical imports in tenant A; the unique constraint must yield one persisted import and one duplicate result, with exactly one transaction row.
- Imports a second, different statement that overlaps the original credit line; the new batch is retained for audit while `(business_id, fingerprint)` permits only one persisted copy of the repeated credit transaction.
- Imports the same CSV in tenant B and verifies it creates an independent batch/transaction; tenant B cannot use tenant A's OWNER session and its list contains only tenant B's transaction.
- Creates synthetic receipt metadata and a manually approved expense in tenant A, then verifies the positive bank credit is rejected as `BANK_LINE_NOT_EXPENSE` with no reconciliation row.
- Attempts the same bypass directly against PostgreSQL; migration 055 must reject it with SQLSTATE `23514`.
- Confirms no payment-evidence row or general-ledger journal entry is created by the bank import/reconciliation attempt.

This test proves application/store tenant scoping and the migration-055 debit-only guard on a disposable PostgreSQL database. It does not prove an Interac provider adapter, provider settlement, or production behavior. The exact new PR head must complete CI before this test is marked verified.

## PostgreSQL RLS status — not implemented / not verified

A source review of the current migrations and application did not find `ENABLE ROW LEVEL SECURITY` or `CREATE POLICY` declarations for the tenant tables. The existing controls are explicit `business_id` predicates in store queries, tenant-scoped composite foreign keys, OWNER-session verification, a heuristic static SQL scope guard (`tests/tenant-scope-static.test.js`), and a runtime role that is configured without `BYPASSRLS`. These are application-enforced tenant boundaries, not PostgreSQL Row-Level Security. A role attribute of `rolbypassrls=false` does not enable RLS.

Do not report RLS as enabled or certified. If database-enforced RLS is required, design and review a separate migration and safe transaction-local tenant-context contract, then test missing context, pool reuse, cross-tenant reads/writes, runtime-role behavior and owner/migrator separation on disposable PostgreSQL. No RLS migration is included in this PR.

## Existing refund regression boundary

The main-branch integration suite `tests/payment-evidence-store.integration.test.js` already covers synthetic-only payment evidence, duplicate event replay, transaction-ID reuse conflicts, missing refund parent rejection, same-invoice/provider refund lineage, partial refunds, overpayment and `REFUND_EXCEEDS_PAYMENTS` projection, cross-invoice and refund-to-refund database rejection, tenant-scoped reads, and append-only update/delete rejection. This is evidence-ledger testing with a synthetic processor; it does not execute a refund and is not an Interac integration. Interac refund/reversal handling remains blocked on the selected bank rail's contract, stable identifiers, finality and event semantics.


## Concurrent overlapping statement-file regression added on 2026-12-14

The disposable PostgreSQL integration test now imports two distinct synthetic statement files concurrently. Both contain the same previously unseen incoming-credit line, while each also contains a different non-overlapping line.

Required result:
- both source files are retained as separate import batches;
- the shared transaction fingerprint is persisted exactly once under the tenant-scoped unique constraint;
- both non-overlapping lines are persisted;
- the combined persisted-line count is exactly three (one shared line plus two unique lines);
- the final tenant inventory reflects four import batches and five transaction rows across the earlier sequential and new concurrent cases.

This specifically exercises concurrent line-level idempotency across different file fingerprints, not just concurrent duplicate upload of one identical file and not just sequential overlapping statements. It remains synthetic-only, local disposable PostgreSQL, and bank-evidence-only; it creates no payment evidence, invoice status, reconciliation, journal entry, or provider event. Exact-head CI must pass before this regression is considered verified.


## Imported bank evidence immutability regression added on 2026-12-14

The disposable PostgreSQL integration test now attempts direct SQL UPDATE and DELETE operations against both an imported bank transaction and its source import batch. Each operation must fail with SQLSTATE `55000` from the migration-054 immutable-history triggers. The test then continues to verify tenant isolation and the positive-credit reconciliation guard.

This is a database-side append-only evidence check, independent of the JavaScript store's behavior. It uses only the local disposable `/facturations_test` database and synthetic tenants; it does not touch production or create payment, invoice, reconciliation or ledger state. Exact-head CI is required before certification.
