import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import {
  createStoreDefaultBrandingPreset,
  HIMGIRI_VERCEL_HOST,
  isHimgiriOrganization,
  PLATFORM_HOSTS,
  type BrandingSettingsValue,
  type ThemeSettingsValue,
} from "@/config/brand";
import { getLocalOrgRegistry, type OrgData } from "@/hooks/useOrganization";

export const PORTAL_PREFERRED_ORG_KEY = "himgiri_biller_portal_org_id";
export const PORTAL_PREFERRED_SLUG_KEY = "himgiri_biller_portal_slug";
const LOCAL_SETTINGS_PREFIX = "himgiri_biller_setting_";

export interface PublicStoreBrandingPayload {
  org_id: string;
  name: string;
  legal_name?: string;
  brand_slug?: string;
  custom_domain?: string;
  custom_domain_status?: "unconfigured" | "pending_verification" | "verified" | "failed";
  custom_domain_verified_at?: string | null;
  logo_url?: string;
  gstin?: string;
  phone?: string;
  email?: string;
  branding: BrandingSettingsValue;
  theme: ThemeSettingsValue;
}

export function slugifyBrandSlug(raw?: string | null): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeCustomDomain(raw?: string | null): string {
  const cleaned = (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split(":")[0]
    .replace(/\.$/, "")
    .trim();
  return cleaned;
}

export function isPlatformHost(hostname?: string | null): boolean {
  const host = normalizeCustomDomain(hostname);
  if (!host) return true;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return (PLATFORM_HOSTS as readonly string[]).includes(host);
}

export function isLocalOrDefaultHost(hostname?: string | null): boolean {
  return isPlatformHost(hostname);
}

export interface PortalHostMode {
  mode: "platform" | "store";
  slug?: string;
  domain?: string;
  isCustomDomainHost: boolean;
  isHimgiriVercelHost: boolean;
  hostname: string;
}

export function detectPortalHostMode(loc?: {
  pathname?: string;
  search?: string;
  hostname?: string;
}): PortalHostMode {
  const rawHost =
    loc?.hostname ??
    (typeof window !== "undefined" ? window.location.hostname : "");
  const cleanHost = normalizeCustomDomain(rawHost).replace(/^www\./, "");
  const target = extractStoreTargetFromLocation(loc);
  const platformHost = isPlatformHost(rawHost);

  if (target.slug || target.domain) {
    return {
      mode: "store",
      slug: target.slug,
      domain: target.domain,
      isCustomDomainHost: Boolean(target.domain && !platformHost),
      isHimgiriVercelHost: cleanHost === HIMGIRI_VERCEL_HOST,
      hostname: cleanHost,
    };
  }

  return {
    mode: "platform",
    isCustomDomainHost: false,
    isHimgiriVercelHost: false,
    hostname: cleanHost,
  };
}

export function buildStorePortalPath(slug?: string | null): string {
  const clean = slugifyBrandSlug(slug);
  return clean ? `/s/${clean}` : "";
}

export function buildStorePortalUrl(opts: {
  brandSlug?: string | null;
  customDomain?: string | null;
  origin?: string;
  withAuthPath?: boolean;
}): string {
  const domain = normalizeCustomDomain(opts.customDomain);
  if (domain) {
    return `https://${domain}${opts.withAuthPath ? "/auth" : ""}`;
  }
  const slug = slugifyBrandSlug(opts.brandSlug);
  if (!slug) return "";
  const origin =
    opts.origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  return `${origin}/s/${slug}${opts.withAuthPath ? "/auth" : ""}`;
}

export function extractStoreTargetFromLocation(loc?: {
  pathname?: string;
  search?: string;
  hostname?: string;
}): { slug?: string; domain?: string } {
  const pathname = loc?.pathname ?? (typeof window !== "undefined" ? window.location.pathname : "");
  const search = loc?.search ?? (typeof window !== "undefined" ? window.location.search : "");
  const hostname = loc?.hostname ?? (typeof window !== "undefined" ? window.location.hostname : "");

  // Custom store domains are strictly pinned to their own store; ignore /s/ or ?store= overrides on them
  if (hostname && !isPlatformHost(hostname)) {
    return { domain: normalizeCustomDomain(hostname).replace(/^www\./, "") };
  }

  const pathMatch = pathname.match(/^\/(?:s|store)\/([^/]+)(?:\/|$)/i);
  if (pathMatch?.[1]) {
    const clean = slugifyBrandSlug(decodeURIComponent(pathMatch[1]));
    if (clean) return { slug: clean };
  }

  if (search) {
    try {
      const params = new URLSearchParams(search);
      const q = slugifyBrandSlug(params.get("store") || params.get("brand"));
      if (q) return { slug: q };
    } catch {
      // ignore invalid query strings
    }
  }

  return {};
}

export function setPortalStorePreference(orgId?: string | null, slug?: string | null) {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (orgId) sessionStorage.setItem(PORTAL_PREFERRED_ORG_KEY, orgId);
    if (slug) sessionStorage.setItem(PORTAL_PREFERRED_SLUG_KEY, slug);
  } catch {
    // ignore storage errors
  }
}

