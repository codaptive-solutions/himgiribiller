-- =============================================================================
-- HIMGIRI BILLER — 009 ITEM KINDS (LADDERS, COMPONENTS, NON-LADDER, SERVICES)
-- & INVENTORY INWARD REQUESTS (PURCHASE INWARD QC + STOCKFLOW LEDGER SYNC)
-- =============================================================================

-- 1. Classify products cleanly across Finished Ladders, Components/Raw Materials,
-- General/Non-Ladder items, and Services
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS item_kind TEXT NOT NULL DEFAULT 'finished',
  ADD COLUMN IF NOT EXISTS track_in_stockflow BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_item_kind_check'
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_item_kind_check
      CHECK (item_kind IN ('finished', 'assembly', 'component', 'raw_material', 'general', 'service'));
  END IF;
END $$;

UPDATE public.products
SET track_in_stockflow = TRUE
WHERE stockflow_item_id IS NOT NULL
  AND track_in_stockflow = FALSE;

UPDATE public.products
SET item_kind = 'service'
WHERE lower(coalesce(category, '')) = 'services'
  AND item_kind = 'finished';

CREATE INDEX IF NOT EXISTS idx_products_org_kind
  ON public.products (org_id, item_kind);

-- 2. Inventory Inward Requests (Purchase Invoice QC & Non-Ladder / Component Inward)
CREATE TABLE IF NOT EXISTS public.inventory_inward_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  request_number TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual_inward' CHECK (
    source_type IN ('purchase_invoice', 'manual_inward', 'non_ladder_inward')
  ),
  destination TEXT NOT NULL DEFAULT 'biller_local' CHECK (
    destination IN ('biller_local', 'stockflow_warehouse')
  ),
  document_id UUID REFERENCES public.documents(id) ON DELETE SET NULL,
  document_number TEXT DEFAULT '',
  supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
  supplier_name TEXT DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'approved', 'partial', 'rejected')
  ),
  stockflow_synced BOOLEAN NOT NULL DEFAULT FALSE,
  stockflow_sync_error TEXT DEFAULT '',
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by_name TEXT DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, request_number)
);

CREATE INDEX IF NOT EXISTS idx_inward_requests_org_status
  ON public.inventory_inward_requests (org_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inward_requests_doc
  ON public.inventory_inward_requests (org_id, document_id)
  WHERE document_id IS NOT NULL;

ALTER TABLE public.inventory_inward_requests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'inventory_inward_requests'
      AND policyname = 'Members view org inward requests'
  ) THEN
    CREATE POLICY "Members view org inward requests"
    ON public.inventory_inward_requests FOR SELECT TO authenticated
    USING (public.is_org_member(org_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'inventory_inward_requests'
      AND policyname = 'Org staff manage inward requests'
  ) THEN
    CREATE POLICY "Org staff manage inward requests"
    ON public.inventory_inward_requests FOR ALL TO authenticated
    USING (public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager', 'accountant']))
    WITH CHECK (public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager', 'accountant']));
  END IF;
END $$;

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_inward_requests;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_inward_requests TO authenticated;
GRANT ALL PRIVILEGES ON public.inventory_inward_requests TO service_role;
