-- =============================================================================
-- HIMGIRI BILLER — 017 PARTY CUSTOM INVENTORY TOGGLE & PARTY-WISE PRODUCT PRICES
-- Allows toggling Custom Inventory per customer in the Party module so
-- party-wise prices can be managed per product (and per party) and auto-applied
-- during invoicing.
-- =============================================================================

-- 1. Toggle on customers indicating custom per-product inventory pricing is enabled
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS custom_inventory_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Per-(org, customer, product) custom unit sales prices
CREATE TABLE IF NOT EXISTS public.party_product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  party_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  custom_price NUMERIC(12,2) NOT NULL CHECK (custom_price >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, party_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_party_product_prices_org_party
  ON public.party_product_prices (org_id, party_id);

CREATE INDEX IF NOT EXISTS idx_party_product_prices_org_product
  ON public.party_product_prices (org_id, product_id);

ALTER TABLE public.party_product_prices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Org members manage party product prices" ON public.party_product_prices;
CREATE POLICY "Org members manage party product prices"
  ON public.party_product_prices
  FOR ALL
  TO authenticated
  USING (public.is_org_member(org_id))
  WITH CHECK (public.is_org_member(org_id));

-- 3. Allow 'party_price' pricing_mode snapshot on document_items
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.document_items'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%pricing_mode%'
  LOOP
    EXECUTE format('ALTER TABLE public.document_items DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.document_items
  ADD CONSTRAINT document_items_pricing_mode_check
  CHECK (pricing_mode IN ('manual', 'step_rate', 'litre_rate', 'party_price'));

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.party_product_prices;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
