-- =============================================================================
-- HIMGIRI BILLER -> CREDSMART PLATFORM MIGRATION 015
-- 1) Reserves billing.credsmart.online (and CredSmart / Codaptive platform hosts)
--    for the CredSmart Platform Admin Portal and binds himgiribiller-ochre.vercel.app
--    exclusively to the Himgiri Store.
-- 2) Adds public.store_access_requests + submit_store_access_request RPC
--    with Tool Owner approval workflow & RLS isolation.
-- =============================================================================

-- Clear platform hosts if accidentally stored as a custom store domain
UPDATE public.organizations
SET
  custom_domain = '',
  custom_domain_status = 'unconfigured',
  updated_at = now()
WHERE lower(btrim(COALESCE(custom_domain, ''))) IN (
  'billing.credsmart.online',
  'credsmart.online',
  'www.credsmart.online',
  'codaptive.online',
  'www.codaptive.online',
  'admin.codaptive.online',
  'app.codaptive.online',
  'localhost',
  '127.0.0.1'
);

-- Bind himgiribiller-ochre.vercel.app exclusively to the primary Himgiri Store
DO $$
DECLARE
  v_himgiri_id UUID;
BEGIN
  SELECT id
  INTO v_himgiri_id
  FROM public.organizations
  WHERE is_primary_seller = true
     OR upper(btrim(COALESCE(gstin, ''))) = '09HFHPB4839F1ZB'
     OR lower(btrim(COALESCE(name, ''))) LIKE '%himgiri%'
  ORDER BY is_primary_seller DESC, created_at ASC
  LIMIT 1;

  IF v_himgiri_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.organizations
    WHERE id <> v_himgiri_id
      AND lower(btrim(COALESCE(custom_domain, ''))) = 'himgiribiller-ochre.vercel.app'
  ) THEN
    UPDATE public.organizations
    SET
      brand_slug = COALESCE(NULLIF(btrim(brand_slug), ''), 'himgiri-ladders'),
      custom_domain = 'himgiribiller-ochre.vercel.app',
      custom_domain_status = 'verified',
      custom_domain_dns_target = 'himgiribiller-ochre.vercel.app',
      custom_domain_verified_at = COALESCE(custom_domain_verified_at, now()),
      custom_domain_last_error = '',
      is_primary_seller = true,
      updated_at = now()
    WHERE id = v_himgiri_id;
  END IF;
END $$;

-- Store / Shop / Business Access Request queue (reviewed & approved by Tool Owner)
CREATE TABLE IF NOT EXISTS public.store_access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_name TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  owner_phone TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL,
  business_type TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  state_code TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  desired_slug TEXT NOT NULL DEFAULT '',
  desired_domain TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT NOT NULL DEFAULT '',
  reviewed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_org_id UUID NULL REFERENCES public.organizations(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_access_requests_status_created
  ON public.store_access_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_access_requests_email
  ON public.store_access_requests (lower(owner_email));

ALTER TABLE public.store_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_access_requests_public_insert" ON public.store_access_requests;
CREATE POLICY "store_access_requests_public_insert"
  ON public.store_access_requests
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    status = 'pending'
    AND reviewed_by IS NULL
    AND created_org_id IS NULL
  );

DROP POLICY IF EXISTS "store_access_requests_tool_owner_all" ON public.store_access_requests;
CREATE POLICY "store_access_requests_tool_owner_all"
  ON public.store_access_requests
  FOR ALL
  TO authenticated
  USING (public.is_tool_owner())
  WITH CHECK (public.is_tool_owner());

