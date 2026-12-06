-- =============================================================================
-- HIMGIRI BILLER — 007 REAL-TIME STOCKFLOW FINISHED LADDER INVENTORY SYNC
-- Links Biller `public.products` to Stockflow Planner `public.items`
-- (`finished` & `assembly` ladders) and enables Supabase Realtime CDC.
-- =============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stockflow_item_id UUID,
  ADD COLUMN IF NOT EXISTS stockflow_reserved_stock NUMERIC(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stockflow_synced_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_org_stockflow_item
  ON public.products (org_id, stockflow_item_id)
  WHERE stockflow_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_org_sku
  ON public.products (org_id, sku);

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