export function readPortalStorePreference(): { orgId?: string; slug?: string } {
  try {
    if (typeof sessionStorage === "undefined") return {};
    return {
      orgId: sessionStorage.getItem(PORTAL_PREFERRED_ORG_KEY) || undefined,
      slug: sessionStorage.getItem(PORTAL_PREFERRED_SLUG_KEY) || undefined,
    };
  } catch {
    return {};
  }
}

export function clearPortalStorePreference() {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(PORTAL_PREFERRED_ORG_KEY);
    sessionStorage.removeItem(PORTAL_PREFERRED_SLUG_KEY);
  } catch {
    // ignore
  }
}

function readLocalStoreSettingsForOrg(org: OrgData): PublicStoreBrandingPayload {
  let branding: BrandingSettingsValue = createStoreDefaultBrandingPreset(org);
  let theme: ThemeSettingsValue = {
    color_scheme: isHimgiriOrganization(org) ? "himgiri" : "cobalt",
    radius: 0.5,
    font_family: "inter",
  };
  try {
    const rawBranding = localStorage.getItem(`${LOCAL_SETTINGS_PREFIX}${org.id}_branding`);
    if (rawBranding) {
      branding = { ...branding, ...JSON.parse(rawBranding) };
    }
    const rawTheme = localStorage.getItem(`${LOCAL_SETTINGS_PREFIX}${org.id}_theme`);
    if (rawTheme) {
      theme = { ...theme, ...JSON.parse(rawTheme) };
    }
  } catch {
    // ignore parse errors
  }

  return {
    org_id: org.id,
    name: org.name,
    legal_name: org.legal_name,
    brand_slug: org.brand_slug,
    custom_domain: org.custom_domain,
    custom_domain_status: org.custom_domain_status,
    custom_domain_verified_at: org.custom_domain_verified_at,
    logo_url: branding.logo_url || org.logo_url,
    gstin: org.gstin,
    phone: org.phone,
    email: org.email,
    branding,
    theme,
  };
}

export function resolveLocalStoreBranding(target: {
  slug?: string;
  domain?: string;
  orgId?: string;
}): PublicStoreBrandingPayload | null {
  const localOrgs = getLocalOrgRegistry();
  const cleanSlug = slugifyBrandSlug(target.slug);
  const cleanDomain = normalizeCustomDomain(target.domain).replace(/^www\./, "");

  const matched =
    localOrgs.find((o) => {
      if (target.orgId && o.id === target.orgId) return true;
      if (cleanSlug && slugifyBrandSlug(o.brand_slug) === cleanSlug) return true;
      if (cleanDomain && normalizeCustomDomain(o.custom_domain).replace(/^www\./, "") === cleanDomain) {
        return true;
      }
      return false;
    }) ||
    (cleanDomain === HIMGIRI_VERCEL_HOST
      ? localOrgs.find((o) => isHimgiriOrganization(o))
      : undefined);

  if (!matched) {
    if (cleanDomain === HIMGIRI_VERCEL_HOST) {
      const fallbackHimgiri: OrgData = {
        id: "himgiri-store-default",
        name: "Himgiri Ladders",
        legal_name: "Kieshna Enterprise",
        address: "",
        phone: "",
        email: "",
        gstin: "09HFHPB4839F1ZB",
        pan: "HFHPB4839F",
        state: "Uttar Pradesh",
        state_code: "09",
        invoice_prefix: "INV",
        logo_url: "",
        tax_rate: 18,
        business_type: "Hardware",
        brand_slug: "himgiri-ladders",
        custom_domain: HIMGIRI_VERCEL_HOST,
        custom_domain_status: "verified",
        is_primary_seller: true,
      };
      return readLocalStoreSettingsForOrg(fallbackHimgiri);
    }
    return null;
  }
  return readLocalStoreSettingsForOrg(matched);
}

