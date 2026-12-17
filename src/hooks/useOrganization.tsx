import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  createStoreDefaultBrandingPreset,
  isHimgiriOrganization,
  isStoreLitreRateEnabled,
  isStoreStepRateEnabled,
  readStoreBrandSnapshot,
  STORE_METADATA,
  writeActiveBrandSnapshot,
} from "@/config/brand";
import {
  clearPortalStorePreference,
  detectPortalHostMode,
  normalizeCustomDomain,
} from "@/utils/storeBrandUrl";

export const ACTIVE_ORG_KEY = "himgiri_biller_active_org_id";
export const REGISTERED_ORGS_CACHE_KEY = "himgiri_biller_registered_orgs_cache";

export type OrgRole =
  | "tool_owner"
  | "store_owner"
  | "admin"
  | "manager"
  | "accountant"
  | "b2b_partner";

export interface OrgData {
  id: string;
  name: string;
  legal_name?: string;
  address: string;
  city?: string;
  phone: string;
  email: string;
  gstin: string;
  pan: string;
  state: string;
  state_code: string;
  pincode?: string;
  invoice_prefix: string;
  logo_url: string;
  brand_slug?: string;
  custom_domain?: string;
  custom_domain_status?: "unconfigured" | "pending_verification" | "verified" | "failed";
  custom_domain_verification_token?: string;
  custom_domain_verified_at?: string | null;
  custom_domain_dns_target?: string | null;
  custom_domain_last_error?: string | null;
  custom_domain_last_checked_at?: string | null;
  tax_rate: number;
  business_type: string;
  bank_name?: string;
  account_number?: string;
  ifsc?: string;
  account_holder?: string;
  upi_id?: string;
  is_primary_seller?: boolean;
  enable_step_rate?: boolean;
  enable_litre_rate?: boolean;
}

interface OrgContextValue {
  org: OrgData | null;
  orgId: string | null;
  organizations: OrgData[];
  userRole: OrgRole | null;
  isToolOwner: boolean;
  isPrimarySeller: boolean;
  isStepRateEnabled: boolean;
  isLitreRateEnabled: boolean;
  isAdminOrManager: boolean;
  loading: boolean;
  domainLockedMismatch?: { expectedDomain: string } | null;
  refresh: () => Promise<void>;
  switchOrganization: (id: string) => Promise<void>;
  createOrganization: (
    input: Partial<OrgData> & { name: string },
    initialRole?: OrgRole
  ) => Promise<OrgData | null>;
  updateOrganization: (id: string, patch: Partial<OrgData>) => Promise<OrgData | null>;
}

const OrgContext = createContext<OrgContextValue>({
  org: null,
  orgId: null,
  organizations: [],
  userRole: null,
  isToolOwner: false,
  isPrimarySeller: false,
  isStepRateEnabled: false,
  isLitreRateEnabled: false,
  isAdminOrManager: false,
  loading: true,
  domainLockedMismatch: null,
  refresh: async () => {},
  switchOrganization: async () => {},
  createOrganization: async () => null,
  updateOrganization: async () => null,
});

export function saveLocalOrgRegistry(orgs: OrgData[]) {
  try {
    localStorage.setItem(REGISTERED_ORGS_CACHE_KEY, JSON.stringify(orgs));
  } catch {
    // ignore
  }
}

function cacheOrgRegistry(orgs: OrgData[]) {
  saveLocalOrgRegistry(orgs);
}

