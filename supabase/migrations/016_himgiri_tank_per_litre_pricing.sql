-- =============================================================================
-- HIMGIRI BILLER — 016 HIMGIRI-ONLY TANK PER-LITRE PRICING
-- Mirrors ladder per-step pricing (`step_rate`) for Water Tanks (`litre_rate`),
-- restricted strictly to the primary Himgiri Store organization.
-- =============================================================================

-- 1. Per-customer negotiated Tank price per litre (₹/L) — Himgiri Store only
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS litre_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS litre_rate_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (litre_rate_source IN ('manual', 'mart_sync'));

-- Enforce at DB level that non-Himgiri stores cannot store a non-zero litre_rate
CREATE OR REPLACE FUNCTION public.enforce_himgiri_only_litre_rate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_himgiri BOOLEAN := FALSE;
BEGIN
  IF COALESCE(NEW.litre_rate, 0) > 0 THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.organizations o
      WHERE o.id = NEW.org_id
        AND o.is_primary_seller = TRUE
        AND (
          upper(btrim(COALESCE(o.gstin, ''))) = '09HFHPB4839F1ZB'
          OR COALESCE(o.name, '') ILIKE '%himgiri%'
          OR COALESCE(o.legal_name, '') ILIKE '%kieshna%'
          OR COALESCE(o.legal_name, '') ILIKE '%himgiri%'
          OR lower(btrim(COALESCE(o.brand_slug, ''))) IN ('himgiri', 'himgiri-ladders')
        )
    ) INTO v_is_himgiri;

    IF NOT v_is_himgiri THEN
      NEW.litre_rate := 0;
      NEW.litre_rate_source := 'manual';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_himgiri_only_litre_rate ON public.customers;
CREATE TRIGGER trg_customers_himgiri_only_litre_rate
  BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_himgiri_only_litre_rate();

-- 2. Tank capacity (litres) & optional 'tank' item_kind on products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS litres NUMERIC(12,2);

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_item_kind_check;

ALTER TABLE public.products
  ADD CONSTRAINT products_item_kind_check
  CHECK (item_kind IN ('finished', 'assembly', 'component', 'raw_material', 'general', 'service', 'tank'));

-- 3. Historical litres + litre_rate snapshot on document_items
ALTER TABLE public.document_items
  ADD COLUMN IF NOT EXISTS litres NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS litre_rate NUMERIC(12,2);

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
  CHECK (pricing_mode IN ('manual', 'step_rate', 'litre_rate'));

-- 4. Optional live order snapshot support for tank per-litre rate
ALTER TABLE public.mart_orders_mirror
  ADD COLUMN IF NOT EXISTS customer_litre_rate NUMERIC(12,2) NOT NULL DEFAULT 0;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
