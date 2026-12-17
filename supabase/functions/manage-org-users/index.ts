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
      customDomainStatus: store?.custom_domain_status || (store?.custom_domain ? "pending_verification" : "unconfigured"),
      customDomainVerificationToken: store?.custom_domain_verification_token || "",
      customDomainVerifiedAt: store?.custom_domain_verified_at || null,
      customDomainDnsTarget: store?.custom_domain_dns_target || "",
      customDomainLastError: store?.custom_domain_last_error || "",
      storeIsPrimarySeller: Boolean(store?.is_primary_seller),
      storeEnableStepRate:
        typeof store?.enable_step_rate === "boolean"
          ? store.enable_step_rate
          : Boolean(store?.is_primary_seller),
      storeEnableLitreRate:
        typeof store?.enable_litre_rate === "boolean"
          ? store.enable_litre_rate
          : Boolean(store?.is_primary_seller),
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

const PLATFORM_RESERVED_HOSTS = new Set([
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
]);

function mapAccessRequestRow(row: any) {
  return {
    id: String(row.id),
    ownerName: String(row.owner_name || ""),
    ownerEmail: String(row.owner_email || ""),
    ownerPhone: String(row.owner_phone || ""),
    businessName: String(row.business_name || ""),
    businessType: String(row.business_type || ""),
    gstin: String(row.gstin || ""),
    city: String(row.city || ""),
    state: String(row.state || ""),
    stateCode: String(row.state_code || ""),
    address: String(row.address || ""),
    desiredSlug: String(row.desired_slug || ""),
    desiredDomain: String(row.desired_domain || ""),
    notes: String(row.notes || ""),
    status: String(row.status || "pending"),
    rejectionReason: String(row.rejection_reason || ""),
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    createdOrgId: row.created_org_id || null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

async function provisionStoreAndOwner(
  adminClient: any,
  callerId: string,
  params: {
    mode: string;
    orgId?: string;
    storeName?: string;
    storeLegalName?: string;
    storeGstin?: string;
    storePhone?: string;
    storeEmail?: string;
    storeAddress?: string;
    storeState?: string;
    storeStateCode?: string;
    businessType?: string;
    brandSlug?: string;
    customDomain?: string;
    isPrimarySeller?: boolean;
    enableStepRate?: boolean;
    enableLitreRate?: boolean;
    ownerName: string;
    ownerEmail: string;
    ownerPhone: string;
    ownerPassword: string;
    seedInitialBranding?: boolean;
  }
) {
  if (!params.ownerName) {
    return { status: 400, error: "Store Owner full name is required." };
  }
  if (!params.ownerEmail || !isValidEmail(params.ownerEmail)) {
    return { status: 400, error: "Please enter a valid Store Owner email address." };
  }

  let targetOrgId = String(params.orgId || "").trim();
  let targetStoreName = "";

  if (params.mode === "new_store") {
    const storeName = String(params.storeName || "").trim();
    if (!storeName) return { status: 400, error: "Store / business name is required." };
    const gstin = String(params.storeGstin || "").trim().toUpperCase();
    const stateName = String(params.storeState || "").trim() || "Uttar Pradesh";
    const stateCode =
      String(params.storeStateCode || "").trim() || (/^\d{2}/.test(gstin) ? gstin.slice(0, 2) : "09");

    const requestedSlug = normalizeSlugInput(params.brandSlug) || normalizeSlugInput(storeName);
    const requestedDomain = normalizeDomainInput(params.customDomain);

    if (requestedDomain && PLATFORM_RESERVED_HOSTS.has(requestedDomain)) {
      return {
        status: 400,
        error: `Domain "${requestedDomain}" is reserved for the CredSmart Platform Admin Portal.`,
      };
    }

    const isHimgiriStore =
      gstin === "09HFHPB4839F1ZB" ||
      storeName.toLowerCase().includes("himgiri") ||
      requestedSlug === "himgiri" ||
      requestedSlug === "himgiri-ladders";

    if (requestedDomain === "himgiribiller-ochre.vercel.app" && !isHimgiriStore) {
      return {
        status: 400,
        error: `"himgiribiller-ochre.vercel.app" is reserved exclusively for the Himgiri Store.`,
      };
    }

    if (requestedSlug) {
      const { data: dupSlug } = await adminClient
        .from("organizations")
        .select("id")
        .ilike("brand_slug", requestedSlug)
        .maybeSingle();
      if (dupSlug?.id) {
        return { status: 400, error: `Store URL slug "/s/${requestedSlug}" is already in use.` };
      }
    }
    if (requestedDomain) {
      const { data: dupDomain } = await adminClient
        .from("organizations")
        .select("id")
        .ilike("custom_domain", requestedDomain)
        .maybeSingle();
      if (dupDomain?.id) {
        return {
          status: 400,
          error: `Custom domain "${requestedDomain}" is already assigned to another store.`,
        };
      }
    }

    const { data: createdOrg, error: orgCreateErr } = await adminClient
      .from("organizations")
      .insert({
        name: storeName,
        legal_name: String(params.storeLegalName || "").trim() || storeName,
        gstin,
        pan: gstin.length >= 12 ? gstin.slice(2, 12) : "",
        phone: normalizePhone(params.storePhone) || params.ownerPhone,
        email: normalizeEmail(params.storeEmail) || params.ownerEmail,
        address: String(params.storeAddress || "").trim(),
        brand_slug: requestedSlug,
        custom_domain: requestedDomain,
        custom_domain_status: requestedDomain ? "pending_verification" : "unconfigured",
        custom_domain_verification_token: requestedDomain
          ? `hbv_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
          : "",
        state: stateName,
        state_code: stateCode,
        business_type: String(params.businessType || "").trim() || "Wholesale & Retail",
        is_primary_seller: Boolean(params.isPrimarySeller && isHimgiriStore),
        enable_step_rate:
          typeof params.enableStepRate === "boolean"
            ? params.enableStepRate
            : isHimgiriStore,
        enable_litre_rate:
          typeof params.enableLitreRate === "boolean"
            ? params.enableLitreRate
            : isHimgiriStore,
        created_by: callerId,
      })
      .select("id, name")
      .single();

    if (orgCreateErr || !createdOrg) {
      return { status: 400, error: orgCreateErr?.message || "Failed to create store." };
    }
    targetOrgId = createdOrg.id;
    targetStoreName = createdOrg.name;

    if (requestedDomain) {
      const vercelToken = Deno.env.get("VERCEL_API_TOKEN") || "";
      const vercelProjectId = Deno.env.get("VERCEL_PROJECT_ID") || "";
      const explicitTeamId = Deno.env.get("VERCEL_TEAM_ID") || "";
      if (vercelToken && vercelProjectId) {
        let resolvedTeamId = explicitTeamId;
        if (!resolvedTeamId) {
          const direct = await fetch(
            `https://api.vercel.com/v9/projects/${encodeURIComponent(vercelProjectId)}`,
            { headers: { Authorization: `Bearer ${vercelToken}` } }
          ).catch(() => null);
          if (!direct?.ok) {
            const tResp = await fetch("https://api.vercel.com/v2/teams", {
              headers: { Authorization: `Bearer ${vercelToken}` },
            }).catch(() => null);
            const tJson = tResp?.ok ? await tResp.json().catch(() => ({})) : {};
            const teams = Array.isArray(tJson?.teams) ? tJson.teams : [];
            for (const t of teams) {
              const tid = String(t?.id || "").trim();
              if (!tid) continue;
              const p = await fetch(
                `https://api.vercel.com/v9/projects/${encodeURIComponent(vercelProjectId)}?teamId=${encodeURIComponent(tid)}`,
                { headers: { Authorization: `Bearer ${vercelToken}` } }
              ).catch(() => null);
              if (p?.ok) {
                resolvedTeamId = tid;
                break;
              }
            }
          }
        }
        const teamParam = resolvedTeamId ? `?teamId=${encodeURIComponent(resolvedTeamId)}` : "";
        await fetch(
          `https://api.vercel.com/v10/projects/${encodeURIComponent(vercelProjectId)}/domains${teamParam}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${vercelToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ name: requestedDomain }),
          }
        ).catch(() => null);
      }
    }

    if (params.seedInitialBranding && !isHimgiriStore) {
      const words = storeName.split(/\s+/).filter(Boolean);
      const monogram =
        words.length >= 2
          ? `${words[0][0] || ""}${words[1][0] || ""}`.toUpperCase()
          : storeName.slice(0, 2).toUpperCase();
      await adminClient.from("store_settings").upsert(
        [
          {
            org_id: targetOrgId,
            setting_key: "branding",
            setting_value: {
              store_name: storeName,
              legal_name: String(params.storeLegalName || "").trim() || storeName,
              logo_url: "",
              favicon_url: "",
              tagline: String(params.businessType || "").trim(),
              badge_text: "Portal",
              monogram,
              use_monogram_when_no_logo: true,
              show_badge: true,
              show_tagline: Boolean(String(params.businessType || "").trim()),
              document_title: `${storeName} — GST Invoicing & Operations`,
              auth_heading: `${storeName} Workspace`,
              auth_subheading: `Sign in to your ${storeName} billing workspace.`,
              whatsapp_footer: "",
              support_email: params.ownerEmail,
              support_phone: params.ownerPhone,
              website: requestedDomain ? `https://${requestedDomain}` : "",
              is_custom_scratch: false,
            },
            updated_at: new Date().toISOString(),
          },
          {
            org_id: targetOrgId,
            setting_key: "theme",
            setting_value: {
              color_scheme: "cobalt",
              radius: 0.5,
              font_family: "inter",
            },
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: "org_id,setting_key" }
      );
    }
  } else {
    if (!targetOrgId) {
      return { status: 400, error: "Please select an existing store." };
    }
    const { data: existingStore } = await adminClient
      .from("organizations")
      .select("id, name")
      .eq("id", targetOrgId)
      .maybeSingle();
    if (!existingStore) {
      return { status: 404, error: "Selected store not found." };
    }
    targetStoreName = existingStore.name;
    const togglePatch: Record<string, unknown> = {};
    if (typeof params.enableStepRate === "boolean") {
      togglePatch.enable_step_rate = params.enableStepRate;
    }
    if (typeof params.enableLitreRate === "boolean") {
      togglePatch.enable_litre_rate = params.enableLitreRate;
    }
    if (Object.keys(togglePatch).length > 0) {
      togglePatch.updated_at = new Date().toISOString();
      const { error: toggleErr } = await adminClient
        .from("organizations")
        .update(togglePatch)
        .eq("id", targetOrgId);
      if (toggleErr) return { status: 400, error: toggleErr.message };
    }
  }

  let authUser = await findAuthUserByEmail(adminClient, params.ownerEmail);
  let attachedExisting = false;
  if (!authUser) {
    if (params.ownerPassword.length < 6) {
      return { status: 400, error: "Password must be at least 6 characters." };
    }
    const { data: createdAuth, error: createErr } = await adminClient.auth.admin.createUser({
      email: params.ownerEmail,
      password: params.ownerPassword,
      email_confirm: true,
      user_metadata: {
        full_name: params.ownerName,
        phone: params.ownerPhone || null,
      },
    });
    if (createErr || !createdAuth?.user) {
      return { status: 400, error: createErr?.message || "Failed to create Store Owner account." };
    }
    authUser = createdAuth.user;
  } else {
    attachedExisting = true;
  }

  await adminClient.from("profiles").upsert(
    {
      user_id: authUser.id,
      full_name: params.ownerName,
      phone: params.ownerPhone || null,
      email: params.ownerEmail,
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
        invited_by: callerId,
      },
      { onConflict: "user_id,org_id" }
    );

  if (memUpsertErr) {
    return { status: 400, error: memUpsertErr.message };
  }

  const directory = await buildStoreOwnerDirectory(adminClient);
  const createdRecord =
    directory.storeOwners.find(
      (so: any) => so.orgId === targetOrgId && so.userId === authUser.id
    ) || null;

  return {
    status: 200,
    orgId: targetOrgId,
    storeOwner: createdRecord,
    attachedExisting,
    stores: directory.stores,
  };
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

    if (action === "list_access_requests") {
      if (!callerIsToolOwner) {
        return json({ error: "Only Tool Owners can review store access requests." }, 403);
      }
      const { data: reqRows, error: reqErr } = await adminClient
        .from("store_access_requests")
        .select("*")
        .order("created_at", { ascending: false });
      if (reqErr) return json({ error: reqErr.message }, 400);
      return json({
        ok: true,
        requests: (reqRows || []).map(mapAccessRequestRow),
      });
    }

    if (action === "approve_access_request") {
      if (!callerIsToolOwner) {
        return json({ error: "Only Tool Owners can approve store access requests." }, 403);
      }
      const requestId = String(body?.requestId || "").trim();
      if (!requestId) {
        return json({ error: "requestId is required." }, 400);
      }
      const { data: reqRow, error: fetchErr } = await adminClient
        .from("store_access_requests")
        .select("*")
        .eq("id", requestId)
        .maybeSingle();
      if (fetchErr || !reqRow) {
        return json({ error: fetchErr?.message || "Access request not found." }, 404);
      }
      if (reqRow.status === "approved") {
        return json({ error: "This store access request has already been approved." }, 400);
      }

      const provisioned = await provisionStoreAndOwner(adminClient, caller.id, {
        mode: "new_store",
        storeName:
          (typeof body?.storeName === "string" && body.storeName.trim()) || reqRow.business_name,
        storeLegalName: body?.storeLegalName,
        storeGstin:
          body?.storeGstin !== undefined ? String(body.storeGstin) : String(reqRow.gstin || ""),
        storePhone:
          body?.storePhone !== undefined
            ? String(body.storePhone)
            : String(reqRow.owner_phone || ""),
        storeEmail:
          body?.storeEmail !== undefined
            ? String(body.storeEmail)
            : String(reqRow.owner_email || ""),
        storeAddress:
          body?.storeAddress !== undefined
            ? String(body.storeAddress)
            : [reqRow.address, reqRow.city].filter(Boolean).join(", "),
        storeState:
          body?.storeState !== undefined ? String(body.storeState) : String(reqRow.state || ""),
        storeStateCode:
          body?.storeStateCode !== undefined
            ? String(body.storeStateCode)
            : String(reqRow.state_code || ""),
        businessType:
          body?.businessType !== undefined
            ? String(body.businessType)
            : String(reqRow.business_type || ""),
        brandSlug:
          body?.brandSlug !== undefined
            ? String(body.brandSlug)
            : String(reqRow.desired_slug || ""),
        customDomain:
          body?.customDomain !== undefined
            ? String(body.customDomain)
            : String(reqRow.desired_domain || ""),
        enableStepRate:
          typeof body?.enableStepRate === "boolean" ? body.enableStepRate : false,
        enableLitreRate:
          typeof body?.enableLitreRate === "boolean" ? body.enableLitreRate : false,
        ownerName:
          (typeof body?.ownerName === "string" && body.ownerName.trim()) || reqRow.owner_name,
        ownerEmail: normalizeEmail(body?.ownerEmail || reqRow.owner_email),
        ownerPhone: normalizePhone(body?.ownerPhone ?? reqRow.owner_phone),
        ownerPassword: typeof body?.ownerPassword === "string" ? body.ownerPassword : "",
        seedInitialBranding: true,
      });

      if ("error" in provisioned && provisioned.error) {
        return json({ error: provisioned.error }, provisioned.status || 400);
      }

      const nowIso = new Date().toISOString();
      const { data: updatedReq, error: updReqErr } = await adminClient
        .from("store_access_requests")
        .update({
          status: "approved",
          rejection_reason: "",
          reviewed_by: caller.id,
          reviewed_at: nowIso,
          created_org_id: provisioned.orgId,
          updated_at: nowIso,
        })
        .eq("id", requestId)
        .select("*")
        .single();

      if (updReqErr) {
        return json({ error: updReqErr.message }, 400);
      }

      return json({
        ok: true,
        request: mapAccessRequestRow(updatedReq),
        storeOwner: provisioned.storeOwner,
        attachedExisting: provisioned.attachedExisting,
        stores: provisioned.stores,
      });
    }

    if (action === "reject_access_request") {
      if (!callerIsToolOwner) {
        return json({ error: "Only Tool Owners can reject store access requests." }, 403);
      }
      const requestId = String(body?.requestId || "").trim();
      const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
      if (!requestId) {
        return json({ error: "requestId is required." }, 400);
      }
      const nowIso = new Date().toISOString();
      const { data: updatedReq, error: rejErr } = await adminClient
        .from("store_access_requests")
        .update({
          status: "rejected",
          rejection_reason: reason,
          reviewed_by: caller.id,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", requestId)
        .select("*")
        .single();
      if (rejErr || !updatedReq) {
        return json({ error: rejErr?.message || "Failed to update request status." }, 400);
      }
      return json({ ok: true, request: mapAccessRequestRow(updatedReq) });
    }

    if (action === "create_store_owner") {
      if (!callerIsToolOwner) {
        return json({ error: "Only a Tool Owner can create or assign Store Owners." }, 403);
      }

      const provisioned = await provisionStoreAndOwner(adminClient, caller.id, {
        mode: String(body?.mode || (orgId ? "existing_store" : "new_store")),
        orgId,
        storeName: body?.storeName,
        storeLegalName: body?.storeLegalName,
        storeGstin: body?.storeGstin,
        storePhone: body?.storePhone,
        storeEmail: body?.storeEmail,
        storeAddress: body?.storeAddress,
        storeState: body?.storeState,
        storeStateCode: body?.storeStateCode,
        businessType: body?.businessType,
        brandSlug: body?.brandSlug,
        customDomain: body?.customDomain,
        isPrimarySeller: Boolean(body?.isPrimarySeller),
        enableStepRate:
          typeof body?.enableStepRate === "boolean" ? body.enableStepRate : undefined,
        enableLitreRate:
          typeof body?.enableLitreRate === "boolean" ? body.enableLitreRate : undefined,
        ownerName: typeof body?.ownerName === "string" ? body.ownerName.trim() : "",
        ownerEmail: normalizeEmail(body?.ownerEmail),
        ownerPhone: normalizePhone(body?.ownerPhone),
        ownerPassword: typeof body?.ownerPassword === "string" ? body.ownerPassword : "",
        seedInitialBranding: true,
      });

      if ("error" in provisioned && provisioned.error) {
        return json({ error: provisioned.error }, provisioned.status || 400);
      }

      return json({
        ok: true,
        storeOwner: provisioned.storeOwner,
        attachedExisting: provisioned.attachedExisting,
        stores: provisioned.stores,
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
        const { data: currentOrg } = await adminClient
          .from("organizations")
          .select("custom_domain, custom_domain_verification_token, custom_domain_status")
          .eq("id", orgId)
          .maybeSingle();
        const prevDomain = normalizeDomainInput(currentOrg?.custom_domain);
        storePatch.custom_domain = cleanDomain;
        if (!cleanDomain) {
          storePatch.custom_domain_status = "unconfigured";
          storePatch.custom_domain_verified_at = null;
          storePatch.custom_domain_last_error = "";
        } else if (cleanDomain !== prevDomain) {
          storePatch.custom_domain_status = "pending_verification";
          storePatch.custom_domain_verified_at = null;
          storePatch.custom_domain_last_error = "";
          if (!currentOrg?.custom_domain_verification_token) {
            storePatch.custom_domain_verification_token = `hbv_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
          }
        }
      }
      if (typeof body?.enableStepRate === "boolean") {
        storePatch.enable_step_rate = body.enableStepRate;
      }
      if (typeof body?.enableLitreRate === "boolean") {
        storePatch.enable_litre_rate = body.enableLitreRate;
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

    if (action === "update_store_pricing_toggles") {
      if (!callerIsToolOwner) {
        return json(
          { error: "Only Tool Owners can toggle Per-Step Rate or Per-Litre Rate for stores." },
          403
        );
      }
      if (!orgId) {
        return json({ error: "orgId is required." }, 400);
      }
      const togglePatch: Record<string, unknown> = {};
      if (typeof body?.enableStepRate === "boolean") {
        togglePatch.enable_step_rate = body.enableStepRate;
      }
      if (typeof body?.enableLitreRate === "boolean") {
        togglePatch.enable_litre_rate = body.enableLitreRate;
      }
      if (Object.keys(togglePatch).length === 0) {
        return json({ error: "No pricing toggle value provided." }, 400);
      }
      togglePatch.updated_at = new Date().toISOString();
      const { error: updErr } = await adminClient
        .from("organizations")
        .update(togglePatch)
        .eq("id", orgId);
      if (updErr) return json({ error: updErr.message }, 400);

      const directory = await buildStoreOwnerDirectory(adminClient);
      return json({ ok: true, ...directory });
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
