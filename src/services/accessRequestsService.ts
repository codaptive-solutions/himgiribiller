import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { getLocalOrgRegistry } from "@/hooks/useOrganization";
import {
  createStoreDefaultBrandingPreset,
  HIMGIRI_VERCEL_HOST,
  isHimgiriOrganization,
  PLATFORM_HOSTS,
} from "@/config/brand";
import { normalizeCustomDomain, slugifyBrandSlug } from "@/utils/storeBrandUrl";
import { notifyStoreOwnersChanged, usersService, type StoreOwnerRecord } from "@/services/usersService";

export type StoreAccessRequestStatus = "pending" | "approved" | "rejected";

export interface StoreAccessRequest {
  id: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  businessName: string;
  businessType: string;
  gstin: string;
  city: string;
  state: string;
  stateCode: string;
  address: string;
  desiredSlug: string;
  desiredDomain: string;
  notes: string;
  status: StoreAccessRequestStatus;
  rejectionReason: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdOrgId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubmitAccessRequestInput {
  ownerName: string;
  ownerEmail: string;
  ownerPhone?: string;
  businessName: string;
  businessType?: string;
  gstin?: string;
  city?: string;
  state?: string;
  stateCode?: string;
  address?: string;
  desiredSlug?: string;
  desiredDomain?: string;
  notes?: string;
}

export interface ApproveAccessRequestInput {
  requestId: string;
  storeName?: string;
  storeGstin?: string;
  storeState?: string;
  storeStateCode?: string;
  storeAddress?: string;
  businessType?: string;
  brandSlug?: string;
  customDomain?: string;
  ownerName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  ownerPassword: string;
  enableStepRate?: boolean;
  enableLitreRate?: boolean;
}

const LOCAL_ACCESS_REQUESTS_KEY = "himgiri_biller_store_access_requests";
const LOCAL_SETTINGS_PREFIX = "himgiri_biller_setting_";
export const ACCESS_REQUESTS_CHANGED_EVENT = "store-access-requests-changed";

export function notifyAccessRequestsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ACCESS_REQUESTS_CHANGED_EVENT));
  }
}

