-- Apply ONLY to the dedicated Facturations database, after migrations 001-046.
-- Never run against another TAKATAK database.
-- Reusable sales-tax rates and product/service catalog, append-only by version:
-- every change inserts a new revision, so the runtime role needs no UPDATE
-- (and therefore takes no row lock) on these tables.
BEGIN;

CREATE OR REPLACE FUNCTION facturations_reject_catalog_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'tax rate and catalog history is append-only' USING ERRCODE = '23514';
END;
$$;

CREATE TABLE IF NOT EXISTS facturations_tax_rate_versions (
  business_id text NOT NULL,
  tax_code text NOT NULL CHECK (tax_code ~ '^[A-Z0-9_]{1,24}$'),
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  label_fr text NOT NULL CHECK (char_length(label_fr) BETWEEN 1 AND 80),
  label_en text NOT NULL CHECK (char_length(label_en) BETWEEN 1 AND 80),
  rate_milli_percent integer NOT NULL CHECK (rate_milli_percent BETWEEN 0 AND 100000),
  active boolean NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, tax_code, revision),
  FOREIGN KEY (business_id, created_by) REFERENCES facturations_staff_users(business_id, id) ON DELETE RESTRICT,
  -- Legal rates: a tax named TPS/GST is 5.000 %, TVQ/QST is 9.975 %. The retired
  -- Wave account displayed these inverted; that pair can never be stored.
  CONSTRAINT facturations_tax_rate_legal_gst CHECK (
    (tax_code || ' ' || label_fr || ' ' || label_en) !~* '(^|[^A-Za-z0-9])(TPS|GST)([^A-Za-z0-9]|$)'
    OR rate_milli_percent = 5000),
  CONSTRAINT facturations_tax_rate_legal_qst CHECK (
    (tax_code || ' ' || label_fr || ' ' || label_en) !~* '(^|[^A-Za-z0-9])(TVQ|QST)([^A-Za-z0-9]|$)'
    OR rate_milli_percent = 9975)
);

CREATE TABLE IF NOT EXISTS facturations_catalog_items (
  business_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  sku text CHECK (sku IS NULL OR sku ~ '^[A-Za-z0-9._-]{1,40}$'),
  kind text NOT NULL CHECK (kind IN ('PRODUCT', 'SERVICE')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, id),
  FOREIGN KEY (business_id, created_by) REFERENCES facturations_staff_users(business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS facturations_catalog_items_sku_idx
  ON facturations_catalog_items (business_id, lower(sku)) WHERE sku IS NOT NULL;

CREATE TABLE IF NOT EXISTS facturations_catalog_item_versions (
  business_id text NOT NULL,
  item_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  name_fr text NOT NULL CHECK (char_length(name_fr) BETWEEN 1 AND 160),
  name_en text NOT NULL CHECK (char_length(name_en) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  unit_price_minor bigint NOT NULL CHECK (unit_price_minor BETWEEN 0 AND 9999999999),
  currency text NOT NULL CHECK (currency = 'CAD'),
  default_tax_codes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(default_tax_codes) <= 8),
  active boolean NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, item_id, revision),
  FOREIGN KEY (business_id, item_id) REFERENCES facturations_catalog_items(business_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (business_id, created_by) REFERENCES facturations_staff_users(business_id, id) ON DELETE RESTRICT
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['facturations_tax_rate_versions', 'facturations_catalog_items',
                           'facturations_catalog_item_versions'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW ' ||
                   'EXECUTE FUNCTION facturations_reject_catalog_mutation()', t || '_append_only', t);
  END LOOP;
END $$;

COMMIT;
