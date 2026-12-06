-- First-party, tenant-scoped reusable product/service catalog.
-- Apply ONLY through the locked dedicated Facturations migrator after 001-046.
-- No external provider calls, Wave references, or invoice writes.
BEGIN;

CREATE TABLE facturations_catalog_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  sku text,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents BETWEEN 0 AND 999999999999),
  currency text NOT NULL DEFAULT 'CAD' CHECK (currency = 'CAD'),
  tax_codes text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (tax_codes <@ ARRAY['TPS','TVQ']::text[]
      AND cardinality(tax_codes) <= 2
      AND array_position(tax_codes, NULL) IS NULL
      AND (cardinality(tax_codes) < 2 OR tax_codes[1] <> tax_codes[2])),
  active boolean NOT NULL DEFAULT true,
  revision integer NOT NULL DEFAULT 1 CHECK (revision BETWEEN 1 AND 2147483647),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id),
  CONSTRAINT facturations_catalog_sku_syntax CHECK (
    sku IS NULL OR (length(sku) BETWEEN 1 AND 64 AND sku ~ '^[A-Za-z0-9._-]+$')
  )
);
CREATE UNIQUE INDEX facturations_catalog_products_sku_unique
  ON facturations_catalog_products(business_id, lower(sku)) WHERE sku IS NOT NULL;
CREATE INDEX facturations_catalog_products_tenant_name
  ON facturations_catalog_products(business_id, name, id);

CREATE TABLE facturations_catalog_product_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id text NOT NULL CHECK (length(business_id) BETWEEN 1 AND 200),
  product_id uuid NOT NULL,
  changed_by uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('CREATED','UPDATED')),
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(business_id,product_id,revision),
  FOREIGN KEY(business_id,product_id)
    REFERENCES facturations_catalog_products(business_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(business_id,changed_by)
    REFERENCES facturations_staff_users(business_id,id) ON DELETE RESTRICT
);
CREATE INDEX facturations_catalog_events_product_history
  ON facturations_catalog_product_events(business_id,product_id,recorded_at DESC);
-- History is append-only and is never exposed to unauthenticated clients.
CREATE OR REPLACE FUNCTION facturations_catalog_events_immutable()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Catalog history is immutable' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER facturations_catalog_events_no_update
  BEFORE UPDATE OR DELETE ON facturations_catalog_product_events
  FOR EACH ROW EXECUTE FUNCTION facturations_catalog_events_immutable();

COMMIT;
