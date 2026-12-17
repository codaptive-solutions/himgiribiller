export const HIMGIRI_VERCEL_HOST = "himgiribiller-ochre.vercel.app";

export const PLATFORM_HOSTS = [
  "billing.credsmart.online",
  "credsmart.online",
  "www.credsmart.online",
  "codaptive.online",
  "www.codaptive.online",
  "admin.codaptive.online",
  "app.codaptive.online",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
] as const;

export const PLATFORM_METADATA = {
  domain: "billing.credsmart.online",
  name: "CredSmart",
  appName: "CredSmart Billing",
  legalName: "CredSmart by CredAlert",
  tagline: "POS & Invoicing Billbook by CredAlert",
  shortName: "CredSmart",
  monogram: "CS",
  accentHex: "#1d4ed8",
  secondaryHex: "#f97316",
  supportEmail: "support@credsmart.online",
  websiteUrl: "https://credsmart.online",
  portalUrl: "https://billing.credsmart.online",
} as const;

export const STORE_METADATA = {
  name: "Himgiri Ladders",
  appName: "Himgiri Biller",
  legalName: "Kieshna Enterprise",
  tagline: "Your Own Hardware Store. Unbeatable Price. Get It Delivered at Doorsteps.",
  motto: "STRONGER • SAFER • HIGHER",
  phone: "+91 9599224945",
  rawPhone: "9599224945",
  email: "codaptivesolutions@gmail.com",
  gstNumber: "09HFHPB4839F1ZB",
  stateCode: "09",
  stateName: "Uttar Pradesh",
  placeOfSupply: "09-Uttar Pradesh",
  address: "Plot No 236, Ecotech 3, Udyog Khand 2, Greater Noida, Gautambudh Nagar - 201306",
  addressDetails: {
    plotNo: "Plot No 236",
    area: "Ecotech 3, Udyog Khand 2",
    city: "Greater Noida",
    district: "Gautambudh Nagar",
    state: "Uttar Pradesh",
    pincode: "201306",
  },
  hsnDefaults: {
    aluminium: "76169990",
    iron: "73269099",
  },
  defaultGstRate: 18,
} as const;

export const COLOR_SCHEMES = [
  { id: "himgiri", label: "Himgiri Orange", hex: "#f97316" },
  { id: "orange", label: "Sunset Orange", hex: "#ea580c" },
  { id: "zinc", label: "Graphite Zinc", hex: "#18181b" },
  { id: "slate", label: "Steel Slate", hex: "#64748b" },
  { id: "stone", label: "Warm Stone", hex: "#a8a29e" },
  { id: "gray", label: "Industrial Gray", hex: "#6b7280" },
  { id: "neutral", label: "Neutral Mono", hex: "#737373" },
  { id: "red", label: "Crimson Red", hex: "#dc2626" },
  { id: "rose", label: "Rose Accent", hex: "#f43f5e" },
  { id: "green", label: "Emerald Green", hex: "#22c55e" },
  { id: "blue", label: "Royal Blue", hex: "#2563eb" },
  { id: "violet", label: "Electric Violet", hex: "#7c3aed" },
] as const;

export type ColorSchemeId = (typeof COLOR_SCHEMES)[number]["id"];

export type BrandFontPreset = "inter" | "roboto" | "poppins" | "system";

