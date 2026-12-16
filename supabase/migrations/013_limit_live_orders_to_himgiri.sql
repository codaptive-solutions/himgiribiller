-- =============================================================================
-- HIMGIRI BILLER — 013 LIMIT LIVE STORE ORDERS STRICTLY TO HIMGIRI ONLY
-- Ensures Live Store Orders (mart_orders_mirror & mart_order_invoice_links) and
-- primary seller status are restricted exclusively to the Himgiri organization.
-- =============================================================================

-- 1. Security-definer helper: checks active membership specifically in Himgiri primary seller org
CREATE OR REPLACE FUNCTION public.is_himgiri_primary_seller_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND o.is_primary_seller = TRUE
      AND m.role IN ('tool_owner', 'store_owner', 'admin', 'manager', 'accountant')
      AND (
        upper(btrim(COALESCE(o.gstin, ''))) = '09HFHPB4839F1ZB'
        OR COALESCE(o.name, '') ILIKE '%himgiri%'
        OR COALESCE(o.legal_name, '') ILIKE '%kieshna%'
        OR COALESCE(o.legal_name, '') ILIKE '%himgiri%'
        OR lower(btrim(COALESCE(o.brand_slug, ''))) IN ('himgiri', 'himgiri-ladders')
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_himgiri_primary_seller_admin() TO authenticated;

-- 2. Reset is_primary_seller = FALSE on any non-Himgiri organizations
UPDATE public.organizations
SET is_primary_seller = FALSE,
    updated_at = NOW()
WHERE is_primary_seller = TRUE
  AND NOT (
    upper(btrim(COALESCE(gstin, ''))) = '09HFHPB4839F1ZB'
    OR COALESCE(name, '') ILIKE '%himgiri%'
    OR COALESCE(legal_name, '') ILIKE '%kieshna%'
    OR COALESCE(legal_name, '') ILIKE '%himgiri%'
    OR lower(btrim(COALESCE(brand_slug, ''))) IN ('himgiri', 'himgiri-ladders')
  );

-- 3. Restrict mart_orders_mirror & mart_order_invoice_links policies strictly to Himgiri
DROP POLICY IF EXISTS "Primary seller admins view live mart orders" ON public.mart_orders_mirror;
CREATE POLICY "Primary seller admins view live mart orders"
ON public.mart_orders_mirror FOR SELECT TO authenticated
USING (public.is_himgiri_primary_seller_admin());

DROP POLICY IF EXISTS "Primary seller admins manage mart order invoice links" ON public.mart_order_invoice_links;
CREATE POLICY "Primary seller admins manage mart order invoice links"
ON public.mart_order_invoice_links FOR ALL TO authenticated
USING (
  public.is_himgiri_primary_seller_admin()
  AND public.has_org_role(org_id, ARRAY['tool_owner', 'store_owner', 'admin', 'manager', 'accountant'])
)
WITH CHECK (
  public.is_himgiri_primary_seller_admin()
  AND public.has_org_role(org_id, ARRAY['tool_owner', 'store_owner', 'admin', 'manager', 'accountant'])
);
