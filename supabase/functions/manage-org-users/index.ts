import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const VALID_ROLES = new Set([
  "tool_owner",
  "store_owner",
  "admin",
  "manager",
  "accountant",
  "b2b_partner",
]);

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeSlugInput(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeDomainInput(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split(":")[0]
    .trim();
}

function normalizePhone(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim();
}

async function findAuthUserByEmail(adminClient: any, email: string) {
  let page = 1;
  const perPage = 200;
  while (page <= 20) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const users = data?.users || [];
    const match = users.find((u: any) => String(u.email || "").toLowerCase() === email);
    if (match) return match;
    if (users.length < perPage) break;
    page += 1;
  }
  return null;
}

async function buildMemberRecords(adminClient: any, orgId: string) {
  const { data: memberships, error: memErr } = await adminClient
    .from("organization_memberships")
    .select("*")
    .eq("org_id", orgId)
    .order("created_at", { ascending: true });

  if (memErr) throw new Error(memErr.message);
  if (!memberships || memberships.length === 0) return [];

  const userIds = memberships.map((m: any) => m.user_id);
  const { data: profiles } = await adminClient
    .from("profiles")
    .select("*")
    .in("user_id", userIds);

  const profileMap = new Map<string, any>();
  for (const p of profiles || []) {
    profileMap.set(p.user_id, p);
  }

  const authResults = await Promise.all(
    userIds.map((uid: string) =>
      adminClient.auth.admin.getUserById(uid).catch(() => ({ data: { user: null } }))
    )
  );
  const authMap = new Map<string, any>();
  for (const res of authResults) {
    const u = res?.data?.user;
    if (u?.id) authMap.set(u.id, u);
  }

  return memberships.map((m: any) => {
    const prof = profileMap.get(m.user_id);
    const authUser = authMap.get(m.user_id);
    const email = String(prof?.email || authUser?.email || "").trim();
    const metaName = authUser?.user_metadata?.full_name;
    const metaPhone = authUser?.user_metadata?.phone;
    const fullName = String(
      prof?.full_name || metaName || (email ? email.split("@")[0] : "Team User")
    ).trim();
    const phone = String(prof?.phone || metaPhone || authUser?.phone || "").trim();

    return {
      membershipId: m.id,
      userId: m.user_id,
      orgId: m.org_id,
      fullName,
      email,
      phone,
      role: m.role,
      isActive: Boolean(m.is_active),
      approvalStatus: prof?.approval_status || "approved",
      createdAt: m.created_at,
      lastSignInAt: authUser?.last_sign_in_at || null,
    };
  });
}

