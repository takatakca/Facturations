-- Double-entry general ledger for Facturations.
-- Only a live OWNER application session may invoke posting. PostgreSQL independently
-- verifies the approved expense, owner identity, source amount and balanced lines.
BEGIN;

CREATE TABLE facturations_ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  account_code text NOT NULL CHECK (account_code ~ '^[A-Z0-9._-]{1,32}$'),
  account_name text NOT NULL CHECK (length(account_name) BETWEEN 1 AND 120),
  account_type text NOT NULL CHECK (account_type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
  normal_balance text NOT NULL CHECK (normal_balance IN ('DEBIT','CREDIT')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (normal_balance = CASE WHEN account_type IN ('ASSET','EXPENSE') THEN 'DEBIT' ELSE 'CREDIT' END),
  UNIQUE (business_id,id),
  UNIQUE (business_id,account_code)
);

CREATE TABLE facturations_journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_number bigint GENERATED ALWAYS AS IDENTITY,
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  entry_date date NOT NULL,
  source_type text NOT NULL CHECK (source_type = 'EXPENSE'),
  source_id uuid NOT NULL,
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  currency text NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id),
  UNIQUE (business_id,entry_number),
  UNIQUE (business_id,source_type,source_id)
);

CREATE TABLE facturations_journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  journal_entry_id uuid NOT NULL,
  account_id uuid NOT NULL,
  line_number smallint NOT NULL CHECK (line_number BETWEEN 1 AND 100),
  debit_cents bigint NOT NULL DEFAULT 0 CHECK (debit_cents BETWEEN 0 AND 999999999999),
  credit_cents bigint NOT NULL DEFAULT 0 CHECK (credit_cents BETWEEN 0 AND 999999999999),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((debit_cents > 0 AND credit_cents = 0) OR (credit_cents > 0 AND debit_cents = 0)),
  UNIQUE (business_id,id),
  UNIQUE (business_id,journal_entry_id,line_number),
  FOREIGN KEY (business_id,journal_entry_id)
    REFERENCES facturations_journal_entries(business_id,id),
  FOREIGN KEY (business_id,account_id)
    REFERENCES facturations_ledger_accounts(business_id,id)
);

CREATE TABLE facturations_journal_postings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  journal_entry_id uuid NOT NULL,
  posted_by uuid NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id),
  UNIQUE (business_id,journal_entry_id),
  FOREIGN KEY (business_id,journal_entry_id)
    REFERENCES facturations_journal_entries(business_id,id)
);

CREATE FUNCTION facturations_reject_journal_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'General ledger history is immutable' USING ERRCODE='55000';
END;
$$;

CREATE TRIGGER facturations_ledger_accounts_immutable
  BEFORE UPDATE OR DELETE ON facturations_ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_journal_mutation();
CREATE TRIGGER facturations_journal_entries_immutable
  BEFORE UPDATE OR DELETE ON facturations_journal_entries
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_journal_mutation();
CREATE TRIGGER facturations_journal_lines_immutable
  BEFORE UPDATE OR DELETE ON facturations_journal_lines
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_journal_mutation();
CREATE TRIGGER facturations_journal_postings_immutable
  BEFORE UPDATE OR DELETE ON facturations_journal_postings
  FOR EACH ROW EXECUTE FUNCTION facturations_reject_journal_mutation();

CREATE FUNCTION facturations_validate_journal_line_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM facturations_journal_postings
     WHERE business_id=NEW.business_id AND journal_entry_id=NEW.journal_entry_id
  ) THEN
    RAISE EXCEPTION 'Posted journal entries cannot receive additional lines'
      USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER facturations_journal_line_before_posting
  BEFORE INSERT ON facturations_journal_lines
  FOR EACH ROW EXECUTE FUNCTION facturations_validate_journal_line_insert();

CREATE FUNCTION facturations_validate_journal_posting()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  line_count integer;
  debit_total numeric;
  credit_total numeric;
  has_expense_debit boolean;
  has_asset_or_liability_credit boolean;
  source_expense_total bigint;
  source_expense_date date;
  source_approved boolean;
  owner_valid boolean;
  entry_source_type text;
  entry_source_id uuid;
  entry_date_value date;
  entry_creator uuid;
BEGIN
  SELECT entry_date,source_type,source_id,created_by
    INTO entry_date_value,entry_source_type,entry_source_id,entry_creator
    FROM facturations_journal_entries
   WHERE business_id=NEW.business_id AND id=NEW.journal_entry_id;

  SELECT count(*)::integer,COALESCE(sum(debit_cents),0),COALESCE(sum(credit_cents),0)
    INTO line_count,debit_total,credit_total
    FROM facturations_journal_lines
   WHERE business_id=NEW.business_id AND journal_entry_id=NEW.journal_entry_id;

  SELECT EXISTS (
    SELECT 1 FROM facturations_journal_lines l
    JOIN facturations_ledger_accounts a
      ON a.business_id=l.business_id AND a.id=l.account_id
    WHERE l.business_id=NEW.business_id AND l.journal_entry_id=NEW.journal_entry_id
      AND l.debit_cents>0 AND a.account_type='EXPENSE'
  ) INTO has_expense_debit;

  SELECT EXISTS (
    SELECT 1 FROM facturations_journal_lines l
    JOIN facturations_ledger_accounts a
      ON a.business_id=l.business_id AND a.id=l.account_id
    WHERE l.business_id=NEW.business_id AND l.journal_entry_id=NEW.journal_entry_id
      AND l.credit_cents>0 AND a.account_type IN ('ASSET','LIABILITY')
  ) INTO has_asset_or_liability_credit;

  SELECT d.total_cents,d.expense_date,EXISTS (
    SELECT 1 FROM facturations_expense_reviews r
     WHERE r.business_id=d.business_id AND r.expense_draft_id=d.id
       AND r.decision='APPROVED_FOR_ENTRY_REVIEW'
  ) INTO source_expense_total,source_expense_date,source_approved
    FROM facturations_expense_drafts d
   WHERE d.business_id=NEW.business_id AND d.id=entry_source_id;

  SELECT EXISTS (
    SELECT 1 FROM facturations_staff_users u
     WHERE u.business_id=NEW.business_id AND u.id=NEW.posted_by
       AND u.enabled AND u.email_verified_at IS NOT NULL AND u.role='OWNER'
  ) INTO owner_valid;

  IF entry_source_type <> 'EXPENSE' OR source_expense_total IS NULL
     OR NOT source_approved OR entry_date_value <> source_expense_date
     OR debit_total <> source_expense_total OR NEW.posted_by <> entry_creator
     OR NOT owner_valid OR line_count < 2 OR debit_total <= 0
     OR debit_total <> credit_total OR NOT has_expense_debit
     OR NOT has_asset_or_liability_credit THEN
    RAISE EXCEPTION 'Journal posting must be a balanced OWNER posting of an approved expense'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER facturations_journal_posting_balanced
  BEFORE INSERT ON facturations_journal_postings
  FOR EACH ROW EXECUTE FUNCTION facturations_validate_journal_posting();

CREATE INDEX facturations_journal_entries_date
  ON facturations_journal_entries(business_id,entry_date DESC,entry_number DESC);
CREATE INDEX facturations_journal_lines_account
  ON facturations_journal_lines(business_id,account_id,journal_entry_id);

COMMIT;
