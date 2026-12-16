import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-mart-timestamp, x-mart-signature",
};

const ACTIVE_QUEUE_STATUSES = [
  "pending",
  "new",
  "processing",
  "assigned",
  "scheduled",
  "preparing",
  "in_production",
  "confirmed",
  "packed",
];

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizePhone10(phone?: string | null): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function extractStateCode(gstin?: string | null): string {
  const clean = String(gstin || "").trim().toUpperCase();
  const match = clean.match(/^(\d{2})/);
  return match ? match[1] : "09";
}

async function createHmacSignature(body: string, timestamp: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyHmacSignature(
  body: string,
  timestamp: string | null,
  signature: string | null,
  secret: string
) {
  if (!timestamp || !signature || !secret) return false;
  const tsNum = Number(timestamp);
  if (Number.isNaN(tsNum)) return false;
  const tsMs = timestamp.length <= 10 ? tsNum * 1000 : tsNum;
  if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) return false;
  if (!/^[a-fA-F0-9]{64}$/.test(signature)) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const bytes = new Uint8Array(signature.match(/.{2}/g)?.map((b) => parseInt(b, 16)) ?? []);
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`${timestamp}.${body}`));
}

function mapStatusToStockflow(status: string): string {
  switch ((status || "").toLowerCase()) {
    case "pending":
    case "new":
      return "new";
    case "assigned":
      return "assigned";
    case "processing":
    case "scheduled":
    case "preparing":
    case "in_production":
    case "packed":
      return "scheduled";
    case "out_for_delivery":
    case "dispatched":
      return "dispatched";
    case "completed":
    case "delivered":
      return "delivered";
    case "cancelled":
      return "cancelled";
    default:
      return "scheduled";
  }
}

