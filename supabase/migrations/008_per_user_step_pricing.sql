-- =============================================================================
-- HIMGIRI BILLER — 008 PER-USER STEP-RATE PRICING & MART PARTNER RATE SYNC
-- Mirrors Mart-main admin-assigned per-user `step_rate` into `customers`,
-- snapshots `customer_step_rate` on `mart_orders_mirror`, and records
-- `steps` + `step_rate` on `document_items` for historical GST accuracy.
-- =============================================================================

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS mart_user_id UUID,
  ADD COLUMN IF NOT EXISTS step_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS step_rate_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (step_rate_source IN ('manual', 'mart_sync')),
  ADD COLUMN IF NOT EXISTS step_rate_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS apply_volume_tier_discount BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_org_mart_user
  ON public.customers (org_id, mart_user_id)
  WHERE mart_user_id IS NOT NULL;

ALTER TABLE public.mart_orders_mirror
  ADD COLUMN IF NOT EXISTS customer_step_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.document_items
  ADD COLUMN IF NOT EXISTS steps INT,
  ADD COLUMN IF NOT EXISTS step_rate NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS pricing_mode TEXT NOT NULL DEFAULT 'manual'
    CHECK (pricing_mode IN ('manual', 'step_rate'));

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.customers;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
