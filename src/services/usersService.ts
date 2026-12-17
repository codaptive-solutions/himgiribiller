import {
  createEphemeralSupabaseClient,
  isSupabaseConfigured,
  supabase,
} from "@/integrations/supabase/client";
import {
  getLocalOrgRegistry,
  saveLocalOrgRegistry,
  type OrgData,
  type OrgRole,
} from "@/hooks/useOrganization";
import {
  isHimgiriOrganization,
  isStoreLitreRateEnabled,
  isStoreStepRateEnabled,
  STORE_METADATA,
} from "@/config/brand";
import { generateSafeUuid } from "@/lib/utils";
import { normalizeCustomDomain, slugifyBrandSlug } from "@/utils/storeBrandUrl";
import type {
  CreateOrgUserInput,
  CreateStoreOwnerInput,
  OrgUserRecord,
  StoreOwnerRecord,
  UpdateOrgUserInput,
  UpdateStoreOwnerInput,
} from "@/types/users";

const LOCAL_USERS_PREFIX = "himgiri_biller_org_users_";

export interface ActorUserContext {
  userId?: string | null;
  email?: string | null;
  fullName?: string | null;
  phone?: string | null;
  role?: OrgRole | null;
  orgName?: string | null;
}

export interface CreateOrgUserResult {
  user: OrgUserRecord;
  attachedExisting?: boolean;
  pendingEmailConfirmation?: boolean;
}

function getLocalUsers(orgId: string): OrgUserRecord[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_USERS_PREFIX}${orgId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalUsers(orgId: string, users: OrgUserRecord[]) {
  try {
    localStorage.setItem(`${LOCAL_USERS_PREFIX}${orgId}`, JSON.stringify(users));
  } catch {
    // ignore storage quota errors
  }
}

export function notifyOrgUsersChanged(orgId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("himgiri_org_users_changed", { detail: { orgId } }));
  }
}

export function notifyStoreOwnersChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("himgiri_store_owners_changed"));
  }
}

export interface StoreOwnerDirectory {
  stores: OrgData[];
  storeOwners: StoreOwnerRecord[];
}

async function parseInvokeFailure(
  error: any,
  data: any
): Promise<{ unavailable: boolean; message: string }> {
  const ctx = error?.context;
  const status = typeof ctx?.status === "number" ? ctx.status : undefined;

  if (data && typeof data === "object" && typeof data.error === "string" && data.error.trim()) {
    return { unavailable: status === 404, message: data.error.trim() };
  }

  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.json();
      if (body && typeof body.error === "string" && body.error.trim()) {
        return { unavailable: status === 404, message: body.error.trim() };
      }
    } catch {
      // response body wasn't JSON
    }
  }

  const msg = String(error?.message || "");
  const name = String(error?.name || "");
  const unavailable =
    status === 404 ||
    name === "FunctionsFetchError" ||
    name === "FunctionsRelayError" ||
    /failed to send a request|fetch|network|404|not found/i.test(msg);

  return {
    unavailable,
    message: msg || "User management service request failed.",
  };
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function seedLocalUsersIfEmpty(orgId: string, actor?: ActorUserContext): OrgUserRecord[] {
  const existing = getLocalUsers(orgId);
  if (existing.length > 0 || !actor?.userId) return existing;

  const fallbackEmail = (actor.email || "").trim();
  const seeded: OrgUserRecord = {
    membershipId: `local-mem-${actor.userId}`,
    userId: actor.userId,
    orgId,
    fullName:
      (actor.fullName || "").trim() ||
      (fallbackEmail ? fallbackEmail.split("@")[0] : "Store Owner"),
    email: fallbackEmail,
    phone: (actor.phone || "").trim(),
    role: actor.role || "store_owner",
    isActive: true,
    approvalStatus: "approved",
    createdAt: new Date().toISOString(),
    isLocalOnly: true,
  };
  saveLocalUsers(orgId, [seeded]);
  return [seeded];
}

function mergeWithLocalFallback(orgId: string, remote: OrgUserRecord[]): OrgUserRecord[] {
  const local = getLocalUsers(orgId).filter((u) => u.isLocalOnly);
  if (local.length === 0) return remote;
  const seenIds = new Set(remote.map((r) => r.userId));
  const seenEmails = new Set(
    remote.map((r) => r.email.trim().toLowerCase()).filter(Boolean)
  );
  const extras = local.filter(
    (l) => !seenIds.has(l.userId) && (!l.email || !seenEmails.has(l.email.trim().toLowerCase()))
  );
  return [...remote, ...extras];
}

