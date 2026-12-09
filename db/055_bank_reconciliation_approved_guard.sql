-- Database-side guard for explicit bank reconciliation (migration 054).
-- Enforce exact debit amount and an already OWNER-approved expense even if an
-- application path bypasses the JavaScript store. Date/vendor evidence remains
-- an additional application-level requirement.
BEGIN;

CREATE FUNCTION facturations_validate_bank_reconciliation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bank_amount bigint;
  expense_total bigint;
  expense_approved boolean;
BEGIN
  SELECT amount_cents INTO bank_amount
    FROM facturations_bank_transactions
   WHERE business_id=NEW.business_id AND id=NEW.bank_transaction_id;

  SELECT total_cents INTO expense_total
    FROM facturations_expense_drafts
   WHERE business_id=NEW.business_id AND id=NEW.expense_draft_id;

  SELECT EXISTS (
    SELECT 1 FROM facturations_expense_reviews
     WHERE business_id=NEW.business_id
       AND expense_draft_id=NEW.expense_draft_id
       AND decision='APPROVED_FOR_ENTRY_REVIEW'
  ) INTO expense_approved;

  IF bank_amount IS NULL OR expense_total IS NULL OR bank_amount >= 0
     OR -bank_amount <> NEW.matched_amount_cents
     OR expense_total <> NEW.matched_amount_cents
     OR NOT expense_approved THEN
    RAISE EXCEPTION 'Bank reconciliation does not match an approved expense'
      USING ERRCODE='23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER facturations_bank_reconciliation_approved_match
  BEFORE INSERT ON facturations_bank_reconciliations
  FOR EACH ROW EXECUTE FUNCTION facturations_validate_bank_reconciliation();

COMMIT;
