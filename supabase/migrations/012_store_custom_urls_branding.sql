-- =============================================================================
-- HIMGIRI BILLER — 012 PER-STORE CUSTOM BRANDING URLS & DOMAINS
-- Adds unique brand_slug and custom_domain columns on organizations plus an
-- anon-safe SECURITY DEFINER RPC so branded URLs (/s/:slug or custom domains)
-- render each Store Owner's custom logo, theme, and title before login.
-- =============================================================================

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS brand_slug TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS custom_domain TEXT DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_brand_slug_unique
  ON public.organizations (lower(btrim(brand_slug)))
  WHERE NULLIF(btrim(brand_slug), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_custom_domain_unique
  ON public.organizations (lower(btrim(custom_domain)))
  WHERE NULLIF(btrim(custom_domain), '') IS NOT NULL;

-- Safe public portal branding lookup for /s/:slug and custom domains (anon + authenticated)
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
