import { useEffect } from "react";
import { useBrandingSettings, useThemeSettings } from "@/hooks/useStoreSettings";
import {
  BRAND_FONT_OPTIONS,
  COLOR_SCHEMES,
  createPlatformDefaultBrandingPreset,
  createStoreDefaultBrandingPreset,
  getBrandInitials,
  getContrastForegroundHsl,
  hexToHslTriplet,
  isHimgiriOrganization,
  normalizeHexColor,
  PLATFORM_METADATA,
  STORE_METADATA,
  type BrandingSettingsValue,
  type ThemeSettingsValue,
} from "@/config/brand";
import type { OrgData } from "@/hooks/useOrganization";
import { detectPortalHostMode } from "@/utils/storeBrandUrl";

function buildMonogramFaviconUri(initials: string, bgHex: string): string {
  const safeInitials = (initials || "B").replace(/[^a-zA-Z0-9]/g, "").slice(0, 2) || "B";
  const safeColor = normalizeHexColor(bgHex) || "#f97316";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${safeColor}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="28">${safeInitials}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

interface ThemeManagerProps {
  orgId?: string | null;
  org?: OrgData | null;
  pathname?: string;
  search?: string;
  brandingOverride?: BrandingSettingsValue | null;
  themeOverride?: ThemeSettingsValue | null;
}

export const ThemeManager = ({
  orgId,
  org,
  pathname,
  search,
  brandingOverride,
  themeOverride,
}: ThemeManagerProps) => {
  const portalMode = detectPortalHostMode({ pathname, search });
  const isPlatformConsoleRoute =
    portalMode.mode === "platform" &&
    Boolean(pathname?.startsWith("/store-owners") || pathname?.startsWith("/request-access"));
  const isUnresolvedStoreUrl = !orgId && !brandingOverride && portalMode.mode === "store";
  const defaultScheme = org && isHimgiriOrganization(org) ? "himgiri" : "cobalt";
  const fallbackForOrg = org
    ? createStoreDefaultBrandingPreset(org)
    : portalMode.mode === "platform"
      ? createPlatformDefaultBrandingPreset()
      : undefined;
  const { data: querySettings } = useThemeSettings(orgId, defaultScheme);
  const { data: queryBranding } = useBrandingSettings(orgId, fallbackForOrg);

  const settings: ThemeSettingsValue | undefined = isPlatformConsoleRoute
    ? { color_scheme: "cobalt", radius: 0.5, font_family: "inter" }
    : themeOverride ||
      (orgId
        ? querySettings
        : isUnresolvedStoreUrl
          ? { color_scheme: "cobalt", radius: 0.5, font_family: "inter" }
          : portalMode.mode === "platform"
            ? { color_scheme: "cobalt", radius: 0.5, font_family: "inter" }
            : querySettings);
  const branding: BrandingSettingsValue | undefined = isPlatformConsoleRoute
    ? createPlatformDefaultBrandingPreset()
    : brandingOverride ||
      (orgId
        ? queryBranding
        : portalMode.mode === "platform"
          ? createPlatformDefaultBrandingPreset()
          : undefined);

  useEffect(() => {
    const defaultScheme =
      org && isHimgiriOrganization(org) ? "himgiri" : "cobalt";
    const scheme = settings?.color_scheme || defaultScheme;
    const radius = settings?.radius ?? 0.5;
    const root = window.document.documentElement;

    root.classList.remove(...COLOR_SCHEMES.map((c) => `theme-${c.id}`), "theme-custom");
    root.classList.add(`theme-${scheme}`);
    root.style.setProperty("--radius", `${radius}rem`);

    const customHex = normalizeHexColor(settings?.custom_primary_hex);
    if (scheme === "custom" && customHex) {
      const hsl = hexToHslTriplet(customHex);
      if (hsl) {
        root.style.setProperty("--primary", hsl);
        root.style.setProperty("--ring", hsl);
        root.style.setProperty("--primary-foreground", getContrastForegroundHsl(customHex));
      }
    } else {
      root.style.removeProperty("--primary");
      root.style.removeProperty("--ring");
      root.style.removeProperty("--primary-foreground");
    }

    const fontPreset = BRAND_FONT_OPTIONS.find((f) => f.id === settings?.font_family);
    if (fontPreset && fontPreset.id !== "inter") {
      document.body.style.fontFamily = fontPreset.cssStack;
    } else {
      document.body.style.removeProperty("font-family");
    }

    const schemeHex =
      (scheme === "custom" && customHex) ||
      COLOR_SCHEMES.find((c) => c.id === scheme)?.hex ||
      PLATFORM_METADATA.accentHex;

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", schemeHex);
    }

    if (typeof document !== "undefined") {
      if (isPlatformConsoleRoute) {
        document.title = `${PLATFORM_METADATA.appName} — ${
          pathname?.startsWith("/store-owners") ? "Store Owners Admin" : "Store Access Request"
        }`;
      } else if (isUnresolvedStoreUrl) {
        document.title = portalMode.domain
          ? `${portalMode.domain} — Store Portal`
          : "Loading Store Portal...";
      } else if (branding?.document_title?.trim()) {
        document.title = branding.document_title.trim();
      } else if (branding?.store_name?.trim() && branding.store_name !== STORE_METADATA.appName) {
        document.title = `${branding.store_name.trim()} — Invoicing & Store Portal`;
      } else if (org && isHimgiriOrganization(org)) {
        document.title = `${STORE_METADATA.appName} — ${STORE_METADATA.name} GST Invoicing & B2B Network`;
      } else {
        document.title = `${PLATFORM_METADATA.appName} — ${PLATFORM_METADATA.tagline}`;
      }

      const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (iconLink) {
        const customIcon = isPlatformConsoleRoute
          ? ""
          : branding?.favicon_url?.trim() || branding?.logo_url?.trim();
        if (customIcon) {
          iconLink.href = customIcon;
        } else if (!isPlatformConsoleRoute && (branding?.use_monogram_when_no_logo || branding?.is_custom_scratch)) {
          iconLink.href = buildMonogramFaviconUri(
            branding.monogram || getBrandInitials(branding.store_name),
            schemeHex
          );
        } else if (!isPlatformConsoleRoute && org && isHimgiriOrganization(org)) {
          iconLink.href = "/favicon.svg";
        } else {
          iconLink.href = buildMonogramFaviconUri(PLATFORM_METADATA.monogram, schemeHex);
        }
      }
    }
  }, [settings, branding, org, isUnresolvedStoreUrl, isPlatformConsoleRoute, pathname, portalMode.domain]);

  return null;
};
