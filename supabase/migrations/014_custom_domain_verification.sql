-- =============================================================================
-- HIMGIRI BILLER — 014 CUSTOM DOMAIN VERIFICATION & DNS RECORD METADATA
-- Tracks per-store domain verification tokens, DNS verification status,
-- custom routing target, timestamps, and verification diagnostics.
-- =============================================================================

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS custom_domain_status TEXT NOT NULL DEFAULT 'unconfigured',
  ADD COLUMN IF NOT EXISTS custom_domain_verification_token TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_domain_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS custom_domain_dns_target TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_domain_last_error TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_domain_last_checked_at TIMESTAMPTZ;

DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.organizations'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%custom_domain_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.organizations DROP CONSTRAINT %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_custom_domain_status_check
  CHECK (custom_domain_status IN ('unconfigured', 'pending_verification', 'verified', 'failed'));

-- Refresh get_public_store_branding RPC to expose non-sensitive domain verification status
CREATE OR REPLACE FUNCTION public.get_public_store_branding(
  p_slug TEXT DEFAULT NULL,
  p_domain TEXT DEFAULT NULL,
  p_org_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_branding JSONB := '{}'::jsonb;
  v_theme JSONB := '{}'::jsonb;
  v_slug TEXT := lower(NULLIF(btrim(COALESCE(p_slug, '')), ''));
  v_domain TEXT := lower(regexp_replace(NULLIF(btrim(COALESCE(p_domain, '')), ''), '^www\.', ''));
BEGIN
  IF p_org_id IS NOT NULL THEN
    SELECT * INTO v_org FROM public.organizations WHERE id = p_org_id LIMIT 1;
  ELSIF v_domain IS NOT NULL THEN
    SELECT * INTO v_org
    FROM public.organizations
    WHERE regexp_replace(lower(btrim(COALESCE(custom_domain, ''))), '^www\.', '') = v_domain
    LIMIT 1;
  ELSIF v_slug IS NOT NULL THEN
    SELECT * INTO v_org
    FROM public.organizations
    WHERE lower(btrim(COALESCE(brand_slug, ''))) = v_slug
    LIMIT 1;
  END IF;

  IF v_org.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT setting_value INTO v_branding
  FROM public.store_settings
  WHERE org_id = v_org.id AND setting_key = 'branding'
  LIMIT 1;

  SELECT setting_value INTO v_theme
  FROM public.store_settings
  WHERE org_id = v_org.id AND setting_key = 'theme'
  LIMIT 1;

  RETURN jsonb_build_object(
    'org_id', v_org.id,
    'name', v_org.name,
    'legal_name', v_org.legal_name,
    'brand_slug', v_org.brand_slug,
    'custom_domain', v_org.custom_domain,
    'custom_domain_status', v_org.custom_domain_status,
    'custom_domain_verified_at', v_org.custom_domain_verified_at,
    'logo_url', v_org.logo_url,
    'gstin', v_org.gstin,
    'phone', v_org.phone,
    'email', v_org.email,
    'branding', COALESCE(v_branding, '{}'::jsonb),
    'theme', COALESCE(v_theme, '{}'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_store_branding(TEXT, TEXT, UUID) TO anon, authenticated;