export const BRAND_FONT_OPTIONS: Array<{ id: BrandFontPreset; label: string; cssStack: string }> = [
  { id: "inter", label: "Inter Clean", cssStack: '"Inter", "Roboto", sans-serif' },
  { id: "roboto", label: "Roboto Crisp", cssStack: '"Roboto", "Inter", sans-serif' },
  { id: "poppins", label: "Modern Rounded", cssStack: '"Poppins", "Inter", system-ui, sans-serif' },
  { id: "system", label: "Native System", cssStack: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
];

export interface BrandingSettingsValue {
  store_name: string;
  legal_name?: string;
  logo_url?: string;
  favicon_url?: string;
  tagline: string;
  badge_text?: string;
  monogram?: string;
  use_monogram_when_no_logo?: boolean;
  show_badge?: boolean;
  show_tagline?: boolean;
  document_title?: string;
  auth_heading?: string;
  auth_subheading?: string;
  whatsapp_footer?: string;
  support_email?: string;
  support_phone?: string;
  website?: string;
  is_custom_scratch?: boolean;
}

export interface ThemeSettingsValue {
  color_scheme: ColorSchemeId | "custom" | string;
  custom_primary_hex?: string;
  radius: number;
  font_family?: BrandFontPreset;
}

export interface WatermarkSettingsValue {
  enabled: boolean;
  text: string;
  opacity: number;
}

const ACTIVE_BRAND_SNAPSHOT_KEY = "himgiri_biller_active_brand_snapshot";

export function getBrandInitials(name?: string | null): string {
  const cleaned = (name || "").trim();
  if (!cleaned) return "MB";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function createDefaultBrandingPreset(): BrandingSettingsValue {
  return {
    store_name: STORE_METADATA.appName,
    legal_name: STORE_METADATA.legalName,
    logo_url: "",
    favicon_url: "",
    tagline: STORE_METADATA.motto,
    badge_text: "Biller",
    monogram: "HB",
    use_monogram_when_no_logo: false,
    show_badge: true,
    show_tagline: true,
    document_title: `${STORE_METADATA.appName} — ${STORE_METADATA.name} GST Invoicing & B2B Network`,
    auth_heading: "Biller & B2B Network Access",
    auth_subheading: `Sign in as ${STORE_METADATA.name} Admin or register as a B2B Partner using an Invite Key.`,
    whatsapp_footer: "",
    support_email: STORE_METADATA.email,
    support_phone: STORE_METADATA.phone,
    website: "",
    is_custom_scratch: false,
  };
}

export function createPlatformDefaultBrandingPreset(): BrandingSettingsValue {
  return {
    store_name: PLATFORM_METADATA.appName,
    legal_name: PLATFORM_METADATA.legalName,
    logo_url: "",
    favicon_url: "",
    tagline: PLATFORM_METADATA.tagline,
    badge_text: "by CredAlert",
    monogram: PLATFORM_METADATA.monogram,
    use_monogram_when_no_logo: true,
    show_badge: true,
    show_tagline: true,
    document_title: `${PLATFORM_METADATA.appName} — ${PLATFORM_METADATA.tagline}`,
    auth_heading: "CredSmart Platform Access",
    auth_subheading: `Sign in to manage stores on ${PLATFORM_METADATA.domain} or apply for your own store portal.`,
    whatsapp_footer: "",
    support_email: PLATFORM_METADATA.supportEmail,
    support_phone: "",
    website: PLATFORM_METADATA.portalUrl,
    is_custom_scratch: false,
  };
}

export function createStoreDefaultBrandingPreset(store?: {
  name?: string;
  legal_name?: string;
  logo_url?: string;
  business_type?: string;
  phone?: string;
  email?: string;
  is_primary_seller?: boolean;
} | null): BrandingSettingsValue {
  const storeName = store?.name?.trim() || "";
  if (
    !storeName ||
    storeName.toLowerCase() === STORE_METADATA.name.toLowerCase() ||
    storeName.toLowerCase() === STORE_METADATA.appName.toLowerCase()
  ) {
    return createDefaultBrandingPreset();
  }
  return {
    store_name: storeName,
    legal_name: store?.legal_name?.trim() || storeName,
    logo_url: store?.logo_url || "",
    favicon_url: "",
    tagline: store?.business_type?.trim() || "",
    badge_text: "Portal",
    monogram: getBrandInitials(storeName),
    use_monogram_when_no_logo: !store?.logo_url,
    show_badge: true,
    show_tagline: Boolean(store?.business_type?.trim()),
    document_title: `${storeName} — GST Invoicing & Operations`,
    auth_heading: `${storeName} Workspace`,
    auth_subheading: `Sign in to your ${storeName} billing workspace.`,
    whatsapp_footer: "",
    support_email: store?.email?.trim() || "",
    support_phone: store?.phone?.trim() || "",
    website: "",
    is_custom_scratch: false,
  };
}

export function createBlankBrandingPreset(storeName = ""): BrandingSettingsValue {
  const cleanName = storeName.trim();
  return {
    store_name: cleanName,
    legal_name: "",
    logo_url: "",
    favicon_url: "",
    tagline: "",
    badge_text: "",
    monogram: getBrandInitials(cleanName || "Brand"),
    use_monogram_when_no_logo: true,
    show_badge: false,
    show_tagline: false,
    document_title: cleanName ? `${cleanName} — Billing & Invoicing` : "Custom Billing Suite",
    auth_heading: cleanName ? `${cleanName} Sign In` : "Sign In to Workspace",
    auth_subheading: "Sign in with your account credentials or register with a partner invite key.",
    whatsapp_footer: "",
    support_email: "",
    support_phone: "",
    website: "",
    is_custom_scratch: true,
  };
}

export function normalizeHexColor(hex?: string | null): string | null {
  const raw = (hex || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const [, r, g, b] = raw;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

export function hexToHslTriplet(hex: string): string | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return `${(h * 360).toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`;
}

export function getContrastForegroundHsl(hex: string): string {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return "0 0% 100%";
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 165 ? "222.2 47.4% 11.2%" : "0 0% 100%";
}

const SCOPED_BRAND_SNAPSHOT_PREFIX = "himgiri_biller_brand_snapshot_";

export function writeActiveBrandSnapshot(
  snapshot: Partial<BrandingSettingsValue>,
  orgId?: string | null
) {
  try {
    if (typeof localStorage !== "undefined") {
      if (orgId) {
        localStorage.setItem(`${SCOPED_BRAND_SNAPSHOT_PREFIX}${orgId}`, JSON.stringify(snapshot));
      }
      localStorage.setItem(ACTIVE_BRAND_SNAPSHOT_KEY, JSON.stringify(snapshot));
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("himgiri_brand_updated", { detail: { snapshot, orgId } }));
    }
  } catch {
    // ignore storage errors
  }
}

export function readStoreBrandSnapshot(orgId?: string | null): BrandingSettingsValue | null {
  if (!orgId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${SCOPED_BRAND_SNAPSHOT_PREFIX}${orgId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return { ...createDefaultBrandingPreset(), ...parsed };
    }
    return null;
  } catch {
    return null;
  }
}

export function isHimgiriOrganization(org?: {
  name?: string | null;
  legal_name?: string | null;
  gstin?: string | null;
  brand_slug?: string | null;
} | null): boolean {
  if (!org) return false;
  const gstin = (org.gstin || "").trim().toUpperCase();
  const name = (org.name || "").trim().toLowerCase();
  const legal = (org.legal_name || "").trim().toLowerCase();
  const slug = (org.brand_slug || "").trim().toLowerCase();
  return (
    gstin === STORE_METADATA.gstNumber ||
    name.includes("himgiri") ||
    legal.includes("kieshna") ||
    legal.includes("himgiri") ||
    slug === "himgiri" ||
    slug === "himgiri-ladders"
  );
}

export function isStoreStepRateEnabled(org?: {
  name?: string | null;
  legal_name?: string | null;
  gstin?: string | null;
  brand_slug?: string | null;
  is_primary_seller?: boolean | null;
  enable_step_rate?: boolean | null;
} | null): boolean {
  if (!org) return false;
  if (typeof org.enable_step_rate === "boolean") {
    return org.enable_step_rate;
  }
  return Boolean(org.is_primary_seller || isHimgiriOrganization(org));
}

export function isStoreLitreRateEnabled(org?: {
  name?: string | null;
  legal_name?: string | null;
  gstin?: string | null;
  brand_slug?: string | null;
  is_primary_seller?: boolean | null;
  enable_litre_rate?: boolean | null;
} | null): boolean {
  if (!org) return false;
  if (typeof org.enable_litre_rate === "boolean") {
    return org.enable_litre_rate;
  }
  return Boolean(org.is_primary_seller || isHimgiriOrganization(org));
}

export function resolveStorePricingFeatures(ctx: {
  org?: {
    name?: string | null;
    legal_name?: string | null;
    gstin?: string | null;
    brand_slug?: string | null;
    is_primary_seller?: boolean | null;
    enable_step_rate?: boolean | null;
    enable_litre_rate?: boolean | null;
  } | null;
  isPrimarySeller?: boolean;
  isStepRateEnabled?: boolean;
  isLitreRateEnabled?: boolean;
}): {
  isStepRateEnabled: boolean;
  isLitreRateEnabled: boolean;
} {
  const orgLike = ctx.org ?? (ctx.isPrimarySeller ? { is_primary_seller: true } : null);
  const stepEnabled =
    typeof ctx.isStepRateEnabled === "boolean"
      ? ctx.isStepRateEnabled
      : isStoreStepRateEnabled(orgLike);
  const litreEnabled =
    typeof ctx.isLitreRateEnabled === "boolean"
      ? ctx.isLitreRateEnabled
      : Boolean(isStoreLitreRateEnabled(orgLike) || ctx.isPrimarySeller);
  return {
    isStepRateEnabled: stepEnabled,
    isLitreRateEnabled: litreEnabled,
  };
}

export function readActiveBrandSnapshot(): BrandingSettingsValue {
  const fallback = createDefaultBrandingPreset();
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(ACTIVE_BRAND_SNAPSHOT_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return { ...fallback, ...parsed };
    }
    return fallback;
  } catch {
    return fallback;
  }
}
