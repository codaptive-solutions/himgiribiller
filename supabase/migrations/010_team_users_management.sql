-- =============================================================================
-- HIMGIRI BILLER — 010 TEAM USERS MANAGEMENT, ORG PROFILE ACCESS & RPC HELPERS
-- Allows organization owners/admins to list, add, edit, and remove team users.
-- =============================================================================

-- 1. Allow org admins/managers of ANY organization to view profiles of their org members
DROP POLICY IF EXISTS "Org admins and managers view team profiles" ON public.profiles;
CREATE POLICY "Org admins and managers view team profiles"
ON public.profiles FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.user_id = profiles.user_id
      AND public.has_org_role(m.org_id, ARRAY['store_owner', 'admin', 'manager'])
  )
);

-- 2. Allow org owners/admins to insert or update profiles for users in their organization
DROP POLICY IF EXISTS "Org admins insert team profiles" ON public.profiles;
CREATE POLICY "Org admins insert team profiles"
ON public.profiles FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.user_id = profiles.user_id
      AND public.has_org_role(m.org_id, ARRAY['store_owner', 'admin'])
  )
);

DROP POLICY IF EXISTS "Org admins update team profiles" ON public.profiles;
CREATE POLICY "Org admins update team profiles"
ON public.profiles FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.organization_memberships m
    WHERE m.user_id = profiles.user_id
      AND public.has_org_role(m.org_id, ARRAY['store_owner', 'admin'])
  )
);

-- 3. Allow org owners/admins to remove non-self memberships in their organization
DROP POLICY IF EXISTS "Org admins delete memberships" ON public.organization_memberships;
CREATE POLICY "Org admins delete memberships"
ON public.organization_memberships FOR DELETE TO authenticated
USING (
  user_id <> auth.uid()
  AND public.has_org_role(org_id, ARRAY['store_owner', 'admin'])
);

-- 4. Security-definer RPC to list org team members with email and profile details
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
  IF auth.uid() IS NULL OR NOT public.has_org_role(p_org_id, ARRAY['store_owner', 'admin', 'manager']) THEN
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