function readLocalRequests(): StoreAccessRequest[] {
  try {
    const raw = localStorage.getItem(LOCAL_ACCESS_REQUESTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalRequests(list: StoreAccessRequest[]) {
  try {
    localStorage.setItem(LOCAL_ACCESS_REQUESTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
  notifyAccessRequestsChanged();
}

export function mapAccessRequestRow(row: any): StoreAccessRequest {
  return {
    id: String(row.id || ""),
    ownerName: String(row.owner_name ?? row.ownerName ?? ""),
    ownerEmail: String(row.owner_email ?? row.ownerEmail ?? ""),
    ownerPhone: String(row.owner_phone ?? row.ownerPhone ?? ""),
    businessName: String(row.business_name ?? row.businessName ?? ""),
    businessType: String(row.business_type ?? row.businessType ?? ""),
    gstin: String(row.gstin ?? ""),
    city: String(row.city ?? ""),
    state: String(row.state ?? ""),
    stateCode: String(row.state_code ?? row.stateCode ?? ""),
    address: String(row.address ?? ""),
    desiredSlug: String(row.desired_slug ?? row.desiredSlug ?? ""),
    desiredDomain: String(row.desired_domain ?? row.desiredDomain ?? ""),
    notes: String(row.notes ?? ""),
    status: (row.status || "pending") as StoreAccessRequestStatus,
    rejectionReason: String(row.rejection_reason ?? row.rejectionReason ?? ""),
    reviewedBy: row.reviewed_by ?? row.reviewedBy ?? null,
    reviewedAt: row.reviewed_at ?? row.reviewedAt ?? null,
    createdOrgId: row.created_org_id ?? row.createdOrgId ?? null,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? row.created_at ?? new Date().toISOString()),
  };
}

async function parseFnError(error: any, data: any): Promise<{ unavailable: boolean; message: string }> {
  const ctx = error?.context;
  const status = typeof ctx?.status === "number" ? ctx.status : undefined;
  if (data?.error && typeof data.error === "string") {
    return { unavailable: status === 404, message: data.error };
  }
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.json();
      if (body?.error) return { unavailable: status === 404, message: String(body.error) };
    } catch {
      // ignore non-json payload
    }
  }
  const msg = String(error?.message || "");
  const name = String(error?.name || "");
  const unavailable =
    status === 404 ||
    name === "FunctionsFetchError" ||
    name === "FunctionsRelayError" ||
    /failed to send|fetch|network|404|not found/i.test(msg);
  return { unavailable, message: msg || "Access request operation failed." };
}

function validateReservedDomain(cleanDomain: string) {
  if (!cleanDomain) return;
  if (
    (PLATFORM_HOSTS as readonly string[]).includes(cleanDomain) ||
    cleanDomain === HIMGIRI_VERCEL_HOST
  ) {
    throw new Error(`"${cleanDomain}" is reserved by the platform and cannot be requested.`);
  }
}

export const accessRequestsService = {
  async submitRequest(input: SubmitAccessRequestInput): Promise<StoreAccessRequest> {
    const ownerName = input.ownerName.trim();
    const ownerEmail = input.ownerEmail.trim().toLowerCase();
    const businessName = input.businessName.trim();
    const desiredSlug = slugifyBrandSlug(input.desiredSlug || businessName);
    const desiredDomain = normalizeCustomDomain(input.desiredDomain).replace(/^www\./, "");

    if (!ownerName) throw new Error("Full name is required.");
    if (!ownerEmail || !ownerEmail.includes("@")) {
      throw new Error("A valid email address is required.");
    }
    if (!businessName) throw new Error("Shop / Store / Business name is required.");
    validateReservedDomain(desiredDomain);

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data, error } = await supabase.rpc("submit_store_access_request", {
        p_owner_name: ownerName,
        p_owner_email: ownerEmail,
        p_owner_phone: (input.ownerPhone || "").trim(),
        p_business_name: businessName,
        p_business_type: (input.businessType || "").trim(),
        p_gstin: (input.gstin || "").trim().toUpperCase(),
        p_city: (input.city || "").trim(),
        p_state: (input.state || "").trim(),
        p_state_code: (input.stateCode || "").trim(),
        p_address: (input.address || "").trim(),
        p_desired_slug: desiredSlug,
        p_desired_domain: desiredDomain,
        p_notes: (input.notes || "").trim(),
      });
      if (error) {
        throw new Error(error.message || "Failed to submit access request.");
      }
      return mapAccessRequestRow(data || {});
    }

    const existing = readLocalRequests();
    if (
      existing.some(
        (r) => r.ownerEmail.toLowerCase() === ownerEmail && r.status === "pending"
      )
    ) {
      throw new Error(
        `An access request for "${ownerEmail}" is already pending Tool Owner approval.`
      );
    }

    if (desiredDomain) {
      const dupOrg = getLocalOrgRegistry().find(
        (o) => normalizeCustomDomain(o.custom_domain).replace(/^www\./, "") === desiredDomain
      );
      if (dupOrg) {
        throw new Error(`Custom domain "${desiredDomain}" is already assigned to another store.`);
      }
    }

    const now = new Date().toISOString();
    const record: StoreAccessRequest = {
      id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ownerName,
      ownerEmail,
      ownerPhone: (input.ownerPhone || "").trim(),
      businessName,
      businessType: (input.businessType || "").trim(),
      gstin: (input.gstin || "").trim().toUpperCase(),
      city: (input.city || "").trim(),
      state: (input.state || "").trim(),
      stateCode: (input.stateCode || "").trim(),
      address: (input.address || "").trim(),
      desiredSlug,
      desiredDomain,
      notes: (input.notes || "").trim(),
      status: "pending",
      rejectionReason: "",
      reviewedBy: null,
      reviewedAt: null,
      createdOrgId: null,
      createdAt: now,
      updatedAt: now,
    };
    writeLocalRequests([record, ...existing]);
    return record;
  },

  async listRequests(): Promise<StoreAccessRequest[]> {
    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
        body: { action: "list_access_requests" },
      });

      if (!fnErr && fnData?.ok && Array.isArray(fnData.requests)) {
        return fnData.requests.map(mapAccessRequestRow);
      }

      if (fnErr || fnData?.error) {
        const parsed = await parseFnError(fnErr, fnData);
        if (!parsed.unavailable) throw new Error(parsed.message);
      }

      // Direct RLS fallback when migration 015 exists but Edge Function isn't reachable
      const { data: rows, error: dbErr } = await supabase
        .from("store_access_requests" as any)
        .select("*")
        .order("created_at", { ascending: false });
      if (dbErr) throw new Error(dbErr.message);
      return (rows || []).map(mapAccessRequestRow);
    }

    return readLocalRequests();
  },

  async approveRequest(input: ApproveAccessRequestInput): Promise<{
    request: StoreAccessRequest;
    storeOwner: StoreOwnerRecord;
    attachedExisting?: boolean;
  }> {
    if (!input.ownerPassword || input.ownerPassword.length < 6) {
      throw new Error("Please assign an initial password of at least 6 characters.");
    }

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
        body: {
          action: "approve_access_request",
          requestId: input.requestId,
          storeName: input.storeName,
          storeGstin: input.storeGstin,
          storeState: input.storeState,
          storeStateCode: input.storeStateCode,
          storeAddress: input.storeAddress,
          businessType: input.businessType,
          brandSlug: input.brandSlug,
          customDomain: input.customDomain,
          ownerName: input.ownerName,
          ownerEmail: input.ownerEmail,
          ownerPhone: input.ownerPhone,
          ownerPassword: input.ownerPassword,
        },
      });
      if (fnErr || fnData?.error) {
        const parsed = await parseFnError(fnErr, fnData);
        throw new Error(parsed.message);
      }
      notifyAccessRequestsChanged();
      notifyStoreOwnersChanged();
      return {
        request: mapAccessRequestRow(fnData.request),
        storeOwner: fnData.storeOwner,
        attachedExisting: Boolean(fnData.attachedExisting),
      };
    }

    const list = readLocalRequests();
    const target = list.find((r) => r.id === input.requestId);
    if (!target) throw new Error("Access request not found.");
    if (target.status === "approved") {
      throw new Error("This access request has already been approved.");
    }

    const storeName = (input.storeName ?? target.businessName).trim();
    const brandSlug = slugifyBrandSlug(input.brandSlug ?? (target.desiredSlug || storeName));
    const customDomain = normalizeCustomDomain(input.customDomain ?? target.desiredDomain).replace(
      /^www\./,
      ""
    );
    const ownerName = (input.ownerName ?? target.ownerName).trim();
    const ownerEmail = (input.ownerEmail ?? target.ownerEmail).trim().toLowerCase();
    const ownerPhone = (input.ownerPhone ?? target.ownerPhone).trim();
    const businessType = (input.businessType ?? target.businessType).trim();

    const created = await usersService.createStoreOwner({
      mode: "new_store",
      storeName,
      storeGstin: input.storeGstin ?? target.gstin,
      storeState: input.storeState ?? (target.state || "Uttar Pradesh"),
      storeStateCode: input.storeStateCode ?? target.stateCode,
      storeAddress: input.storeAddress ?? [target.address, target.city].filter(Boolean).join(", "),
      businessType,
      brandSlug,
      customDomain,
      isPrimarySeller: false,
      enableStepRate: Boolean(input.enableStepRate),
      enableLitreRate: Boolean(input.enableLitreRate),
      ownerName,
      ownerEmail,
      ownerPhone,
      ownerPassword: input.ownerPassword,
    });

    // Seed clean isolated branding & non-Himgiri default theme for the approved store
    const newOrgId = created.storeOwner.orgId;
    if (!isHimgiriOrganization({ name: storeName, gstin: input.storeGstin ?? target.gstin })) {
      const initialBrand = createStoreDefaultBrandingPreset({
        name: storeName,
        legal_name: storeName,
        business_type: businessType,
        phone: ownerPhone,
        email: ownerEmail,
        is_primary_seller: false,
      });
      if (customDomain) {
        initialBrand.website = `https://${customDomain}`;
      }
      try {
        localStorage.setItem(`${LOCAL_SETTINGS_PREFIX}${newOrgId}_branding`, JSON.stringify(initialBrand));
        localStorage.setItem(
          `${LOCAL_SETTINGS_PREFIX}${newOrgId}_theme`,
          JSON.stringify({ color_scheme: "cobalt", radius: 0.5, font_family: "inter" })
        );
      } catch {
        // ignore storage errors
      }
    }

    const now = new Date().toISOString();
    const updatedReq: StoreAccessRequest = {
      ...target,
      businessName: storeName,
      desiredSlug: brandSlug,
      desiredDomain: customDomain,
      ownerName,
      ownerEmail,
      ownerPhone,
      status: "approved",
      rejectionReason: "",
      reviewedAt: now,
      createdOrgId: newOrgId,
      updatedAt: now,
    };
    writeLocalRequests(list.map((r) => (r.id === input.requestId ? updatedReq : r)));
    return {
      request: updatedReq,
      storeOwner: created.storeOwner,
      attachedExisting: created.attachedExisting,
    };
  },

  async rejectRequest(requestId: string, reason = ""): Promise<StoreAccessRequest> {
    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
        body: { action: "reject_access_request", requestId, reason },
      });
      if (!fnErr && fnData?.ok && fnData.request) {
        notifyAccessRequestsChanged();
        return mapAccessRequestRow(fnData.request);
      }
      if (fnErr || fnData?.error) {
        const parsed = await parseFnError(fnErr, fnData);
        if (!parsed.unavailable) throw new Error(parsed.message);
      }

      const nowIso = new Date().toISOString();
      const { data: row, error: dbErr } = await supabase
        .from("store_access_requests" as any)
        .update({
          status: "rejected",
          rejection_reason: reason.trim(),
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", requestId)
        .select("*")
        .single();
      if (dbErr) throw new Error(dbErr.message);
      notifyAccessRequestsChanged();
      return mapAccessRequestRow(row);
    }

    const list = readLocalRequests();
    const target = list.find((r) => r.id === requestId);
    if (!target) throw new Error("Access request not found.");
    const now = new Date().toISOString();
    const updated: StoreAccessRequest = {
      ...target,
      status: "rejected",
      rejectionReason: reason.trim(),
      reviewedAt: now,
      updatedAt: now,
    };
    writeLocalRequests(list.map((r) => (r.id === requestId ? updated : r)));
    return updated;
  },
};