export const usersService = {
  async listUsers(orgId: string, actor?: ActorUserContext): Promise<OrgUserRecord[]> {
    if (!orgId) return [];

    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return seedLocalUsersIfEmpty(orgId, actor);
    }

    // 1. Primary: Edge Function with full Auth + Profile details
    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: { action: "list", orgId },
    });

    if (!fnErr && fnData?.ok && Array.isArray(fnData.users)) {
      return mergeWithLocalFallback(orgId, fnData.users as OrgUserRecord[]);
    }

    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) {
        throw new Error(parsed.message);
      }
    }

    // 2. Fallback RPC (from migration 010)
    const { data: rpcRows, error: rpcErr } = await supabase.rpc("get_org_team_members", {
      p_org_id: orgId,
    });
    if (!rpcErr && Array.isArray(rpcRows)) {
      const mapped: OrgUserRecord[] = rpcRows.map((row: any) => ({
        membershipId: row.membership_id,
        userId: row.user_id,
        orgId: row.org_id,
        fullName: row.full_name || "Team User",
        email: row.email || "",
        phone: row.phone || "",
        role: row.role as OrgRole,
        isActive: Boolean(row.is_active),
        approvalStatus: row.approval_status || "approved",
        createdAt: row.created_at,
        lastSignInAt: row.last_sign_in_at || null,
      }));
      return mergeWithLocalFallback(orgId, mapped);
    }

    // 3. Direct RLS fallback on organization_memberships + profiles
    const { data: memberships, error: memErr } = await supabase
      .from("organization_memberships")
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: true });

    if (memErr) {
      throw new Error(memErr.message);
    }

    const userIds = (memberships || []).map((m: any) => m.user_id);
    const profileMap = new Map<string, any>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("*")
        .in("user_id", userIds);
      for (const p of profiles || []) {
        profileMap.set(p.user_id, p);
      }
    }

    const mapped: OrgUserRecord[] = (memberships || []).map((m: any) => {
      const prof = profileMap.get(m.user_id);
      const isSelf = Boolean(actor?.userId && m.user_id === actor.userId);
      const email = String(prof?.email || (isSelf ? actor?.email : "") || "").trim();
      const fullName = String(
        prof?.full_name ||
          (isSelf ? actor?.fullName : "") ||
          (email ? email.split("@")[0] : `Member ${String(m.user_id).slice(0, 6)}`)
      ).trim();
      const phone = String(prof?.phone || (isSelf ? actor?.phone : "") || "").trim();
      return {
        membershipId: m.id,
        userId: m.user_id,
        orgId: m.org_id,
        fullName,
        email,
        phone,
        role: m.role as OrgRole,
        isActive: Boolean(m.is_active),
        approvalStatus: prof?.approval_status || "approved",
        createdAt: m.created_at,
      };
    });

    return mergeWithLocalFallback(orgId, mapped);
  },

  async createUser(
    orgId: string,
    input: CreateOrgUserInput,
    actor?: ActorUserContext
  ): Promise<CreateOrgUserResult> {
    if (!orgId) throw new Error("No active organization selected.");

    const fullName = input.fullName.trim();
    const email = normalizeEmail(input.email);
    const phone = (input.phone || "").trim();
    const password = input.password || "";
    const role = input.role;

    if (!fullName) throw new Error("Full name is required.");
    if (!email || !isValidEmail(email)) throw new Error("Please enter a valid email address.");
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");

    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const existing = seedLocalUsersIfEmpty(orgId, actor);
      if (existing.some((u) => u.email.toLowerCase() === email && u.isActive)) {
        throw new Error("A user with this email already exists in this organization.");
      }
      const created: OrgUserRecord = {
        membershipId: `local-mem-${generateSafeUuid()}`,
        userId: `local-user-${generateSafeUuid()}`,
        orgId,
        fullName,
        email,
        phone,
        role,
        isActive: true,
        approvalStatus: "approved",
        createdAt: new Date().toISOString(),
        isLocalOnly: true,
      };
      saveLocalUsers(orgId, [...existing, created]);
      notifyOrgUsersChanged(orgId);
      return { user: created };
    }

    // 1. Primary: Edge Function creates confirmed user + profile + membership
    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: {
        action: "create",
        orgId,
        fullName,
        email,
        phone,
        password,
        role,
      },
    });

    if (!fnErr && fnData?.ok && fnData.user) {
      notifyOrgUsersChanged(orgId);
      return {
        user: fnData.user as OrgUserRecord,
        attachedExisting: Boolean(fnData.attachedExisting),
      };
    }

    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) {
        throw new Error(parsed.message);
      }
    }

    // 2. Fallback when manage-org-users Edge Function is not yet deployed:
    // Use an isolated ephemeral client so the admin session is never overwritten.
    const ephemeral = createEphemeralSupabaseClient();
    const { data: signUpData, error: signUpErr } = await ephemeral.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          phone: phone || null,
        },
      },
    });

    if (signUpErr || !signUpData?.user) {
      throw new Error(
        signUpErr?.message ||
          "Could not create user. Deploy the manage-org-users Edge Function for full admin user provisioning."
      );
    }

    // Supabase returns an empty identities array when email already belongs to an existing account
    if (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0) {
      throw new Error(
        "An account with this email already exists. Deploy the manage-org-users Edge Function to attach existing users to this organization."
      );
    }

    const createdUserId = signUpData.user.id;
    const nowIso = new Date().toISOString();

    const { data: membershipRow, error: memErr } = await supabase
      .from("organization_memberships")
      .insert({
        user_id: createdUserId,
        org_id: orgId,
        role,
        is_active: true,
        invited_by: actor?.userId || null,
      })
      .select("*")
      .single();

    if (memErr) {
      throw new Error(memErr.message);
    }

    // Best-effort profile upsert (succeeds if auto-confirmed session or migration 010 policy exists)
    try {
      const profileWriter = signUpData.session ? ephemeral : supabase;
      await profileWriter.from("profiles").upsert(
        {
          user_id: createdUserId,
          full_name: fullName,
          phone: phone || null,
          email,
          company_name: actor?.orgName || null,
          approval_status: "approved",
          updated_at: nowIso,
        },
        { onConflict: "user_id" }
      );
    } catch {
      // ignore if profile insert requires user confirmation or migration 010
    }

    const pendingEmailConfirmation = !signUpData.session;
    const record: OrgUserRecord = {
      membershipId: membershipRow.id,
      userId: createdUserId,
      orgId,
      fullName,
      email,
      phone,
      role,
      isActive: true,
      approvalStatus: "approved",
      createdAt: membershipRow.created_at || nowIso,
      pendingEmailConfirmation,
    };

    notifyOrgUsersChanged(orgId);
    return { user: record, pendingEmailConfirmation };
  },

  async updateUser(
    orgId: string,
    userId: string,
    patch: UpdateOrgUserInput
  ): Promise<OrgUserRecord> {
    if (!orgId || !userId) throw new Error("Organization and user ID are required.");
    if (patch.newPassword && patch.newPassword.length < 6) {
      throw new Error("New password must be at least 6 characters.");
    }

    const localUsers = getLocalUsers(orgId);
    const localTarget = localUsers.find((u) => u.userId === userId && u.isLocalOnly);

    if (
      localTarget ||
      !isSupabaseConfigured ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      let updated: OrgUserRecord | null = null;
      const next = localUsers.map((u) => {
        if (u.userId !== userId) return u;
        updated = {
          ...u,
          ...(patch.role !== undefined ? { role: patch.role } : {}),
          ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
          ...(patch.fullName !== undefined ? { fullName: patch.fullName.trim() } : {}),
          ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
        };
        return updated;
      });
      if (!updated) throw new Error("User not found.");
      saveLocalUsers(orgId, next);
      notifyOrgUsersChanged(orgId);
      return updated;
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: {
        action: "update",
        orgId,
        userId,
        ...patch,
      },
    });

    if (!fnErr && fnData?.ok && fnData.user) {
      notifyOrgUsersChanged(orgId);
      return fnData.user as OrgUserRecord;
    }

    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) {
        throw new Error(parsed.message);
      }
    }

    if (patch.newPassword) {
      throw new Error(
        "Password reset requires the manage-org-users Edge Function to be deployed."
      );
    }

    const memPatch: Record<string, unknown> = {};
    if (patch.role !== undefined) memPatch.role = patch.role;
    if (patch.isActive !== undefined) memPatch.is_active = patch.isActive;

    if (Object.keys(memPatch).length > 0) {
      const { error: memErr } = await supabase
        .from("organization_memberships")
        .update(memPatch)
        .eq("org_id", orgId)
        .eq("user_id", userId);
      if (memErr) throw new Error(memErr.message);
    }

    if (patch.fullName !== undefined || patch.phone !== undefined) {
      const profPatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (patch.fullName !== undefined) profPatch.full_name = patch.fullName.trim();
      if (patch.phone !== undefined) profPatch.phone = patch.phone.trim() || null;
      try {
        await supabase.from("profiles").update(profPatch).eq("user_id", userId);
      } catch {
        // ignore if profile RLS restricts cross-user update
      }
    }

    notifyOrgUsersChanged(orgId);
    const refreshed = await this.listUsers(orgId);
    const found = refreshed.find((u) => u.userId === userId);
    if (!found) throw new Error("Updated user could not be reloaded.");
    return found;
  },

  async removeUser(orgId: string, userId: string): Promise<void> {
    if (!orgId || !userId) return;

    const localUsers = getLocalUsers(orgId);
    const localTarget = localUsers.find((u) => u.userId === userId && u.isLocalOnly);

    if (
      localTarget ||
      !isSupabaseConfigured ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      saveLocalUsers(
        orgId,
        localUsers.filter((u) => u.userId !== userId)
      );
      notifyOrgUsersChanged(orgId);
      return;
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: { action: "remove", orgId, userId },
    });

    if (!fnErr && fnData?.ok) {
      notifyOrgUsersChanged(orgId);
      return;
    }

    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) {
        throw new Error(parsed.message);
      }
    }

    const { error: delErr } = await supabase
      .from("organization_memberships")
      .delete()
      .eq("org_id", orgId)
      .eq("user_id", userId);

    if (delErr) {
      // If DELETE policy hasn't been applied yet, fall back to deactivating membership
      const { error: deactErr } = await supabase
        .from("organization_memberships")
        .update({ is_active: false })
        .eq("org_id", orgId)
        .eq("user_id", userId);
      if (deactErr) throw new Error(deactErr.message || delErr.message);
    }

    notifyOrgUsersChanged(orgId);
  },

  async listStoreOwners(actor?: ActorUserContext): Promise<StoreOwnerDirectory> {
    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const stores = getLocalOrgRegistry();
      const seenKeys = new Set<string>();
      const storeOwners: StoreOwnerRecord[] = [];
      for (const store of stores) {
        const users = getLocalUsers(store.id);
        for (const u of users) {
          if (u.role === "store_owner") {
            const k = `${store.id}:${u.userId}`;
            if (!seenKeys.has(k)) {
              seenKeys.add(k);
              storeOwners.push({
                membershipId: u.membershipId,
                userId: u.userId,
                orgId: store.id,
                storeName: store.name,
                storeLegalName: store.legal_name,
                storeGstin: store.gstin,
                storePhone: store.phone,
                brandSlug: store.brand_slug,
                customDomain: store.custom_domain,
                customDomainStatus: store.custom_domain_status,
                customDomainVerificationToken: store.custom_domain_verification_token,
                customDomainVerifiedAt: store.custom_domain_verified_at,
                customDomainDnsTarget: store.custom_domain_dns_target,
                customDomainLastError: store.custom_domain_last_error,
                storeIsPrimarySeller: store.is_primary_seller,
                storeEnableStepRate: isStoreStepRateEnabled(store),
                storeEnableLitreRate: isStoreLitreRateEnabled(store),
                fullName: u.fullName,
                email: u.email,
                phone: u.phone,
                role: "store_owner",
                isActive: u.isActive,
                approvalStatus: u.approvalStatus,
                createdAt: u.createdAt,
                lastSignInAt: u.lastSignInAt,
                isLocalOnly: u.isLocalOnly,
              });
            }
          }
        }
      }
      if (actor?.userId && actor.role === "store_owner" && stores[0]) {
        const firstStore = stores[0];
        const k = `${firstStore.id}:${actor.userId}`;
        if (!seenKeys.has(k)) {
          storeOwners.push({
            membershipId: `local-mem-${actor.userId}`,
            userId: actor.userId,
            orgId: firstStore.id,
            storeName: firstStore.name,
            storeLegalName: firstStore.legal_name,
            storeGstin: firstStore.gstin,
            storePhone: firstStore.phone,
            brandSlug: firstStore.brand_slug,
            customDomain: firstStore.custom_domain,
            customDomainStatus: firstStore.custom_domain_status,
            customDomainVerificationToken: firstStore.custom_domain_verification_token,
            customDomainVerifiedAt: firstStore.custom_domain_verified_at,
            customDomainDnsTarget: firstStore.custom_domain_dns_target,
            customDomainLastError: firstStore.custom_domain_last_error,
            storeIsPrimarySeller: firstStore.is_primary_seller,
            storeEnableStepRate: isStoreStepRateEnabled(firstStore),
            storeEnableLitreRate: isStoreLitreRateEnabled(firstStore),
            fullName: (actor.fullName || "").trim() || "Store Owner",
            email: (actor.email || "").trim(),
            phone: (actor.phone || "").trim(),
            role: "store_owner",
            isActive: true,
            approvalStatus: "approved",
            createdAt: new Date().toISOString(),
            isLocalOnly: true,
          });
        }
      }
      return { stores, storeOwners };
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: { action: "list_store_owners" },
    });
    if (!fnErr && fnData?.ok && Array.isArray(fnData.storeOwners)) {
      return {
        stores: (fnData.stores || []) as OrgData[],
        storeOwners: fnData.storeOwners as StoreOwnerRecord[],
      };
    }
    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) throw new Error(parsed.message);
    }

    // Fallback direct RLS query when migration 011 is applied
    const [{ data: stores, error: storeErr }, { data: memberships, error: memErr }] =
      await Promise.all([
        supabase.from("organizations").select("*").order("created_at", { ascending: true }),
        supabase
          .from("organization_memberships")
          .select("*")
          .eq("role", "store_owner")
          .order("created_at", { ascending: true }),
      ]);
    if (storeErr) throw new Error(storeErr.message);
    if (memErr) throw new Error(memErr.message);

    const storeMap = new Map<string, OrgData>();
    for (const s of (stores || []) as OrgData[]) storeMap.set(s.id, s);

    const userIds = Array.from(new Set((memberships || []).map((m: any) => m.user_id)));
    const profileMap = new Map<string, any>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabase.from("profiles").select("*").in("user_id", userIds);
      for (const p of profiles || []) profileMap.set(p.user_id, p);
    }

    const storeOwners: StoreOwnerRecord[] = (memberships || []).map((m: any) => {
      const st = storeMap.get(m.org_id);
      const prof = profileMap.get(m.user_id);
      const email = String(prof?.email || "").trim();
      return {
        membershipId: m.id,
        userId: m.user_id,
        orgId: m.org_id,
        storeName: st?.name || "Store",
        storeLegalName: st?.legal_name,
        storeGstin: st?.gstin,
        storePhone: st?.phone,
        brandSlug: st?.brand_slug,
        customDomain: st?.custom_domain,
        customDomainStatus: st?.custom_domain_status,
        customDomainVerificationToken: st?.custom_domain_verification_token,
        customDomainVerifiedAt: st?.custom_domain_verified_at,
        customDomainDnsTarget: st?.custom_domain_dns_target,
        customDomainLastError: st?.custom_domain_last_error,
        storeIsPrimarySeller: Boolean(st?.is_primary_seller),
        storeEnableStepRate: isStoreStepRateEnabled(st),
        storeEnableLitreRate: isStoreLitreRateEnabled(st),
        fullName: String(prof?.full_name || (email ? email.split("@")[0] : "Store Owner")).trim(),
        email,
        phone: String(prof?.phone || "").trim(),
        role: "store_owner",
        isActive: Boolean(m.is_active),
        approvalStatus: prof?.approval_status || "approved",
        createdAt: m.created_at,
      };
    });

    return { stores: (stores || []) as OrgData[], storeOwners };
  },

  async createStoreOwner(
    input: CreateStoreOwnerInput,
    actor?: ActorUserContext
  ): Promise<{ storeOwner: StoreOwnerRecord; attachedExisting?: boolean }> {
    const ownerName = input.ownerName.trim();
    const ownerEmail = normalizeEmail(input.ownerEmail);
    const ownerPhone = (input.ownerPhone || "").trim();
    const ownerPassword = input.ownerPassword || "";

    if (!ownerName) throw new Error("Store Owner full name is required.");
    if (!ownerEmail || !isValidEmail(ownerEmail)) {
      throw new Error("Please enter a valid Store Owner email address.");
    }
    if (input.mode === "new_store" && !(input.storeName || "").trim()) {
      throw new Error("Store / business name is required.");
    }
    if (input.mode === "existing_store" && !input.orgId) {
      throw new Error("Please select a target store.");
    }

    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      if (ownerPassword.length < 6) {
        throw new Error("Password must be at least 6 characters.");
      }

      const localStores = getLocalOrgRegistry();
      let targetStore: OrgData | undefined;
      if (input.mode === "new_store") {
        const cleanStoreName = (input.storeName || "").trim();
        const gstin = (input.storeGstin || "").trim().toUpperCase();
        const cleanSlug =
          slugifyBrandSlug(input.brandSlug) || slugifyBrandSlug(cleanStoreName);
        const cleanDomain = normalizeCustomDomain(input.customDomain);
        const isHimgiriStore = isHimgiriOrganization({
          name: cleanStoreName,
          legal_name: input.storeLegalName,
          gstin,
          brand_slug: cleanSlug,
        });
        if (
          cleanSlug &&
          localStores.some((s) => slugifyBrandSlug(s.brand_slug) === cleanSlug)
        ) {
          throw new Error(`Store URL slug "/s/${cleanSlug}" is already taken.`);
        }
        if (
          cleanDomain &&
          localStores.some((s) => normalizeCustomDomain(s.custom_domain) === cleanDomain)
        ) {
          throw new Error(`Custom domain "${cleanDomain}" is already assigned.`);
        }
        targetStore = {
          id: `local-org-${generateSafeUuid()}`,
          name: cleanStoreName,
          legal_name: (input.storeLegalName || "").trim() || cleanStoreName,
          gstin,
          pan: gstin.length >= 12 ? gstin.slice(2, 12) : "",
          phone: (input.storePhone || "").trim() || ownerPhone,
          email: (input.storeEmail || "").trim() || ownerEmail,
          address: (input.storeAddress || "").trim(),
          brand_slug: cleanSlug,
          custom_domain: cleanDomain,
          custom_domain_status: cleanDomain ? "pending_verification" : "unconfigured",
          custom_domain_verification_token: cleanDomain
            ? `hbv_${generateSafeUuid().replace(/-/g, "").slice(0, 20)}`
            : "",
          state: (input.storeState || "").trim() || STORE_METADATA.stateName,
          state_code:
            (input.storeStateCode || "").trim() ||
            (/^\d{2}/.test(gstin) ? gstin.slice(0, 2) : STORE_METADATA.stateCode),
          invoice_prefix: "INV",
          logo_url: "",
          tax_rate: STORE_METADATA.defaultGstRate,
          business_type: (input.businessType || "").trim() || "Wholesale & Retail",
          is_primary_seller: Boolean(input.isPrimarySeller && isHimgiriStore),
          enable_step_rate:
            typeof input.enableStepRate === "boolean"
              ? input.enableStepRate
              : isHimgiriStore,
          enable_litre_rate:
            typeof input.enableLitreRate === "boolean"
              ? input.enableLitreRate
              : isHimgiriStore,
        };
        saveLocalOrgRegistry([...localStores, targetStore]);
      } else {
        targetStore = localStores.find((s) => s.id === input.orgId);
        if (!targetStore) {
          targetStore = {
            id: input.orgId || `local-org-${generateSafeUuid()}`,
            name: (input.storeName || "").trim() || "Store Workspace",
            gstin: "",
            pan: "",
            phone: ownerPhone,
            email: ownerEmail,
            address: "",
            state: STORE_METADATA.stateName,
            state_code: STORE_METADATA.stateCode,
            invoice_prefix: "INV",
            logo_url: "",
            tax_rate: STORE_METADATA.defaultGstRate,
            business_type: "Wholesale & Retail",
            enable_step_rate:
              typeof input.enableStepRate === "boolean" ? input.enableStepRate : false,
            enable_litre_rate:
              typeof input.enableLitreRate === "boolean" ? input.enableLitreRate : false,
          };
          saveLocalOrgRegistry([...localStores, targetStore]);
        } else if (
          typeof input.enableStepRate === "boolean" ||
          typeof input.enableLitreRate === "boolean"
        ) {
          targetStore = {
            ...targetStore,
            ...(typeof input.enableStepRate === "boolean"
              ? { enable_step_rate: input.enableStepRate }
              : {}),
            ...(typeof input.enableLitreRate === "boolean"
              ? { enable_litre_rate: input.enableLitreRate }
              : {}),
          };
          saveLocalOrgRegistry(
            localStores.map((s) => (s.id === targetStore!.id ? targetStore! : s))
          );
        }
      }

      const existingUsers = getLocalUsers(targetStore.id);
      if (existingUsers.some((u) => u.email.toLowerCase() === ownerEmail && u.isActive)) {
        throw new Error("This email is already an active Store Owner or user for the selected store.");
      }

      const nowIso = new Date().toISOString();
      const userId = `local-user-${generateSafeUuid()}`;
      const membershipId = `local-mem-${generateSafeUuid()}`;

      saveLocalUsers(targetStore.id, [
        ...existingUsers,
        {
          membershipId,
          userId,
          orgId: targetStore.id,
          fullName: ownerName,
          email: ownerEmail,
          phone: ownerPhone,
          role: "store_owner",
          isActive: true,
          approvalStatus: "approved",
          createdAt: nowIso,
          isLocalOnly: true,
        },
      ]);

      const storeOwner: StoreOwnerRecord = {
        membershipId,
        userId,
        orgId: targetStore.id,
        storeName: targetStore.name,
        storeLegalName: targetStore.legal_name,
        storeGstin: targetStore.gstin,
        storePhone: targetStore.phone,
        brandSlug: targetStore.brand_slug,
        customDomain: targetStore.custom_domain,
        customDomainStatus: targetStore.custom_domain_status,
        customDomainVerificationToken: targetStore.custom_domain_verification_token,
        customDomainVerifiedAt: targetStore.custom_domain_verified_at,
        customDomainDnsTarget: targetStore.custom_domain_dns_target,
        customDomainLastError: targetStore.custom_domain_last_error,
        storeIsPrimarySeller: targetStore.is_primary_seller,
        storeEnableStepRate: isStoreStepRateEnabled(targetStore),
        storeEnableLitreRate: isStoreLitreRateEnabled(targetStore),
        fullName: ownerName,
        email: ownerEmail,
        phone: ownerPhone,
        role: "store_owner",
        isActive: true,
        approvalStatus: "approved",
        createdAt: nowIso,
        isLocalOnly: true,
      };
      notifyOrgUsersChanged(targetStore.id);
      notifyStoreOwnersChanged();
      return { storeOwner };
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: {
        action: "create_store_owner",
        ...input,
      },
    });
    if (!fnErr && fnData?.ok && fnData.storeOwner) {
      let resultOwner = fnData.storeOwner as StoreOwnerRecord;
      const needStepSync =
        typeof input.enableStepRate === "boolean" &&
        resultOwner.storeEnableStepRate !== input.enableStepRate;
      const needLitreSync =
        typeof input.enableLitreRate === "boolean" &&
        resultOwner.storeEnableLitreRate !== input.enableLitreRate;
      if (needStepSync || needLitreSync) {
        const { error: syncErr } = await supabase
          .from("organizations")
          .update({
            ...(typeof input.enableStepRate === "boolean"
              ? { enable_step_rate: input.enableStepRate }
              : {}),
            ...(typeof input.enableLitreRate === "boolean"
              ? { enable_litre_rate: input.enableLitreRate }
              : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("id", resultOwner.orgId);
        if (!syncErr) {
          resultOwner = {
            ...resultOwner,
            ...(typeof input.enableStepRate === "boolean"
              ? { storeEnableStepRate: input.enableStepRate }
              : {}),
            ...(typeof input.enableLitreRate === "boolean"
              ? { storeEnableLitreRate: input.enableLitreRate }
              : {}),
          };
        }
      }
      notifyOrgUsersChanged(resultOwner.orgId);
      notifyStoreOwnersChanged();
      return {
        storeOwner: resultOwner,
        attachedExisting: Boolean(fnData.attachedExisting),
      };
    }
    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) throw new Error(parsed.message);
    }

    // Fallback without Edge Function
    if (ownerPassword.length < 6) {
      throw new Error("Password must be at least 6 characters.");
    }

    let targetOrgId = input.orgId || "";
    let targetStoreName = input.storeName?.trim() || "Store";
    if (input.mode === "new_store") {
      const gstin = (input.storeGstin || "").trim().toUpperCase();
      const cleanSlug =
        slugifyBrandSlug(input.brandSlug) || slugifyBrandSlug(targetStoreName);
      const cleanDomain = normalizeCustomDomain(input.customDomain);
      const isHimgiriStore = isHimgiriOrganization({
        name: targetStoreName,
        legal_name: input.storeLegalName,
        gstin,
        brand_slug: cleanSlug,
      });
      const { data: createdOrg, error: orgErr } = await supabase
        .from("organizations")
        .insert({
          name: targetStoreName,
          legal_name: input.storeLegalName?.trim() || targetStoreName,
          gstin,
          pan: gstin.length >= 12 ? gstin.slice(2, 12) : "",
          phone: (input.storePhone || "").trim() || ownerPhone,
          email: (input.storeEmail || "").trim() || ownerEmail,
          address: (input.storeAddress || "").trim(),
          brand_slug: cleanSlug,
          custom_domain: cleanDomain,
          custom_domain_status: cleanDomain ? "pending_verification" : "unconfigured",
          custom_domain_verification_token: cleanDomain
            ? `hbv_${generateSafeUuid().replace(/-/g, "").slice(0, 20)}`
            : "",
          state: (input.storeState || "").trim() || STORE_METADATA.stateName,
          state_code:
            (input.storeStateCode || "").trim() ||
            (/^\d{2}/.test(gstin) ? gstin.slice(0, 2) : STORE_METADATA.stateCode),
          business_type: (input.businessType || "").trim() || "Wholesale & Retail",
          is_primary_seller: Boolean(input.isPrimarySeller && isHimgiriStore),
          enable_step_rate:
            typeof input.enableStepRate === "boolean" ? input.enableStepRate : isHimgiriStore,
          enable_litre_rate:
            typeof input.enableLitreRate === "boolean" ? input.enableLitreRate : isHimgiriStore,
          created_by: actor?.userId || null,
        })
        .select("*")
        .single();
      if (orgErr || !createdOrg) {
        throw new Error(orgErr?.message || "Failed to create store organization.");
      }
      targetOrgId = createdOrg.id;
      targetStoreName = createdOrg.name;
    } else if (
      targetOrgId &&
      (typeof input.enableStepRate === "boolean" || typeof input.enableLitreRate === "boolean")
    ) {
      await supabase
        .from("organizations")
        .update({
          ...(typeof input.enableStepRate === "boolean"
            ? { enable_step_rate: input.enableStepRate }
            : {}),
          ...(typeof input.enableLitreRate === "boolean"
            ? { enable_litre_rate: input.enableLitreRate }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetOrgId);
    }

    const userRes = await this.createUser(
      targetOrgId,
      {
        fullName: ownerName,
        email: ownerEmail,
        phone: ownerPhone,
        password: ownerPassword,
        role: "store_owner",
      },
      { ...actor, orgName: targetStoreName }
    );

    const storeOwner: StoreOwnerRecord = {
      membershipId: userRes.user.membershipId,
      userId: userRes.user.userId,
      orgId: targetOrgId,
      storeName: targetStoreName,
      storeGstin: input.storeGstin?.trim().toUpperCase(),
      storeEnableStepRate:
        typeof input.enableStepRate === "boolean"
          ? input.enableStepRate
          : isHimgiriOrganization({ name: targetStoreName, gstin: input.storeGstin }),
      storeEnableLitreRate:
        typeof input.enableLitreRate === "boolean"
          ? input.enableLitreRate
          : isHimgiriOrganization({ name: targetStoreName, gstin: input.storeGstin }),
      fullName: userRes.user.fullName,
      email: userRes.user.email,
      phone: userRes.user.phone,
      role: "store_owner",
      isActive: true,
      approvalStatus: "approved",
      createdAt: userRes.user.createdAt,
    };
    notifyStoreOwnersChanged();
    return { storeOwner, attachedExisting: userRes.attachedExisting };
  },

  async updateStoreOwner(
    orgId: string,
    userId: string,
    patch: UpdateStoreOwnerInput
  ): Promise<StoreOwnerRecord> {
    const localUsers = getLocalUsers(orgId);
    const localTarget = localUsers.find((u) => u.userId === userId && u.isLocalOnly);

    if (
      localTarget ||
      !isSupabaseConfigured ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      const updatedUser = await this.updateUser(orgId, userId, {
        fullName: patch.fullName,
        phone: patch.phone,
        isActive: patch.isActive,
        newPassword: patch.newPassword,
      });
      const stores = getLocalOrgRegistry();
      let matchedStore = stores.find((s) => s.id === orgId);
      if (
        matchedStore &&
        (patch.storeName !== undefined ||
          patch.storeGstin !== undefined ||
          patch.brandSlug !== undefined ||
          patch.customDomain !== undefined ||
          typeof patch.enableStepRate === "boolean" ||
          typeof patch.enableLitreRate === "boolean")
      ) {
        const nextStores = stores.map((s) =>
          s.id === orgId
            ? {
                ...s,
                ...(patch.storeName !== undefined ? { name: patch.storeName.trim() } : {}),
                ...(patch.storeGstin !== undefined
                  ? { gstin: patch.storeGstin.trim().toUpperCase() }
                  : {}),
                ...(patch.brandSlug !== undefined
                  ? { brand_slug: slugifyBrandSlug(patch.brandSlug) }
                  : {}),
                ...(patch.customDomain !== undefined
                  ? { custom_domain: normalizeCustomDomain(patch.customDomain) }
                  : {}),
                ...(typeof patch.enableStepRate === "boolean"
                  ? { enable_step_rate: patch.enableStepRate }
                  : {}),
                ...(typeof patch.enableLitreRate === "boolean"
                  ? { enable_litre_rate: patch.enableLitreRate }
                  : {}),
              }
            : s
        );
        saveLocalOrgRegistry(nextStores);
        matchedStore = nextStores.find((s) => s.id === orgId);
      }
      notifyStoreOwnersChanged();
      return {
        membershipId: updatedUser.membershipId,
        userId: updatedUser.userId,
        orgId,
        storeName: matchedStore?.name || "Store",
        storeGstin: matchedStore?.gstin,
        brandSlug: matchedStore?.brand_slug,
        customDomain: matchedStore?.custom_domain,
        customDomainStatus: matchedStore?.custom_domain_status,
        customDomainVerificationToken: matchedStore?.custom_domain_verification_token,
        customDomainVerifiedAt: matchedStore?.custom_domain_verified_at,
        customDomainDnsTarget: matchedStore?.custom_domain_dns_target,
        customDomainLastError: matchedStore?.custom_domain_last_error,
        storeIsPrimarySeller: Boolean(matchedStore?.is_primary_seller),
        storeEnableStepRate: isStoreStepRateEnabled(matchedStore),
        storeEnableLitreRate: isStoreLitreRateEnabled(matchedStore),
        fullName: updatedUser.fullName,
        email: updatedUser.email,
        phone: updatedUser.phone,
        role: "store_owner",
        isActive: updatedUser.isActive,
        approvalStatus: updatedUser.approvalStatus,
        createdAt: updatedUser.createdAt,
        isLocalOnly: updatedUser.isLocalOnly,
      };
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: {
        action: "update_store_owner",
        orgId,
        userId,
        ...patch,
      },
    });
    if (!fnErr && fnData?.ok && fnData.storeOwner) {
      let resultOwner = fnData.storeOwner as StoreOwnerRecord;
      const needStepSync =
        typeof patch.enableStepRate === "boolean" &&
        resultOwner.storeEnableStepRate !== patch.enableStepRate;
      const needLitreSync =
        typeof patch.enableLitreRate === "boolean" &&
        resultOwner.storeEnableLitreRate !== patch.enableLitreRate;
      if (needStepSync || needLitreSync) {
        const { error: syncErr } = await supabase
          .from("organizations")
          .update({
            ...(typeof patch.enableStepRate === "boolean"
              ? { enable_step_rate: patch.enableStepRate }
              : {}),
            ...(typeof patch.enableLitreRate === "boolean"
              ? { enable_litre_rate: patch.enableLitreRate }
              : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("id", orgId);
        if (!syncErr) {
          resultOwner = {
            ...resultOwner,
            ...(typeof patch.enableStepRate === "boolean"
              ? { storeEnableStepRate: patch.enableStepRate }
              : {}),
            ...(typeof patch.enableLitreRate === "boolean"
              ? { storeEnableLitreRate: patch.enableLitreRate }
              : {}),
          };
        }
      }
      notifyOrgUsersChanged(orgId);
      notifyStoreOwnersChanged();
      return resultOwner;
    }
    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) throw new Error(parsed.message);
    }

    await this.updateUser(orgId, userId, {
      fullName: patch.fullName,
      phone: patch.phone,
      isActive: patch.isActive,
      newPassword: patch.newPassword,
    });
    if (
      patch.storeName !== undefined ||
      patch.storeGstin !== undefined ||
      patch.brandSlug !== undefined ||
      patch.customDomain !== undefined ||
      typeof patch.enableStepRate === "boolean" ||
      typeof patch.enableLitreRate === "boolean"
    ) {
      await supabase
        .from("organizations")
        .update({
          ...(patch.storeName !== undefined ? { name: patch.storeName.trim() } : {}),
          ...(patch.storeGstin !== undefined
            ? { gstin: patch.storeGstin.trim().toUpperCase() }
            : {}),
          ...(patch.brandSlug !== undefined
            ? { brand_slug: slugifyBrandSlug(patch.brandSlug) }
            : {}),
          ...(patch.customDomain !== undefined
            ? { custom_domain: normalizeCustomDomain(patch.customDomain) }
            : {}),
          ...(typeof patch.enableStepRate === "boolean"
            ? { enable_step_rate: patch.enableStepRate }
            : {}),
          ...(typeof patch.enableLitreRate === "boolean"
            ? { enable_litre_rate: patch.enableLitreRate }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", orgId);
    }
    notifyStoreOwnersChanged();
    const refreshed = await this.listStoreOwners();
    const found = refreshed.storeOwners.find(
      (so) => so.orgId === orgId && so.userId === userId
    );
    if (!found) throw new Error("Store Owner could not be reloaded.");
    return found;
  },

  async updateStorePricingToggles(
    orgId: string,
    patch: { enableStepRate?: boolean; enableLitreRate?: boolean }
  ): Promise<{ stores: OrgData[]; storeOwners: StoreOwnerRecord[] }> {
    if (!orgId) throw new Error("Store organization is required.");
    const hasStep = typeof patch.enableStepRate === "boolean";
    const hasLitre = typeof patch.enableLitreRate === "boolean";
    if (!hasStep && !hasLitre) {
      throw new Error("No pricing toggle change provided.");
    }

    const localStores = getLocalOrgRegistry();
    const localUpdated = localStores.some((s) => s.id === orgId)
      ? localStores.map((s) =>
          s.id === orgId
            ? {
                ...s,
                ...(hasStep ? { enable_step_rate: patch.enableStepRate } : {}),
                ...(hasLitre ? { enable_litre_rate: patch.enableLitreRate } : {}),
              }
            : s
        )
      : localStores;

    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      saveLocalOrgRegistry(localUpdated);
      notifyStoreOwnersChanged();
      return this.listStoreOwners();
    }

    const { data: rlsUpdated, error: dbErr } = await supabase
      .from("organizations")
      .update({
        ...(hasStep ? { enable_step_rate: patch.enableStepRate } : {}),
        ...(hasLitre ? { enable_litre_rate: patch.enableLitreRate } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", orgId)
      .select("id")
      .maybeSingle();
    if (!dbErr && rlsUpdated?.id) {
      if (localUpdated !== localStores) {
        saveLocalOrgRegistry(localUpdated);
      }
      notifyStoreOwnersChanged();
      return this.listStoreOwners();
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: {
        action: "update_store_pricing_toggles",
        orgId,
        ...(hasStep ? { enableStepRate: patch.enableStepRate } : {}),
        ...(hasLitre ? { enableLitreRate: patch.enableLitreRate } : {}),
      },
    });
    if (!fnErr && fnData?.ok && Array.isArray(fnData.storeOwners)) {
      if (localUpdated !== localStores) {
        saveLocalOrgRegistry(localUpdated);
      }
      notifyStoreOwnersChanged();
      return {
        stores: (fnData.stores || []) as OrgData[],
        storeOwners: fnData.storeOwners as StoreOwnerRecord[],
      };
    }
    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      throw new Error(dbErr?.message || parsed.message);
    }
    if (dbErr) throw new Error(dbErr.message);

    if (localUpdated !== localStores) {
      saveLocalOrgRegistry(localUpdated);
    }
    notifyStoreOwnersChanged();
    return this.listStoreOwners();
  },

  async removeStoreOwner(orgId: string, userId: string): Promise<void> {
    if (!orgId || !userId) return;
    const localUsers = getLocalUsers(orgId);
    const localTarget = localUsers.find((u) => u.userId === userId && u.isLocalOnly);

    if (
      localTarget ||
      !isSupabaseConfigured ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      await this.removeUser(orgId, userId);
      notifyStoreOwnersChanged();
      return;
    }

    const { data: fnData, error: fnErr } = await supabase.functions.invoke("manage-org-users", {
      body: { action: "remove_store_owner", orgId, userId },
    });
    if (!fnErr && fnData?.ok) {
      notifyOrgUsersChanged(orgId);
      notifyStoreOwnersChanged();
      return;
    }
    if (fnErr || fnData?.error) {
      const parsed = await parseInvokeFailure(fnErr, fnData);
      if (!parsed.unavailable) throw new Error(parsed.message);
    }

    await this.removeUser(orgId, userId);
    notifyStoreOwnersChanged();
  },
};