async function syncApprovedPartnerRatesToCustomers(params: {
  billerAdmin: any;
  martClient: any;
  primaryOrgId: string;
  userIdsFilter?: string[];
  overwriteManual?: boolean;
}) {
  const { billerAdmin, martClient, primaryOrgId, userIdsFilter, overwriteManual = false } = params;
  const nowIso = new Date().toISOString();

  let profQuery = martClient
    .from("profiles")
    .select("*")
    .eq("approval_status", "approved");

  if (userIdsFilter && userIdsFilter.length > 0) {
    profQuery = profQuery.in("user_id", userIdsFilter);
  }

  const [{ data: approvedProfiles, error: profErr }, { data: existingCustomers, error: custErr }] =
    await Promise.all([
      profQuery,
      billerAdmin.from("customers").select("*").eq("org_id", primaryOrgId),
    ]);

  if (profErr) throw new Error(profErr.message);
  if (custErr) throw new Error(custErr.message);

  const profiles = (approvedProfiles || []) as any[];
  if (profiles.length === 0) {
    return { syncedCount: 0, createdCount: 0, updatedCount: 0 };
  }

  const userIds = profiles.map((p) => p.user_id).filter(Boolean);
  const [{ data: addresses }, authEmailMap] = await Promise.all([
    userIds.length > 0
      ? martClient.from("addresses").select("*").in("user_id", userIds)
      : Promise.resolve({ data: [] as any[] }),
    (async () => {
      const map = new Map<string, string>();
      try {
        const { data: usersPage } = await martClient.auth.admin.listUsers({ perPage: 1000 });
        for (const u of usersPage?.users || []) {
          if (u.id && u.email) map.set(u.id, u.email);
        }
      } catch {
        // Optional enrichment if auth admin is unavailable
      }
      return map;
    })(),
  ]);

  const addrByUser = new Map<string, any>();
  for (const a of (addresses || []) as any[]) {
    if (a.user_id && !addrByUser.has(a.user_id)) {
      addrByUser.set(a.user_id, a);
    }
  }

  const customers = [...((existingCustomers || []) as any[])];
  let createdCount = 0;
  let updatedCount = 0;

  for (const prof of profiles) {
    const martUserId = prof.user_id as string | undefined;
    if (!martUserId) continue;

    const martStepRate = Math.max(0, Number(prof.step_rate || 0));
    const gstin = String(prof.gstin || "").trim().toUpperCase();
    const phone = String(prof.phone || "").trim();
    const phone10 = normalizePhone10(phone);
    const addr = addrByUser.get(martUserId);
    const email = String(prof.email || authEmailMap.get(martUserId) || "").trim();
    const companyName = String(prof.company_name || "").trim();
    const displayName =
      companyName || String(prof.full_name || "").trim() || phone || email || "Mart B2B Partner";

    const existing = customers.find(
      (c) =>
        (c.mart_user_id && c.mart_user_id === martUserId) ||
        (gstin && String(c.gstin || "").trim().toUpperCase() === gstin) ||
        (phone10.length === 10 && normalizePhone10(c.phone) === phone10)
    );

    if (existing) {
      const keepManualOverride =
        !overwriteManual &&
        existing.step_rate_source === "manual" &&
        Number(existing.step_rate || 0) > 0;

      const patch: Record<string, unknown> = {
        mart_user_id: martUserId,
        company_name: companyName || existing.company_name || displayName,
        phone: phone || existing.phone || "",
        email: email || existing.email || "",
        gstin: gstin || existing.gstin || "",
        address: addr?.full_address || existing.address || "",
        city: addr?.city || existing.city || "",
        state: addr?.state || existing.state || "",
        state_code: existing.state_code || extractStateCode(gstin) || "09",
        pincode: addr?.pincode || existing.pincode || "",
        step_rate_synced_at: nowIso,
        updated_at: nowIso,
      };

      if (!keepManualOverride && martStepRate > 0) {
        patch.step_rate = martStepRate;
        patch.step_rate_source = "mart_sync";
      }

      const { error: updErr } = await billerAdmin
        .from("customers")
        .update(patch)
        .eq("id", existing.id)
        .eq("org_id", primaryOrgId);

      if (!updErr) {
        updatedCount += 1;
      }
    } else {
      const { data: inserted, error: insErr } = await billerAdmin
        .from("customers")
        .insert({
          org_id: primaryOrgId,
          mart_user_id: martUserId,
          name: displayName,
          company_name: companyName || displayName,
          phone: phone || addr?.phone || "",
          email,
          address: addr?.full_address || "",
          city: addr?.city || "",
          state: addr?.state || "",
          state_code: extractStateCode(gstin),
          pincode: addr?.pincode || "",
          gstin,
          pan: gstin.length >= 12 ? gstin.slice(2, 12) : "",
          step_rate: martStepRate,
          step_rate_source: "mart_sync",
          step_rate_synced_at: nowIso,
          apply_volume_tier_discount: true,
        })
        .select("*")
        .single();

      if (!insErr && inserted) {
        customers.push(inserted);
        createdCount += 1;
      }
    }
  }

  return {
    syncedCount: createdCount + updatedCount,
    createdCount,
    updatedCount,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const martUrl = Deno.env.get("MART_SUPABASE_URL");
    const martKey = Deno.env.get("MART_SUPABASE_SERVICE_ROLE_KEY");
    const stockflowUrl = Deno.env.get("STOCKFLOW_PLANNER_URL") || "https://erp.himgiriladders.in";
    const signingSecret = Deno.env.get("MART_ORDERS_SIGNING_SECRET") || "";

    const billerAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const rawBody = await req.text();
    const url = new URL(req.url);
    const parsedBody = rawBody ? JSON.parse(rawBody) : {};
    const action = url.searchParams.get("action") || parsedBody.action || "sync_from_mart";

    // 1. Public HMAC-verified webhook from Mart-main DB Webhook or Stockflow Planner
    if (action === "ingest_webhook") {
      const ts = req.headers.get("x-mart-timestamp");
      const sig = req.headers.get("x-mart-signature");
      const valid = await verifyHmacSignature(rawBody, ts, sig, signingSecret);
      if (!valid) return json({ error: "Invalid HMAC signature" }, 401);

      const rec = parsedBody.record || parsedBody;
      const orderId = rec.id || rec.order_id;
      if (!orderId) return json({ error: "Missing order id" }, 400);

      const stepRate = Number(rec.customer_step_rate ?? rec.step_rate ?? 0);

      const { error } = await billerAdmin.from("mart_orders_mirror").upsert(
        {
          id: orderId,
          order_number: `ORD-${String(orderId).slice(0, 8).toUpperCase()}`,
          user_id: rec.user_id || null,
          customer_name: rec.customer_name || rec.company_name || "Mart Wholesale Partner",
          customer_phone: rec.customer_phone || "",
          customer_email: rec.customer_email || "",
          company_name: rec.company_name || "",
          gstin: rec.gstin || "",
          delivery_address: rec.delivery_address || "Standard Doorstep Freight",
          city: rec.city || "",
          state: rec.state || "",
          pincode: rec.pincode || "",
          items: Array.isArray(rec.items) ? rec.items : [],
          subtotal: Number(rec.subtotal || 0),
          discount: Number(rec.discount || 0),
          delivery_charge: Number(rec.delivery_charge || 0),
          total: Number(rec.total || 0),
          payment_method: rec.payment_method || "cod",
          delivery_type: rec.delivery_type || "freight_doorstep",
          status: rec.status || "pending",
          customer_step_rate: Number.isFinite(stepRate) && stepRate > 0 ? stepRate : 0,
          pricing_snapshot: rec.pricing_snapshot || {
            step_rate: Number.isFinite(stepRate) && stepRate > 0 ? stepRate : 0,
          },
          assigned_foreman_id: rec.assigned_foreman_id || null,
          assigned_foreman_name: rec.assigned_foreman_name || "",
          foreman_remark: rec.foreman_remark || "",
          stockflow_synced_at: rec.stockflow_synced_at || new Date().toISOString(),
          mart_created_at: rec.created_at || new Date().toISOString(),
          mart_updated_at: rec.updated_at || new Date().toISOString(),
          synced_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, orderId });
    }

    // 2. Require authenticated primary seller admin for sync_from_mart, sync_partner_rates & update_status
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Authorization required" }, 401);

    const { data: userRes, error: authErr } = await billerAdmin.auth.getUser(jwt);
    if (authErr || !userRes?.user) return json({ error: "Invalid token" }, 401);

    const { data: sellerMembers } = await billerAdmin
      .from("organization_memberships")
      .select("org_id, role, organizations!inner(id, name, legal_name, gstin, brand_slug, is_primary_seller)")
      .eq("user_id", userRes.user.id)
      .eq("is_active", true)
      .eq("organizations.is_primary_seller", true)
      .in("role", ["tool_owner", "store_owner", "admin", "manager", "accountant"]);

    const himgiriMember = (sellerMembers || []).find((m: any) => {
      const o = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
      if (!o?.is_primary_seller) return false;
      const gst = String(o.gstin || "").trim().toUpperCase();
      const nm = String(o.name || "").trim().toLowerCase();
      const legal = String(o.legal_name || "").trim().toLowerCase();
      const slug = String(o.brand_slug || "").trim().toLowerCase();
      return (
        gst === "09HFHPB4839F1ZB" ||
        nm.includes("himgiri") ||
        legal.includes("kieshna") ||
        legal.includes("himgiri") ||
        slug === "himgiri" ||
        slug === "himgiri-ladders"
      );
    });

    if (!himgiriMember) {
      return json({ error: "Live Store Orders is limited to Himgiri only." }, 403);
    }

    const primaryOrgId = himgiriMember.org_id as string;

    if (!martUrl || !martKey) {
      return json({ error: "MART_SUPABASE_URL / MART_SUPABASE_SERVICE_ROLE_KEY not configured" }, 503);
    }

    const martClient = createClient(martUrl, martKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (action === "sync_partner_rates") {
      const summary = await syncApprovedPartnerRatesToCustomers({
        billerAdmin,
        martClient,
        primaryOrgId,
        overwriteManual: Boolean(parsedBody.overwriteManual),
      });
      return json({ ok: true, ...summary, syncedAt: new Date().toISOString() });
    }

    if (action === "sync_from_mart") {
      const { data: martOrders, error: fetchErr } = await martClient
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (fetchErr) return json({ error: fetchErr.message }, 500);

      const addressIds = (martOrders || []).map((o: any) => o.address_id).filter(Boolean);
      const userIds = Array.from(
        new Set((martOrders || []).map((o: any) => o.user_id).filter(Boolean))
      ) as string[];

      const [{ data: addresses }, { data: profiles }] = await Promise.all([
        addressIds.length ? martClient.from("addresses").select("*").in("id", addressIds) : { data: [] },
        userIds.length ? martClient.from("profiles").select("*").in("user_id", userIds) : { data: [] },
      ]);

      const addrMap = new Map((addresses || []).map((a: any) => [a.id, a]));
      const profMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));

      // Also mirror approved partner step_rate values into Biller customers
      await syncApprovedPartnerRatesToCustomers({
        billerAdmin,
        martClient,
        primaryOrgId,
        userIdsFilter: userIds.length > 0 ? userIds : undefined,
      }).catch((err) => console.warn("[mart-orders-bridge] customer step_rate sync warning:", err));

      const activeQueueOrders = (martOrders || [])
        .filter((o: any) => ACTIVE_QUEUE_STATUSES.includes(String(o.status || "").toLowerCase()))
        .sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

      const rows = (martOrders || []).map((o: any) => {
        const addr = o.address_id ? addrMap.get(o.address_id) : null;
        const prof = o.user_id ? profMap.get(o.user_id) : null;
        const qIdx = activeQueueOrders.findIndex((q: any) => q.id === o.id);
        const inQueue = qIdx >= 0;
        const itemsArr = Array.isArray(o.items) ? o.items : [];
        const itemSnapRate = Number(
          itemsArr.find((it: any) => Number(it?.stepRateApplied || 0) > 0)?.stepRateApplied || 0
        );
        const resolvedStepRate =
          itemSnapRate > 0 ? itemSnapRate : Math.max(0, Number(prof?.step_rate || 0));

        return {
          id: o.id,
          order_number: `ORD-${String(o.id).slice(0, 8).toUpperCase()}`,
          user_id: o.user_id || null,
          customer_name: prof?.company_name || prof?.full_name || addr?.label || "B2B Wholesale Partner",
          customer_phone: prof?.phone || addr?.phone || "",
          customer_email: prof?.email || "",
          company_name: prof?.company_name || addr?.label || "",
          gstin: prof?.gstin || "",
          delivery_address: addr?.full_address || "Direct Doorstep Freight",
          city: addr?.city || "",
          state: addr?.state || "",
          pincode: addr?.pincode || "",
          items: itemsArr,
          subtotal: Number(o.subtotal || 0),
          discount: Number(o.discount || 0),
          delivery_charge: Number(o.delivery_charge || 0),
          total: Number(o.total || 0),
          payment_method: o.payment_method || "cod",
          delivery_type: o.delivery_type || "freight_doorstep",
          status: o.status || "pending",
          customer_step_rate: resolvedStepRate,
          pricing_snapshot: {
            step_rate: resolvedStepRate,
            profile_step_rate: Number(prof?.step_rate || 0),
            approval_status: prof?.approval_status || null,
          },
          queue_position: inQueue ? qIdx + 1 : null,
          orders_ahead: inQueue ? qIdx : 0,
          total_in_queue: activeQueueOrders.length,
          estimated_minutes: inQueue ? qIdx * 35 + 20 : null,
          mart_created_at: o.created_at,
          mart_updated_at: o.updated_at || o.created_at,
          synced_at: new Date().toISOString(),
        };
      });

      if (rows.length > 0) {
        const { error: upsertErr } = await billerAdmin
          .from("mart_orders_mirror")
          .upsert(rows, { onConflict: "id" });
        if (upsertErr) return json({ error: upsertErr.message }, 500);
      }

      return json({ ok: true, syncedCount: rows.length });
    }

    if (action === "update_status") {
      const { orderId, status, remark } = parsedBody;
      if (!orderId || !status) return json({ error: "orderId and status are required" }, 400);

      const nowIso = new Date().toISOString();
      const { data: updatedMart, error: martErr } = await martClient
        .from("orders")
        .update({ status, updated_at: nowIso })
        .eq("id", orderId)
        .select("*")
        .single();

      if (martErr) return json({ error: `Mart update failed: ${martErr.message}` }, 500);

      let stockflowSynced = false;
      if (signingSecret) {
        const sfPayload = JSON.stringify({
          order_id: orderId,
          customer_name: parsedBody.customerName || "Himgiri B2B Partner",
          delivery_address: parsedBody.deliveryAddress || "Doorstep Freight",
          items: Array.isArray(updatedMart?.items) && updatedMart.items.length > 0
            ? updatedMart.items.map((it: any) => ({
                name: it.name || "Ladder Item",
                quantity: Number(it.quantity || 1),
                price: Number(it.price || 0),
                steps: it.steps,
                sku: it.sku,
              }))
            : [{ name: "Himgiri Ladder Order", quantity: 1, price: Number(updatedMart?.total || 0) }],
          total: Number(updatedMart?.total || 0),
          status: mapStatusToStockflow(status),
          notes: remark || undefined,
          updated_at: nowIso,
        });
        const ts = Math.floor(Date.now() / 1000).toString();
        const sig = await createHmacSignature(sfPayload, ts, signingSecret);

        const targetUrl = `${stockflowUrl.replace(/\/+$/, "")}/api/public/mart-orders`;
        try {
          const sfRes = await fetch(targetUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-mart-timestamp": ts,
              "x-mart-signature": sig,
            },
            body: sfPayload,
          });
          stockflowSynced = sfRes.ok;
        } catch (err) {
          console.warn("[mart-orders-bridge] Stockflow webhook notice:", err);
        }
      }

      await billerAdmin
        .from("mart_orders_mirror")
        .update({
          status,
          foreman_remark: remark || "",
          mart_updated_at: nowIso,
          stockflow_synced_at: stockflowSynced ? nowIso : undefined,
          synced_at: nowIso,
        })
        .eq("id", orderId);

      return json({ ok: true, orderId, status, martSynced: true, stockflowSynced });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("mart-orders-bridge error:", err);
    return json({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  }
});