export async function resolvePublicStoreBranding(target: {
  slug?: string;
  domain?: string;
  orgId?: string;
}): Promise<PublicStoreBrandingPayload | null> {
  if (!target.slug && !target.domain && !target.orgId) return null;

  const localMatch = resolveLocalStoreBranding(target);
  if (!isSupabaseConfigured) {
    return localMatch;
  }

  try {
    const { data, error } = await supabase.rpc("get_public_store_branding", {
      p_slug: target.slug || null,
      p_domain: target.domain || null,
      p_org_id: target.orgId || null,
    });

    if (error || !data) {
      if (!localMatch && normalizeCustomDomain(target.domain).replace(/^www\./, "") === HIMGIRI_VERCEL_HOST) {
        // Fallback when migration 015 hasn't bound the Vercel host in DB yet
        const { data: slugData } = await supabase.rpc("get_public_store_branding", {
          p_slug: "himgiri-ladders",
          p_domain: null,
          p_org_id: null,
        });
        if (slugData) {
          const slugRow = slugData as Record<string, any>;
          return {
            org_id: String(slugRow.org_id),
            name: String(slugRow.name || "Himgiri Ladders"),
            legal_name: slugRow.legal_name || undefined,
            brand_slug: slugRow.brand_slug || "himgiri-ladders",
            custom_domain: HIMGIRI_VERCEL_HOST,
            custom_domain_status: "verified",
            custom_domain_verified_at: slugRow.custom_domain_verified_at || null,
            logo_url: slugRow.logo_url || undefined,
            gstin: slugRow.gstin || undefined,
            phone: slugRow.phone || undefined,
            email: slugRow.email || undefined,
            branding: {
              ...createStoreDefaultBrandingPreset({
                name: slugRow.name || "Himgiri Ladders",
                legal_name: slugRow.legal_name,
                logo_url: slugRow.logo_url,
                phone: slugRow.phone,
                email: slugRow.email,
                is_primary_seller: true,
              }),
              ...(slugRow.branding && typeof slugRow.branding === "object" ? slugRow.branding : {}),
            },
            theme: {
              color_scheme: "himgiri",
              radius: 0.5,
              font_family: "inter",
              ...(slugRow.theme && typeof slugRow.theme === "object" ? slugRow.theme : {}),
            },
          };
        }
      }
      return localMatch;
    }

    const row = data as Record<string, any>;
    const defaultBrand = createStoreDefaultBrandingPreset({
      name: row.name,
      legal_name: row.legal_name,
      logo_url: row.logo_url,
      phone: row.phone,
      email: row.email,
    });
    const resolvedBranding: BrandingSettingsValue = {
      ...defaultBrand,
      ...(row.branding && typeof row.branding === "object" ? row.branding : {}),
    };
    const resolvedTheme: ThemeSettingsValue = {
      color_scheme: isHimgiriOrganization({ name: row.name, gstin: row.gstin }) ? "himgiri" : "cobalt",
      radius: 0.5,
      font_family: "inter",
      ...(row.theme && typeof row.theme === "object" ? row.theme : {}),
    };

    try {
      if (row.org_id) {
        localStorage.setItem(
          `${LOCAL_SETTINGS_PREFIX}${row.org_id}_branding`,
          JSON.stringify(resolvedBranding)
        );
        localStorage.setItem(
          `${LOCAL_SETTINGS_PREFIX}${row.org_id}_theme`,
          JSON.stringify(resolvedTheme)
        );
      }
    } catch {
      // ignore storage errors
    }

    return {
      org_id: String(row.org_id),
      name: String(row.name || ""),
      legal_name: row.legal_name || undefined,
      brand_slug: row.brand_slug || undefined,
      custom_domain: row.custom_domain || undefined,
      custom_domain_status: row.custom_domain_status || undefined,
      custom_domain_verified_at: row.custom_domain_verified_at || null,
      logo_url: resolvedBranding.logo_url || row.logo_url || undefined,
      gstin: row.gstin || undefined,
      phone: row.phone || undefined,
      email: row.email || undefined,
      branding: resolvedBranding,
      theme: resolvedTheme,
    };
  } catch {
    return localMatch;
  }
}
