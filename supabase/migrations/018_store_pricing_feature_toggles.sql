-- Migration 018: Tool Admin Toggles for Per-Store Step Rate & Litre Rate Pricing
-- Allows Tool Owners (`tool_owner`) to enable or disable Per-Step Rate (Ladders ₹/step)
-- and Per-Litre Rate (Water Tanks ₹/litre) independently for any store organization.

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS enable_step_rate BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS enable_litre_rate BOOLEAN NOT NULL DEFAULT FALSE;

-- Enable both Step Rate and Litre Rate for primary seller Himgiri organizations
UPDATE public.organizations o
SET
  enable_step_rate = TRUE,
  enable_litre_rate = TRUE
WHERE o.is_primary_seller = TRUE
   OR UPPER(COALESCE(o.gstin, '')) = '09HFHPB4839F1ZB'
   OR LOWER(COALESCE(o.name, '')) LIKE '%himgiri%'
   OR LOWER(COALESCE(o.legal_name, '')) LIKE '%kieshna%'
   OR LOWER(COALESCE(o.legal_name, '')) LIKE '%himgiri%'
   OR LOWER(COALESCE(o.brand_slug, '')) IN ('himgiri', 'himgiri-ladders');

-- Preserve existing pricing features for any store that already has non-zero customer rates
UPDATE public.organizations o
SET enable_step_rate = TRUE
WHERE EXISTS (
  SELECT 1
  FROM public.customers c
  WHERE c.org_id = o.id
    AND COALESCE(c.step_rate, 0) > 0
);

UPDATE public.organizations o
SET enable_litre_rate = TRUE
WHERE EXISTS (
  SELECT 1
  FROM public.customers c
  WHERE c.org_id = o.id
    AND COALESCE(c.litre_rate, 0) > 0
);

-- Update customer rate enforcement trigger so non-zero litre_rate is permitted when
-- either the org is the primary Himgiri seller OR the Tool Admin enabled `enable_litre_rate`.
CREATE OR REPLACE FUNCTION public.enforce_himgiri_only_litre_rate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed BOOLEAN := FALSE;
BEGIN
  IF COALESCE(NEW.litre_rate, 0) > 0 THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.organizations o
      WHERE o.id = NEW.org_id
        AND (
          o.enable_litre_rate = TRUE
          OR (
            o.is_primary_seller = TRUE
            AND (
              UPPER(COALESCE(o.gstin, '')) = '09HFHPB4839F1ZB'
              OR LOWER(COALESCE(o.name, '')) LIKE '%himgiri%'
              OR LOWER(COALESCE(o.legal_name, '')) LIKE '%kieshna%'
              OR LOWER(COALESCE(o.legal_name, '')) LIKE '%himgiri%'
              OR LOWER(COALESCE(o.brand_slug, '')) IN ('himgiri', 'himgiri-ladders')
            )
          )
        )
    ) INTO v_allowed;

    IF NOT v_allowed THEN
      NEW.litre_rate := 0;
      NEW.litre_rate_source := 'manual';
    END IF;
  END IF;

  IF COALESCE(NEW.step_rate, 0) > 0 THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.organizations o
      WHERE o.id = NEW.org_id
        AND (
          o.enable_step_rate = TRUE
          OR (
            o.is_primary_seller = TRUE
            AND (
              UPPER(COALESCE(o.gstin, '')) = '09HFHPB4839F1ZB'
              OR LOWER(COALESCE(o.name, '')) LIKE '%himgiri%'
              OR LOWER(COALESCE(o.legal_name, '')) LIKE '%kieshna%'
              OR LOWER(COALESCE(o.legal_name, '')) LIKE '%himgiri%'
              OR LOWER(COALESCE(o.brand_slug, '')) IN ('himgiri', 'himgiri-ladders')
            )
          )
        )
    ) INTO v_allowed;

    IF NOT v_allowed THEN
      NEW.step_rate := 0;
      NEW.step_rate_source := 'manual';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Protect organizations pricing feature toggles so only Tool Admin (or service role) can modify them
CREATE OR REPLACE FUNCTION public.guard_org_pricing_feature_toggles()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_tool_owner() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.enable_step_rate := FALSE;
      NEW.enable_litre_rate := FALSE;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.enable_step_rate IS DISTINCT FROM OLD.enable_step_rate
         OR NEW.enable_litre_rate IS DISTINCT FROM OLD.enable_litre_rate THEN
        RAISE EXCEPTION 'Only the Tool Admin can change store Per-Step Rate or Per-Litre Rate settings.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_organizations_guard_pricing_toggles ON public.organizations;
CREATE TRIGGER trg_organizations_guard_pricing_toggles
  BEFORE INSERT OR UPDATE ON public.organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_org_pricing_feature_toggles();
