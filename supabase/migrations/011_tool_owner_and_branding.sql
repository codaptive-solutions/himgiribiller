-- =============================================================================
-- HIMGIRI BILLER — 011 TOOL OWNER ROLE & GLOBAL STORE/BRANDING MANAGEMENT
-- Adds 'tool_owner' role to organization_memberships so platform Tool Owners
-- can create/manage stores, store owners, team members, and white-label branding.
-- =============================================================================

-- 1. Expand organization_memberships role CHECK constraint to allow 'tool_owner'
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.organization_memberships'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%store_owner%'
  LOOP
    EXECUTE format('ALTER TABLE public.organization_memberships DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.organization_memberships
  ADD CONSTRAINT organization_memberships_role_check
  CHECK (role IN ('tool_owner', 'store_owner', 'admin', 'manager', 'accountant', 'b2b_partner'));

-- 2. Security-definer helper: checks whether current user holds an active Tool Owner role
CREATE OR REPLACE FUNCTION public.is_tool_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND m.role = 'tool_owner'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_tool_owner() TO authenticated;

-- 3. Allow tool_owner to pass primary seller / org role checks across workspaces
CREATE OR REPLACE FUNCTION public.is_primary_seller_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_tool_owner()
  OR EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    JOIN public.organizations o ON o.id = m.org_id
    WHERE m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND o.is_primary_seller = TRUE
      AND m.role IN ('tool_owner', 'store_owner', 'admin', 'manager')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_tool_owner()
  OR EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.org_id = p_org_id
      AND m.user_id = auth.uid()
      AND m.is_active = TRUE
      AND m.role = ANY (p_roles)
  );
$$;

-- 4. Organizations policies: Tool Owner can view/update/create any organization
DROP POLICY IF EXISTS "Members view own organizations" ON public.organizations;
CREATE POLICY "Members view own organizations"
ON public.organizations FOR SELECT TO authenticated
USING (public.is_tool_owner() OR public.is_org_member(id) OR created_by = auth.uid());

DROP POLICY IF EXISTS "Owners and admins update organizations" ON public.organizations;
CREATE POLICY "Owners and admins update organizations"
ON public.organizations FOR UPDATE TO authenticated
USING (public.is_tool_owner() OR public.has_org_role(id, ARRAY['store_owner', 'admin']))
WITH CHECK (public.is_tool_owner() OR public.has_org_role(id, ARRAY['store_owner', 'admin']));

-- 5. Memberships policies: Tool Owner can view/insert/update/delete store_owners & team members
DROP POLICY IF EXISTS "Users view own memberships or org team" ON public.organization_memberships;
CREATE POLICY "Users view own memberships or org team"
ON public.organization_memberships FOR SELECT TO authenticated
USING (
  public.is_tool_owner()
  OR user_id = auth.uid()
  OR public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager'])
);

DROP POLICY IF EXISTS "Creator or org admin inserts memberships" ON public.organization_memberships;
CREATE POLICY "Creator or org admin inserts memberships"
ON public.organization_memberships FOR INSERT TO authenticated
WITH CHECK (
  public.is_tool_owner()
  OR (user_id = auth.uid() AND role <> 'tool_owner')
  OR (public.has_org_role(org_id, ARRAY['store_owner', 'admin']) AND role <> 'tool_owner')
);

DROP POLICY IF EXISTS "Org admins update memberships" ON public.organization_memberships;
CREATE POLICY "Org admins update memberships"
ON public.organization_memberships FOR UPDATE TO authenticated
USING (public.is_tool_owner() OR public.has_org_role(org_id, ARRAY['store_owner', 'admin']))
WITH CHECK (
  public.is_tool_owner()
  OR (public.has_org_role(org_id, ARRAY['store_owner', 'admin']) AND role <> 'tool_owner')
);

DROP POLICY IF EXISTS "Org admins delete memberships" ON public.organization_memberships;
CREATE POLICY "Org admins delete memberships"
ON public.organization_memberships FOR DELETE TO authenticated
USING (
  user_id <> auth.uid()
  AND (public.is_tool_owner() OR public.has_org_role(org_id, ARRAY['store_owner', 'admin']))
);

-- 6. Store Settings policies: Tool Owner can read & customize white-label branding across organizations
DROP POLICY IF EXISTS "Members read store settings" ON public.store_settings;
CREATE POLICY "Members read store settings"
ON public.store_settings FOR SELECT TO authenticated
USING (public.is_tool_owner() OR public.is_org_member(org_id));

DROP POLICY IF EXISTS "Managers write store settings" ON public.store_settings;
CREATE POLICY "Managers write store settings"
ON public.store_settings FOR ALL TO authenticated
USING (public.is_tool_owner() OR public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager']))
WITH CHECK (public.is_tool_owner() OR public.has_org_role(org_id, ARRAY['store_owner', 'admin', 'manager']));

-- 7. Update get_org_team_members RPC to recognize tool_owner
CREATE OR REPLACE FUNCTION public.get_org_team_members(p_org_id UUID)
RETURNS TABLE (
  membership_id UUID,
  user_id UUID,
  org_id UUID,
  role TEXT,
  is_active BOOLEAN,
  created_at TIMESTAMPTZ,
  full_name TEXT,
  email TEXT,
  phone TEXT,
  approval_status TEXT,
  last_sign_in_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_tool_owner()
    OR public.has_org_role(p_org_id, ARRAY['tool_owner', 'store_owner', 'admin', 'manager'])
  ) THEN
    RAISE EXCEPTION 'Forbidden: insufficient permissions to list organization users';
  END IF;

  RETURN QUERY
  SELECT
    m.id AS membership_id,
    m.user_id,
    m.org_id,
    m.role,
    m.is_active,
    m.created_at,
    COALESCE(
      NULLIF(BTRIM(p.full_name), ''),
      NULLIF(BTRIM(u.raw_user_meta_data ->> 'full_name'), ''),
      SPLIT_PART(COALESCE(p.email, u.email, ''), '@', 1)
    ) AS full_name,
    COALESCE(NULLIF(BTRIM(p.email), ''), u.email, '') AS email,
    COALESCE(NULLIF(BTRIM(p.phone), ''), NULLIF(BTRIM(u.raw_user_meta_data ->> 'phone'), ''), u.phone, '') AS phone,
    COALESCE(p.approval_status, 'approved') AS approval_status,
    u.last_sign_in_at
  FROM public.organization_memberships m
  LEFT JOIN public.profiles p ON p.user_id = m.user_id
  LEFT JOIN auth.users u ON u.id = m.user_id
  WHERE m.org_id = p_org_id
  ORDER BY m.created_at ASC;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_org_team_members(UUID) TO authenticated;