async function buildStoreOwnerDirectory(adminClient: any) {
  const { data: stores, error: storesErr } = await adminClient
    .from("organizations")
    .select("*")
    .order("created_at", { ascending: true });
  if (storesErr) throw new Error(storesErr.message);

  const { data: memberships, error: memErr } = await adminClient
    .from("organization_memberships")
    .select("*")
    .eq("role", "store_owner")
    .order("created_at", { ascending: true });
  if (memErr) throw new Error(memErr.message);

  const storeMap = new Map<string, any>();
  for (const s of stores || []) storeMap.set(s.id, s);

  const userIds = Array.from(new Set((memberships || []).map((m: any) => m.user_id)));
  const profileMap = new Map<string, any>();
  if (userIds.length > 0) {
    const { data: profiles } = await adminClient
      .from("profiles")
      .select("*")
      .in("user_id", userIds);
    for (const p of profiles || []) profileMap.set(p.user_id, p);
  }

  const authResults = await Promise.all(
    userIds.map((uid: string) =>
      adminClient.auth.admin.getUserById(uid).catch(() => ({ data: { user: null } }))
    )
  );
  const authMap = new Map<string, any>();
  for (const res of authResults) {
    const u = res?.data?.user;
    if (u?.id) authMap.set(u.id, u);
  }

  const storeOwners = (memberships || []).map((m: any) => {
    const store = storeMap.get(m.org_id);
    const prof = profileMap.get(m.user_id);
    const authUser = authMap.get(m.user_id);
    const email = String(prof?.email || authUser?.email || "").trim();
    const metaName = authUser?.user_metadata?.full_name;
    const metaPhone = authUser?.user_metadata?.phone;
    const fullName = String(
      prof?.full_name || metaName || (email ? email.split("@")[0] : "Store Owner")
    ).trim();
    const phone = String(prof?.phone || metaPhone || authUser?.phone || "").trim();

    return {
      membershipId: m.id,
      userId: m.user_id,
      orgId: m.org_id,
      storeName: store?.name || "Store",
      storeLegalName: store?.legal_name || "",
      storeGstin: store?.gstin || "",
      storePhone: store?.phone || "",
      brandSlug: store?.brand_slug || "",
      customDomain: store?.custom_domain || "",
      storeIsPrimarySeller: Boolean(store?.is_primary_seller),
      fullName,
      email,
      phone,
      role: "store_owner",
      isActive: Boolean(m.is_active),
      approvalStatus: prof?.approval_status || "approved",
      createdAt: m.created_at,
      lastSignInAt: authUser?.last_sign_in_at || null,
    };
  });

  return { stores: stores || [], storeOwners };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return json({ error: "Missing authorization token." }, 401);
    }

    const { data: authData, error: authErr } = await adminClient.auth.getUser(token);
    if (authErr || !authData?.user) {
      return json({ error: "Unauthorized session." }, 401);
    }
    const caller = authData.user;

    const body = await req.json();
    const action = String(body?.action || "").trim();
    const orgId = String(body?.orgId || "").trim();

    const { data: toolOwnerMembership } = await adminClient
      .from("organization_memberships")
      .select("id")
      .eq("user_id", caller.id)
      .eq("role", "tool_owner")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    const callerIsToolOwner = Boolean(toolOwnerMembership);

    // -------------------------------------------------------------------------
    // Platform-wide Tool Owner Actions (create & manage Stores + Store Owners)
    // -------------------------------------------------------------------------
    if (action === "list_store_owners") {
      if (!callerIsToolOwner) {
        return json({ error: "Only Tool Owners can view and manage all Store Owners." }, 403);
      }
      const directory = await buildStoreOwnerDirectory(adminClient);
      return json({ ok: true, ...directory });
    }

    if (action === "create_store_owner") {
      if (!callerIsToolOwner) {
        return json({ error: "Only a Tool Owner can create or assign Store Owners." }, 403);
      }

      const mode = String(body?.mode || (orgId ? "existing_store" : "new_store"));
      const ownerName = typeof body?.ownerName === "string" ? body.ownerName.trim() : "";
      const ownerEmail = normalizeEmail(body?.ownerEmail);
      const ownerPhone = normalizePhone(body?.ownerPhone);
      const ownerPassword = typeof body?.ownerPassword === "string" ? body.ownerPassword : "";

      if (!ownerName) return json({ error: "Store Owner full name is required." }, 400);
      if (!ownerEmail || !isValidEmail(ownerEmail)) {
        return json({ error: "Please enter a valid Store Owner email address." }, 400);
      }

      let targetOrgId = orgId;
      let targetStoreName = "";

      if (mode === "new_store") {
        const storeName = typeof body?.storeName === "string" ? body.storeName.trim() : "";
        if (!storeName) return json({ error: "Store / business name is required." }, 400);
        const gstin =
          typeof body?.storeGstin === "string" ? body.storeGstin.trim().toUpperCase() : "";
        const stateName =
          typeof body?.storeState === "string" && body.storeState.trim()
            ? body.storeState.trim()
            : "Uttar Pradesh";
        const stateCode =
          typeof body?.storeStateCode === "string" && body.storeStateCode.trim()
            ? body.storeStateCode.trim()
            : /^\d{2}/.test(gstin)
            ? gstin.slice(0, 2)
            : "09";

        const requestedSlug = normalizeSlugInput(body?.brandSlug) || normalizeSlugInput(storeName);
        const requestedDomain = normalizeDomainInput(body?.customDomain);

        if (requestedSlug) {
          const { data: dupSlug } = await adminClient
            .from("organizations")
            .select("id")
            .ilike("brand_slug", requestedSlug)
            .maybeSingle();
          if (dupSlug?.id) {
            return json({ error: `Store URL slug "/s/${requestedSlug}" is already in use.` }, 400);
          }
        }
        if (requestedDomain) {
          const { data: dupDomain } = await adminClient
            .from("organizations")
            .select("id")
            .ilike("custom_domain", requestedDomain)
            .maybeSingle();
          if (dupDomain?.id) {
            return json({ error: `Custom domain "${requestedDomain}" is already assigned to another store.` }, 400);
          }
        }

        const { data: createdOrg, error: orgCreateErr } = await adminClient
          .from("organizations")
          .insert({
            name: storeName,
            legal_name:
              (typeof body?.storeLegalName === "string" && body.storeLegalName.trim()) ||
              storeName,
            gstin,
            pan: gstin.length >= 12 ? gstin.slice(2, 12) : "",
            phone: normalizePhone(body?.storePhone) || ownerPhone,
            email: normalizeEmail(body?.storeEmail) || ownerEmail,
            address: typeof body?.storeAddress === "string" ? body.storeAddress.trim() : "",
            brand_slug: requestedSlug,
            custom_domain: requestedDomain,
            state: stateName,
            state_code: stateCode,
            business_type:
              (typeof body?.businessType === "string" && body.businessType.trim()) ||
              "Wholesale & Retail",
            is_primary_seller: Boolean(body?.isPrimarySeller),
            created_by: caller.id,
          })
          .select("id, name")
          .single();

        if (orgCreateErr || !createdOrg) {
          return json({ error: orgCreateErr?.message || "Failed to create store." }, 400);
        }
        targetOrgId = createdOrg.id;
        targetStoreName = createdOrg.name;
      } else {
        if (!targetOrgId) {
          return json({ error: "Please select an existing store." }, 400);
        }
        const { data: existingStore } = await adminClient
          .from("organizations")
          .select("id, name")
          .eq("id", targetOrgId)
          .maybeSingle();
        if (!existingStore) {
          return json({ error: "Selected store not found." }, 404);
        }
        targetStoreName = existingStore.name;
      }

      let authUser = await findAuthUserByEmail(adminClient, ownerEmail);
      let attachedExisting = false;
      if (!authUser) {
        if (ownerPassword.length < 6) {
          return json({ error: "Password must be at least 6 characters." }, 400);
        }
        const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
          email: ownerEmail,
          password: ownerPassword,
          email_confirm: true,
          user_metadata: {
            full_name: ownerName,
            phone: ownerPhone || null,
          },
        });
        if (createErr || !createdAuth?.user) {
          return json(
            { error: createErr?.message || "Failed to create Store Owner account." },
            400
          );
        }
        authUser = createdAuth.user;
      } else {
        attachedExisting = true;
      }

      await adminClient.from("profiles").upsert(
        {
          user_id: authUser.id,
          full_name: ownerName,
          phone: ownerPhone || null,
          email: ownerEmail,
          company_name: targetStoreName,
          approval_status: "approved",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

      const { error: memUpsertErr } = await adminClient
        .from("organization_memberships")
        .upsert(
          {
            user_id: authUser.id,
            org_id: targetOrgId,
            role: "store_owner",
            is_active: true,
            invited_by: caller.id,
          },
          { onConflict: "user_id,org_id" }
        );

      if (memUpsertErr) {
        return json({ error: memUpsertErr.message }, 400);
      }

      const directory = await buildStoreOwnerDirectory(adminClient);
      const createdRecord =
        directory.storeOwners.find(
          (so: any) => so.orgId === targetOrgId && so.userId === authUser.id
        ) || null;
      return json({
        ok: true,
        storeOwner: createdRecord,
        attachedExisting,
        stores: directory.stores,
      });
    }

    if (action === "update_store_owner") {
      if (!callerIsToolOwner) {
        return json({ error: "Only Tool Owners can modify Store Owners." }, 403);
      }
      const targetUserId = String(body?.userId || "").trim();
      if (!orgId || !targetUserId) {
        return json({ error: "orgId and userId are required." }, 400);
      }

      const { data: targetMem } = await adminClient
        .from("organization_memberships")
        .select("*")
        .eq("org_id", orgId)
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (!targetMem) {
        return json({ error: "Store Owner membership not found." }, 404);
      }

      if (body?.isActive !== undefined) {
        await adminClient
          .from("organization_memberships")
          .update({ is_active: Boolean(body.isActive) })
          .eq("id", targetMem.id);
      }

      const storePatch: Record<string, unknown> = {};
      if (typeof body?.storeName === "string" && body.storeName.trim()) {
        storePatch.name = body.storeName.trim();
      }
      if (typeof body?.storeGstin === "string") {
        storePatch.gstin = body.storeGstin.trim().toUpperCase();
      }
      if (body?.brandSlug !== undefined) {
        const cleanSlug = normalizeSlugInput(body.brandSlug);
        if (cleanSlug) {
          const { data: dupSlug } = await adminClient
            .from("organizations")
            .select("id")
            .ilike("brand_slug", cleanSlug)
            .neq("id", orgId)
            .maybeSingle();
          if (dupSlug?.id) {
            return json({ error: `Store URL slug "/s/${cleanSlug}" is already in use.` }, 400);
          }
        }
        storePatch.brand_slug = cleanSlug;
      }
      if (body?.customDomain !== undefined) {
        const cleanDomain = normalizeDomainInput(body.customDomain);
        if (cleanDomain) {
          const { data: dupDom } = await adminClient
            .from("organizations")
            .select("id")
            .ilike("custom_domain", cleanDomain)
            .neq("id", orgId)
            .maybeSingle();
          if (dupDom?.id) {
            return json({ error: `Custom domain "${cleanDomain}" is already assigned to another store.` }, 400);
          }
        }
        storePatch.custom_domain = cleanDomain;
      }
      if (Object.keys(storePatch).length > 0) {
        storePatch.updated_at = new Date().toISOString();
        await adminClient.from("organizations").update(storePatch).eq("id", orgId);
      }

      const ownerName = typeof body?.fullName === "string" ? body.fullName.trim() : undefined;
      const ownerPhone = typeof body?.phone === "string" ? body.phone.trim() : undefined;
      const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
      if (newPassword && newPassword.length < 6) {
        return json({ error: "New password must be at least 6 characters." }, 400);
      }

      if (ownerName !== undefined || ownerPhone !== undefined) {
        await adminClient.from("profiles").upsert(
          {
            user_id: targetUserId,
            ...(ownerName !== undefined ? { full_name: ownerName } : {}),
            ...(ownerPhone !== undefined ? { phone: ownerPhone || null } : {}),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );
      }

      if (newPassword || ownerName !== undefined || ownerPhone !== undefined) {
        const authPatch: Record<string, unknown> = {};
        if (newPassword) authPatch.password = newPassword;
        if (ownerName !== undefined || ownerPhone !== undefined) {
          authPatch.user_metadata = {
            ...(ownerName !== undefined ? { full_name: ownerName } : {}),
            ...(ownerPhone !== undefined ? { phone: ownerPhone || null } : {}),
          };
        }
        await adminClient.auth.admin.updateUserById(targetUserId, authPatch);
      }

      const directory = await buildStoreOwnerDirectory(adminClient);
      const updatedRecord =
        directory.storeOwners.find(
          (so: any) => so.orgId === orgId && so.userId === targetUserId
        ) || null;
      return json({ ok: true, storeOwner: updatedRecord, stores: directory.stores });
    }

    if (action === "remove_store_owner") {
      if (!callerIsToolOwner) {
        return json({ error: "Only Tool Owners can remove Store Owners." }, 403);
      }
      const targetUserId = String(body?.userId || "").trim();
      if (!orgId || !targetUserId) {
        return json({ error: "orgId and userId are required." }, 400);
      }
      if (targetUserId === caller.id) {
        return json({ error: "You cannot remove your own account." }, 400);
      }
      const { error: delErr } = await adminClient
        .from("organization_memberships")
        .delete()
        .eq("org_id", orgId)
        .eq("user_id", targetUserId);
      if (delErr) return json({ error: delErr.message }, 400);
      return json({ ok: true, removedUserId: targetUserId });
    }

    if (!orgId) {
      return json({ error: "orgId is required." }, 400);
    }

    const { data: callerMembership, error: callerMemErr } = await adminClient
      .from("organization_memberships")
      .select("id, role, is_active")
      .eq("org_id", orgId)
      .eq("user_id", caller.id)
      .eq("is_active", true)
      .maybeSingle();

    if ((callerMemErr || !callerMembership) && !callerIsToolOwner) {
      return json({ error: "You are not an active member of this organization." }, 403);
    }

    const callerRole = callerIsToolOwner
      ? "tool_owner"
      : String(callerMembership?.role || "");
    const canView = ["tool_owner", "store_owner", "admin", "manager"].includes(callerRole);
    const canManage = ["tool_owner", "store_owner", "admin"].includes(callerRole);

    if (action === "list") {
      if (!canView) {
        return json({ error: "Only owners, admins, or managers can view team users." }, 403);
      }
      const users = await buildMemberRecords(adminClient, orgId);
      return json({ ok: true, users });
    }

    if (!canManage) {
      return json({ error: "Only store owners or admins can add or modify users." }, 403);
    }

    const { data: orgRow } = await adminClient
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle();

    if (action === "create") {
      const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : "";
      const email = normalizeEmail(body?.email);
      const phone = normalizePhone(body?.phone);
      const password = typeof body?.password === "string" ? body.password : "";
      const role = String(body?.role || "accountant").trim();

      if (!fullName) {
        return json({ error: "Full name is required." }, 400);
      }
      if (!email || !isValidEmail(email)) {
        return json({ error: "Please enter a valid email address." }, 400);
      }
      if (!VALID_ROLES.has(role)) {
        return json({ error: "Invalid user role selected." }, 400);
      }
      if (role === "tool_owner" && callerRole !== "tool_owner") {
        return json({ error: "Only a Tool Owner can assign the Tool Owner role." }, 403);
      }
      if (role === "store_owner" && !["tool_owner", "store_owner"].includes(callerRole)) {
        return json({ error: "Only a Tool Owner or Store Owner can assign the Store Owner role." }, 403);
      }

      let authUser = await findAuthUserByEmail(adminClient, email);
      let attachedExisting = false;

      if (!authUser) {
        if (password.length < 6) {
          return json({ error: "Password must be at least 6 characters." }, 400);
        }
        const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            phone: phone || null,
          },
        });
        if (createErr || !createdAuth?.user) {
          return json({ error: createErr?.message || "Failed to create user account." }, 400);
        }
        authUser = createdAuth.user;
      } else {
        attachedExisting = true;
        const { data: existingMem } = await adminClient
          .from("organization_memberships")
          .select("id, is_active")
          .eq("org_id", orgId)
          .eq("user_id", authUser.id)
          .maybeSingle();

        if (existingMem?.is_active) {
          return json(
            { error: "A user with this email is already an active member of this organization." },
            400
          );
        }
      }

      const { data: existingProfile } = await adminClient
        .from("profiles")
        .select("*")
        .eq("user_id", authUser.id)
        .maybeSingle();

      await adminClient.from("profiles").upsert(
        {
          user_id: authUser.id,
          full_name: existingProfile?.full_name || fullName,
          phone: existingProfile?.phone || phone || null,
          email,
          company_name: existingProfile?.company_name || orgRow?.name || null,
          approval_status: existingProfile?.approval_status || "approved",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );

      const { error: memUpsertErr } = await adminClient
        .from("organization_memberships")
        .upsert(
          {
            user_id: authUser.id,
            org_id: orgId,
            role,
            is_active: true,
            invited_by: caller.id,
          },
          { onConflict: "user_id,org_id" }
        );

      if (memUpsertErr) {
        return json({ error: memUpsertErr.message }, 400);
      }

      const users = await buildMemberRecords(adminClient, orgId);
      const createdRecord = users.find((u: any) => u.userId === authUser.id) || null;
      return json({ ok: true, user: createdRecord, attachedExisting });
    }

    if (action === "update") {
      const targetUserId = String(body?.userId || "").trim();
      if (!targetUserId) {
        return json({ error: "userId is required." }, 400);
      }

      const { data: targetMem, error: targetErr } = await adminClient
        .from("organization_memberships")
        .select("*")
        .eq("org_id", orgId)
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (targetErr || !targetMem) {
        return json({ error: "Team member not found in this organization." }, 404);
      }

      const nextRole =
        body?.role !== undefined ? String(body.role).trim() : String(targetMem.role);
      const nextActive =
        body?.isActive !== undefined ? Boolean(body.isActive) : Boolean(targetMem.is_active);

      if (!VALID_ROLES.has(nextRole)) {
        return json({ error: "Invalid user role selected." }, 400);
      }
      if (
        (targetMem.role === "tool_owner" || nextRole === "tool_owner") &&
        callerRole !== "tool_owner"
      ) {
        return json({ error: "Only a Tool Owner can assign or modify the Tool Owner role." }, 403);
      }
      if (
        (targetMem.role === "store_owner" || nextRole === "store_owner") &&
        !["tool_owner", "store_owner"].includes(callerRole) &&
        nextRole !== targetMem.role
      ) {
        return json({ error: "Only a Tool Owner or Store Owner can assign or change Store Owner role." }, 403);
      }
      if (
        targetMem.role === "store_owner" &&
        !["tool_owner", "store_owner"].includes(callerRole) &&
        !nextActive
      ) {
        return json({ error: "Only a Tool Owner or Store Owner can deactivate a Store Owner." }, 403);
      }
      if (targetUserId === caller.id && !nextActive) {
        return json({ error: "You cannot deactivate your own active account." }, 400);
      }

      if (targetMem.role === "store_owner" && (nextRole !== "store_owner" || !nextActive)) {
        const { count: ownerCount } = await adminClient
          .from("organization_memberships")
          .select("id", { count: "exact", head: true })
          .eq("org_id", orgId)
          .eq("role", "store_owner")
          .eq("is_active", true);
        if ((ownerCount || 0) <= 1) {
          return json(
            { error: "At least one active Store Owner is required for the organization." },
            400
          );
        }
      }

      const { error: memUpdErr } = await adminClient
        .from("organization_memberships")
        .update({ role: nextRole, is_active: nextActive })
        .eq("id", targetMem.id);

      if (memUpdErr) {
        return json({ error: memUpdErr.message }, 400);
      }

      const fullName = typeof body?.fullName === "string" ? body.fullName.trim() : undefined;
      const phone = typeof body?.phone === "string" ? body.phone.trim() : undefined;
      const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

      if (newPassword && newPassword.length < 6) {
        return json({ error: "New password must be at least 6 characters." }, 400);
      }

      if (fullName !== undefined || phone !== undefined) {
        const { data: existingProf } = await adminClient
          .from("profiles")
          .select("*")
          .eq("user_id", targetUserId)
          .maybeSingle();

        await adminClient.from("profiles").upsert(
          {
            user_id: targetUserId,
            full_name: fullName !== undefined ? fullName : existingProf?.full_name || null,
            phone: phone !== undefined ? phone || null : existingProf?.phone || null,
            email: existingProf?.email || null,
            approval_status: existingProf?.approval_status || "approved",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );
      }

      if (newPassword || fullName !== undefined || phone !== undefined) {
        const authPatch: Record<string, unknown> = {};
        if (newPassword) authPatch.password = newPassword;
        if (fullName !== undefined || phone !== undefined) {
          authPatch.user_metadata = {
            ...(fullName !== undefined ? { full_name: fullName } : {}),
            ...(phone !== undefined ? { phone: phone || null } : {}),
          };
        }
        await adminClient.auth.admin.updateUserById(targetUserId, authPatch);
      }

      const users = await buildMemberRecords(adminClient, orgId);
      const updatedRecord = users.find((u: any) => u.userId === targetUserId) || null;
      return json({ ok: true, user: updatedRecord });
    }

    if (action === "remove") {
      const targetUserId = String(body?.userId || "").trim();
      if (!targetUserId) {
        return json({ error: "userId is required." }, 400);
      }
      if (targetUserId === caller.id) {
        return json({ error: "You cannot remove your own account from the organization." }, 400);
      }

      const { data: targetMem } = await adminClient
        .from("organization_memberships")
        .select("id, role, is_active")
        .eq("org_id", orgId)
        .eq("user_id", targetUserId)
        .maybeSingle();

      if (!targetMem) {
        return json({ error: "Team member not found." }, 404);
      }
      if (targetMem.role === "tool_owner" && callerRole !== "tool_owner") {
        return json({ error: "Only a Tool Owner can remove another Tool Owner." }, 403);
      }
      if (targetMem.role === "store_owner" && !["tool_owner", "store_owner"].includes(callerRole)) {
        return json({ error: "Only a Tool Owner or Store Owner can remove another Store Owner." }, 403);
      }
      if (targetMem.role === "store_owner" && targetMem.is_active) {
        const { count: ownerCount } = await adminClient
          .from("organization_memberships")
          .select("id", { count: "exact", head: true })
          .eq("org_id", orgId)
          .eq("role", "store_owner")
          .eq("is_active", true);
        if ((ownerCount || 0) <= 1) {
          return json(
            { error: "Cannot remove the sole active Store Owner of the organization." },
            400
          );
        }
      }

      const { error: delErr } = await adminClient
        .from("organization_memberships")
        .delete()
        .eq("id", targetMem.id);

      if (delErr) {
        return json({ error: delErr.message }, 400);
      }
      return json({ ok: true, removedUserId: targetUserId });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("manage-org-users error:", err);
    return json({ error: err instanceof Error ? err.message : "Internal server error" }, 500);
  }
});