-- Public submission RPC (sanitizes values, blocks reserved domains, avoids open table reads by anon)
CREATE OR REPLACE FUNCTION public.submit_store_access_request(
  p_owner_name TEXT,
  p_owner_email TEXT,
  p_owner_phone TEXT DEFAULT '',
  p_business_name TEXT DEFAULT '',
  p_business_type TEXT DEFAULT '',
  p_gstin TEXT DEFAULT '',
  p_city TEXT DEFAULT '',
  p_state TEXT DEFAULT '',
  p_state_code TEXT DEFAULT '',
  p_address TEXT DEFAULT '',
  p_desired_slug TEXT DEFAULT '',
  p_desired_domain TEXT DEFAULT '',
  p_notes TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_name TEXT := btrim(COALESCE(p_owner_name, ''));
  v_owner_email TEXT := lower(btrim(COALESCE(p_owner_email, '')));
  v_owner_phone TEXT := btrim(COALESCE(p_owner_phone, ''));
  v_business_name TEXT := btrim(COALESCE(p_business_name, ''));
  v_business_type TEXT := btrim(COALESCE(p_business_type, ''));
  v_gstin TEXT := upper(btrim(COALESCE(p_gstin, '')));
  v_city TEXT := btrim(COALESCE(p_city, ''));
  v_state TEXT := btrim(COALESCE(p_state, ''));
  v_state_code TEXT := btrim(COALESCE(p_state_code, ''));
  v_address TEXT := btrim(COALESCE(p_address, ''));
  v_slug TEXT := lower(regexp_replace(regexp_replace(btrim(COALESCE(p_desired_slug, '')), '[^a-zA-Z0-9]+', '-', 'g'), '^-+|-+$', '', 'g'));
  v_domain TEXT := lower(regexp_replace(split_part(split_part(regexp_replace(btrim(COALESCE(p_desired_domain, '')), '^https?://', '', 'i'), '/', 1), ':', 1), '^www\.', '', 'i'));
  v_notes TEXT := btrim(COALESCE(p_notes, ''));
  v_row public.store_access_requests%ROWTYPE;
BEGIN
  IF v_owner_name = '' THEN
    RAISE EXCEPTION 'Owner full name is required.';
  END IF;
  IF v_owner_email = '' OR position('@' IN v_owner_email) = 0 THEN
    RAISE EXCEPTION 'A valid owner email address is required.';
  END IF;
  IF v_business_name = '' THEN
    RAISE EXCEPTION 'Shop / Store / Business name is required.';
  END IF;

  IF v_slug = '' THEN
    v_slug := lower(regexp_replace(regexp_replace(v_business_name, '[^a-zA-Z0-9]+', '-', 'g'), '^-+|-+$', '', 'g'));
  END IF;

  IF v_domain <> '' THEN
    IF v_domain IN (
      'billing.credsmart.online',
      'credsmart.online',
      'www.credsmart.online',
      'codaptive.online',
      'admin.codaptive.online',
      'app.codaptive.online',
      'himgiribiller-ochre.vercel.app',
      'localhost',
      '127.0.0.1'
    ) THEN
      RAISE EXCEPTION 'Domain "%" is reserved by the CredSmart platform.', v_domain;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.organizations
      WHERE regexp_replace(lower(btrim(COALESCE(custom_domain, ''))), '^www\.', '', 'i') = v_domain
    ) THEN
      RAISE EXCEPTION 'Custom domain "%" is already assigned to another store.', v_domain;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.store_access_requests
    WHERE lower(owner_email) = v_owner_email
      AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'An access request for "%" is already pending Tool Owner approval.', v_owner_email;
  END IF;

  INSERT INTO public.store_access_requests (
    owner_name,
    owner_email,
    owner_phone,
    business_name,
    business_type,
    gstin,
    city,
    state,
    state_code,
    address,
    desired_slug,
    desired_domain,
    notes,
    status
  )
  VALUES (
    v_owner_name,
    v_owner_email,
    v_owner_phone,
    v_business_name,
    v_business_type,
    v_gstin,
    v_city,
    v_state,
    v_state_code,
    v_address,
    v_slug,
    v_domain,
    v_notes,
    'pending'
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'owner_name', v_row.owner_name,
    'owner_email', v_row.owner_email,
    'business_name', v_row.business_name,
    'desired_slug', v_row.desired_slug,
    'desired_domain', v_row.desired_domain,
    'status', v_row.status,
    'created_at', v_row.created_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_store_access_request(
  TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) TO anon, authenticated;
