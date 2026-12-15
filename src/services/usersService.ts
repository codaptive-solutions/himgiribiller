import {
  createEphemeralSupabaseClient,
  isSupabaseConfigured,
  supabase,
} from "@/integrations/supabase/client";
import type { OrgRole } from "@/hooks/useOrganization";
import { generateSafeUuid } from "@/lib/utils";
import type {
  CreateOrgUserInput,
  OrgUserRecord,
  UpdateOrgUserInput,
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
};