export function getLocalOrgRegistry(): OrgData[] {
  try {
    const raw = localStorage.getItem(REGISTERED_ORGS_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [organizations, setOrganizations] = useState<OrgData[]>([]);
  const [org, setOrg] = useState<OrgData | null>(null);
  const [roleMap, setRoleMap] = useState<Record<string, OrgRole>>({});
  const [loading, setLoading] = useState(true);
  const [domainLockedMismatch, setDomainLockedMismatch] = useState<{ expectedDomain: string } | null>(null);

  const loadOrganizations = useCallback(async () => {
    if (!user || !isSupabaseConfigured) {
      setOrganizations([]);
      setOrg(null);
      setRoleMap({});
      setDomainLockedMismatch(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      let { data: memberships, error: memErr } = await supabase
        .from("organization_memberships")
        .select("org_id, role, organizations(*)")
        .eq("user_id", user.id)
        .eq("is_active", true);

      if (
        memErr &&
        (memErr.code === "PGRST303" ||
          memErr.code === "PGRST301" ||
          /jwt|expired|401/i.test(memErr.message || ""))
      ) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed.session) {
          const retry = await supabase
            .from("organization_memberships")
            .select("org_id, role, organizations(*)")
            .eq("user_id", user.id)
            .eq("is_active", true);
          memberships = retry.data;
          memErr = retry.error;
        }
      }

      if (memErr) throw memErr;

      const list: OrgData[] = [];
      const nextRoleMap: Record<string, OrgRole> = {};

      for (const row of memberships || []) {
        const o = (row as any).organizations;
        if (o && o.id) {
          list.push(o as OrgData);
          nextRoleMap[o.id] = row.role as OrgRole;
        }
      }

      const holdsToolOwner = Object.values(nextRoleMap).includes("tool_owner");
      if (holdsToolOwner) {
        const { data: allOrgs } = await supabase
          .from("organizations")
          .select("*")
          .order("created_at", { ascending: true });
        if (Array.isArray(allOrgs) && allOrgs.length > 0) {
          const seen = new Set(list.map((item) => item.id));
          for (const extraOrg of allOrgs as OrgData[]) {
            if (!seen.has(extraOrg.id)) {
              list.push(extraOrg);
            }
            if (!nextRoleMap[extraOrg.id]) {
              nextRoleMap[extraOrg.id] = "tool_owner";
            }
          }
        }
      }

      setOrganizations(list);
      setRoleMap(nextRoleMap);
      cacheOrgRegistry(list);

      const savedId = localStorage.getItem(ACTIVE_ORG_KEY);
      let portalOrgId: string | null = null;
      let portalSlug: string | null = null;
      try {
        portalOrgId = sessionStorage.getItem("himgiri_biller_portal_org_id");
        portalSlug = sessionStorage.getItem("himgiri_biller_portal_slug");
      } catch {
        // ignore storage errors
      }
      const portalMode = detectPortalHostMode();
      const urlSlug = portalMode.slug?.trim().toLowerCase() || portalSlug?.trim().toLowerCase() || "";
      const host = portalMode.domain || "";

      const domainMatchedOrg =
        portalMode.isCustomDomainHost && host
          ? list.find(
              (o) =>
                (o.custom_domain || "").trim().toLowerCase().replace(/^www\./, "") === host ||
                (portalMode.isHimgiriVercelHost && isHimgiriOrganization(o))
            )
          : undefined;

      if (portalMode.isCustomDomainHost && !domainMatchedOrg && !holdsToolOwner) {
        setOrg(null);
        setDomainLockedMismatch({ expectedDomain: host || portalMode.hostname });
        setLoading(false);
        return;
      }

      setDomainLockedMismatch(null);

      const portalMatched =
        domainMatchedOrg ||
        (urlSlug &&
          list.find((o) => (o.brand_slug || "").trim().toLowerCase() === urlSlug)) ||
        (portalMode.mode === "store" && portalOrgId && list.find((o) => o.id === portalOrgId));

      const selected = portalMatched || list.find((o) => o.id === savedId) || list[0] || null;
      setOrg(selected);
      if (selected) {
        if (!portalMode.isCustomDomainHost) {
          localStorage.setItem(ACTIVE_ORG_KEY, selected.id);
        }
        if (portalMode.mode !== "store") {
          clearPortalStorePreference();
        }
        const snap = readStoreBrandSnapshot(selected.id) || createStoreDefaultBrandingPreset(selected);
        writeActiveBrandSnapshot(snap, selected.id);
      }
    } catch (err) {
      console.warn("[OrgProvider] Failed to load organizations:", err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  const switchOrganization = async (id: string) => {
    const next = organizations.find((o) => o.id === id) || getLocalOrgRegistry().find((o) => o.id === id);
    if (!next) return;
    if (detectPortalHostMode().isCustomDomainHost) return;
    clearPortalStorePreference();
    setOrg(next);
    localStorage.setItem(ACTIVE_ORG_KEY, next.id);
    const snap = readStoreBrandSnapshot(next.id) || createStoreDefaultBrandingPreset(next);
    writeActiveBrandSnapshot(snap, next.id);
    window.dispatchEvent(new CustomEvent("himgiri_org_changed", { detail: { orgId: next.id } }));
  };

  const createOrganization = async (
    input: Partial<OrgData> & { name: string },
    initialRole: OrgRole = "store_owner"
  ) => {
    if (!user) return null;
    const gstin = (input.gstin || "").trim().toUpperCase();
    const stateCode =
      input.state_code || (/^\d{2}/.test(gstin) ? gstin.slice(0, 2) : STORE_METADATA.stateCode);

    const { data: created, error } = await supabase
      .from("organizations")
      .insert({
        name: input.name.trim(),
        legal_name: input.legal_name || input.name.trim(),
        gstin,
        pan: input.pan || (gstin.length >= 12 ? gstin.slice(2, 12) : ""),
        phone: input.phone || "",
        email: input.email || user.email || "",
        address: input.address || "",
        city: input.city || "",
        state: input.state || STORE_METADATA.stateName,
        state_code: stateCode,
        pincode: input.pincode || "",
        logo_url: input.logo_url || "",
        brand_slug: (input.brand_slug || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""),
        custom_domain: (input.custom_domain || "").trim().toLowerCase().replace(/^https?:\/\//i, "").split("/")[0].split(":")[0],
        invoice_prefix: input.invoice_prefix || "INV",
        tax_rate: input.tax_rate ?? STORE_METADATA.defaultGstRate,
        business_type: input.business_type || "Wholesale Hardware & Ladders",
        is_primary_seller: Boolean(input.is_primary_seller && isHimgiriOrganization(input)),
        enable_step_rate:
          typeof input.enable_step_rate === "boolean"
            ? input.enable_step_rate
            : isHimgiriOrganization(input),
        enable_litre_rate:
          typeof input.enable_litre_rate === "boolean"
            ? input.enable_litre_rate
            : isHimgiriOrganization(input),
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error || !created) {
      throw new Error(error?.message || "Failed to create organization");
    }

    const { error: memErr } = await supabase.from("organization_memberships").insert({
      user_id: user.id,
      org_id: created.id,
      role: initialRole,
      is_active: true,
    });

    if (memErr) throw new Error(memErr.message);

    await loadOrganizations();
    localStorage.setItem(ACTIVE_ORG_KEY, created.id);
    return created as OrgData;
  };

  const updateOrganization = async (id: string, patch: Partial<OrgData>): Promise<OrgData | null> => {
    if (!id) return null;
    const allowedPatch: Record<string, unknown> = {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.legal_name !== undefined ? { legal_name: patch.legal_name.trim() } : {}),
      ...(patch.gstin !== undefined ? { gstin: patch.gstin.trim().toUpperCase() } : {}),
      ...(patch.pan !== undefined ? { pan: patch.pan.trim().toUpperCase() } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
      ...(patch.email !== undefined ? { email: patch.email.trim() } : {}),
      ...(patch.address !== undefined ? { address: patch.address.trim() } : {}),
      ...(patch.city !== undefined ? { city: patch.city.trim() } : {}),
      ...(patch.state !== undefined ? { state: patch.state.trim() } : {}),
      ...(patch.state_code !== undefined ? { state_code: patch.state_code.trim() } : {}),
      ...(patch.pincode !== undefined ? { pincode: patch.pincode.trim() } : {}),
      ...(patch.logo_url !== undefined ? { logo_url: patch.logo_url } : {}),
      ...(patch.brand_slug !== undefined
        ? {
            brand_slug: patch.brand_slug
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9-]+/g, "-")
              .replace(/^-+|-+$/g, ""),
          }
        : {}),
      ...(patch.custom_domain !== undefined
        ? {
            custom_domain: patch.custom_domain
              .trim()
              .toLowerCase()
              .replace(/^https?:\/\//i, "")
              .split("/")[0]
              .split(":")[0],
          }
        : {}),
      ...(patch.custom_domain_status !== undefined
        ? { custom_domain_status: patch.custom_domain_status }
        : {}),
      ...(patch.custom_domain_verification_token !== undefined
        ? { custom_domain_verification_token: patch.custom_domain_verification_token }
        : {}),
      ...(patch.custom_domain_verified_at !== undefined
        ? { custom_domain_verified_at: patch.custom_domain_verified_at }
        : {}),
      ...(patch.custom_domain_dns_target !== undefined
        ? { custom_domain_dns_target: patch.custom_domain_dns_target }
        : {}),
      ...(patch.custom_domain_last_error !== undefined
        ? { custom_domain_last_error: patch.custom_domain_last_error }
        : {}),
      ...(patch.custom_domain_last_checked_at !== undefined
        ? { custom_domain_last_checked_at: patch.custom_domain_last_checked_at }
        : {}),
      ...(patch.invoice_prefix !== undefined ? { invoice_prefix: patch.invoice_prefix.trim().toUpperCase() || "INV" } : {}),
      ...(patch.tax_rate !== undefined ? { tax_rate: Number(patch.tax_rate) } : {}),
      ...(patch.business_type !== undefined ? { business_type: patch.business_type.trim() } : {}),
      ...(patch.bank_name !== undefined ? { bank_name: patch.bank_name.trim() } : {}),
      ...(patch.account_number !== undefined ? { account_number: patch.account_number.trim() } : {}),
      ...(patch.ifsc !== undefined ? { ifsc: patch.ifsc.trim().toUpperCase() } : {}),
      ...(patch.account_holder !== undefined ? { account_holder: patch.account_holder.trim() } : {}),
      ...(patch.upi_id !== undefined ? { upi_id: patch.upi_id.trim() } : {}),
      ...(typeof patch.enable_step_rate === "boolean"
        ? { enable_step_rate: patch.enable_step_rate }
        : {}),
      ...(typeof patch.enable_litre_rate === "boolean"
        ? { enable_litre_rate: patch.enable_litre_rate }
        : {}),
      updated_at: new Date().toISOString(),
    };

    let updatedOrg: OrgData | null = null;
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from("organizations")
        .update(allowedPatch)
        .eq("id", id)
        .select("*")
        .single();
      if (error) {
        throw new Error(error.message);
      }
      updatedOrg = data as OrgData;
    }

    const applyUpdate = (item: OrgData): OrgData =>
      item.id === id ? (updatedOrg || { ...item, ...patch }) : item;

    setOrganizations((prev) => {
      const next = prev.map(applyUpdate);
      cacheOrgRegistry(next);
      return next;
    });
    setOrg((prev) => (prev && prev.id === id ? applyUpdate(prev) : prev));
    const localRegs = getLocalOrgRegistry();
    if (localRegs.some((r) => r.id === id)) {
      cacheOrgRegistry(localRegs.map(applyUpdate));
    }
    return updatedOrg || (org?.id === id ? { ...org, ...patch } : null);
  };

  const userRole = org ? roleMap[org.id] || null : null;
  const isToolOwner =
    userRole === "tool_owner" || Object.values(roleMap).includes("tool_owner");
  const isPrimarySeller = Boolean(org?.is_primary_seller && isHimgiriOrganization(org));
  const isStepRateEnabled = isStoreStepRateEnabled(org);
  const isLitreRateEnabled = isStoreLitreRateEnabled(org);
  const isAdminOrManager =
    userRole === "tool_owner" ||
    userRole === "store_owner" ||
    userRole === "admin" ||
    userRole === "manager";

  return (
    <OrgContext.Provider
      value={{
        org,
        orgId: org?.id || null,
        organizations,
        userRole,
        isToolOwner,
        isPrimarySeller,
        isStepRateEnabled,
        isLitreRateEnabled,
        isAdminOrManager,
        loading,
        domainLockedMismatch,
        refresh: loadOrganizations,
        switchOrganization,
        createOrganization,
        updateOrganization,
      }}
    >
      {children}
    </OrgContext.Provider>
  );
}

export function useOrganization() {
  return useContext(OrgContext);
}
