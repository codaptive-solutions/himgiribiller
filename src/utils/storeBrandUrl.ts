import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import {
  createStoreDefaultBrandingPreset,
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
    .trim();
  return cleaned;
}

export function isLocalOrDefaultHost(hostname?: string | null): boolean {
  const host = normalizeCustomDomain(hostname);
  if (!host) return true;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return false;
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

  if (hostname && !isLocalOrDefaultHost(hostname)) {
    return { domain: normalizeCustomDomain(hostname).replace(/^www\./, "") };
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
    color_scheme: "himgiri",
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

  const matched = localOrgs.find((o) => {
    if (target.orgId && o.id === target.orgId) return true;
    if (cleanSlug && slugifyBrandSlug(o.brand_slug) === cleanSlug) return true;
    if (cleanDomain && normalizeCustomDomain(o.custom_domain).replace(/^www\./, "") === cleanDomain) {
      return true;
    }
    return false;
  });

  if (!matched) return null;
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
      color_scheme: "himgiri",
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
