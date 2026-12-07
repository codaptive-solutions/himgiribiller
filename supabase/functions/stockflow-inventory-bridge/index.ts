import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-mart-timestamp, x-mart-signature",
};

const FINISHED_KINDS = new Set(["finished", "assembly"]);
const SYNCABLE_KINDS = new Set(["finished", "assembly", "component", "raw_material"]);

function normalizeStockflowKind(
  kind?: string | null
): "finished" | "assembly" | "component" | "raw_material" {
  const clean = String(kind || "").trim().toLowerCase();
  if (clean === "assembly") return "assembly";
  if (clean === "component") return "component";
  if (clean === "raw_material") return "raw_material";
  return "finished";
}

function mapBillerKindToStockflowKind(
  kind?: string | null
): "finished" | "assembly" | "component" | "raw_material" {
  const clean = String(kind || "").trim().toLowerCase();
  if (clean === "finished" || clean === "assembly" || clean === "component" || clean === "raw_material") {
    return clean;
  }
  return "component";
}

async function applyStockflowLedgerMutation(
  stockflowClient: any,
  sfItem: { id: string; available_stock?: number | null },
  delta: number,
  opts: { reason: string; reference?: string; source?: string }
): Promise<{ ok: boolean; nextAvailable: number; error?: string }> {
  const currentAvail = Number(sfItem.available_stock || 0);
  const absQty = Math.abs(Number(delta.toFixed(2)));
  if (absQty <= 0) return { ok: true, nextAvailable: currentAvail };

  const txnType = delta > 0 ? "receive" : "issue";
  const { error: rpcErr } = await stockflowClient.rpc("post_stock_transaction", {
    _item_id: sfItem.id,
    _quantity: absQty,
    _type: txnType,
    _reason: opts.reason,
    _reference: opts.reference || null,
    _source: opts.source || "himgiribiller",
  });

  if (rpcErr) {
    // Fallback only if post_stock_transaction is unavailable or rejects negative issue
    const nextAvail = Math.max(0, Number((currentAvail + delta).toFixed(2)));
    const { error: fallbackErr } = await stockflowClient
      .from("items")
      .update({ available_stock: nextAvail, updated_at: new Date().toISOString() })
      .eq("id", sfItem.id);
    if (fallbackErr) {
      return { ok: false, nextAvailable: currentAvail, error: rpcErr.message || fallbackErr.message };
    }
    return { ok: true, nextAvailable: nextAvail };
  }

  const { data: refreshed } = await stockflowClient
    .from("items")
    .select("available_stock")
    .eq("id", sfItem.id)
    .maybeSingle();

  const nextAvail = Number(refreshed?.available_stock ?? Math.max(0, currentAvail + delta));
  return { ok: true, nextAvailable: nextAvail };
}

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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

function inferMaterial(name: string, model?: string | null, variant?: string | null): string {
  const haystack = `${name} ${model || ""} ${variant || ""}`.toLowerCase();
  if (haystack.includes("iron") || haystack.includes("steel") || haystack.includes("ms ")) {
    return "Iron";
  }
  if (haystack.includes("fiberglass") || haystack.includes("frp")) {
    return "Fiberglass";
  }
  return "Aluminium";
}

function inferSteps(name: string, variant?: string | null): number | null {
  const match = `${name} ${variant || ""}`.match(/(\d+)\s*[- ]?\s*step/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function inferHsn(name: string, material: string): string {
  const haystack = `${name} ${material}`.toLowerCase();
  if (haystack.includes("iron") || haystack.includes("steel") || haystack.includes("ms ")) {
    return "73269099";
  }
  return "76169990";
}

function computeSellableStock(availableStock: unknown, reservedStock: unknown): number {
  const avail = Number(availableStock || 0);
  const reserved = Number(reservedStock || 0);
  if (!Number.isFinite(avail)) return 0;
  return Math.max(0, Number((avail - (Number.isFinite(reserved) ? reserved : 0)).toFixed(2)));
}

function normalizeUnit(unit?: string | null): string {
  const cleaned = String(unit || "PCS").trim().toUpperCase();
  return cleaned || "PCS";
}

interface StockflowItemRow {
  id: string;
  sku: string;
  name: string;
  kind: string;
  unit?: string | null;
  available_stock?: number | null;
  reserved_stock?: number | null;
  min_stock?: number | null;
  approved?: boolean | null;
  category_id?: string | null;
  model?: string | null;
  variant?: string | null;
  specifications?: string | null;
  description?: string | null;
}

interface MartPriceProduct {
  id: string;
  name: string;
  barcode?: string | null;
  price?: number | null;
  sale_price?: number | null;
  mrp?: number | null;
}

interface MartMappingEntry {
  stockflowItemId: string;
  martProductId: string;
}

function normalizeMatchLabel(value: string | null | undefined): string {
  return (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[–—-]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractPricingFromSpecs(specifications?: string | null, description?: string | null) {
  const combined = `${specifications || ""}\n${description || ""}`.trim();
  if (!combined || !combined.startsWith("{")) {
    return { sellingPrice: 0, purchasePrice: 0, mrp: 0 };
  }
  try {
    const parsed = JSON.parse(combined) as Record<string, unknown>;
    const selling = Number(parsed.selling_price ?? parsed.sale_price ?? parsed.price ?? 0);
    const purchase = Number(parsed.purchase_price ?? parsed.cost_price ?? parsed.cost ?? 0);
    const mrp = Number(parsed.mrp ?? 0);
    return {
      sellingPrice: Number.isFinite(selling) && selling > 0 ? selling : 0,
      purchasePrice: Number.isFinite(purchase) && purchase > 0 ? purchase : 0,
      mrp: Number.isFinite(mrp) && mrp > 0 ? mrp : 0,
    };
  } catch {
    return { sellingPrice: 0, purchasePrice: 0, mrp: 0 };
  }
}

function resolvePricingForItem(
  sfItem: StockflowItemRow,
  martProducts: MartPriceProduct[],
  mappings: MartMappingEntry[]
) {
  const martById = new Map(martProducts.map((p) => [p.id, p]));
  const mappedId = mappings.find((m) => m.stockflowItemId === sfItem.id)?.martProductId;
  let matched = mappedId ? martById.get(mappedId) : undefined;

  if (!matched && sfItem.sku) {
    const skuKey = sfItem.sku.trim().toLowerCase();
    matched = martProducts.find((p) => (p.barcode || "").trim().toLowerCase() === skuKey);
  }
  if (!matched && sfItem.name) {
    const nameKey = normalizeMatchLabel(sfItem.name);
    matched = martProducts.find((p) => normalizeMatchLabel(p.name) === nameKey);
  }

  if (matched) {
    const sale = Number(matched.sale_price || 0);
    const price = Number(matched.price || 0);
    const mrp = Number(matched.mrp || 0);
    const sellingPrice = sale > 0 ? sale : price > 0 ? price : 0;
    return {
      sellingPrice,
      purchasePrice: 0,
      mrp: mrp > 0 ? mrp : sellingPrice,
    };
  }

  return extractPricingFromSpecs(sfItem.specifications, sfItem.description);
}

async function loadPricingContext(stockflowClient?: any): Promise<{
  martProducts: MartPriceProduct[];
  mappings: MartMappingEntry[];
}> {
  const martUrl = Deno.env.get("MART_SUPABASE_URL");
  const martKey = Deno.env.get("MART_SUPABASE_SERVICE_ROLE_KEY");

  let martProducts: MartPriceProduct[] = [];
  let mappings: MartMappingEntry[] = [];

  if (martUrl && martKey) {
    try {
      const martClient = createClient(martUrl, martKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await martClient
        .from("products")
        .select("id, name, barcode, price, sale_price, mrp");
      martProducts = (data || []) as MartPriceProduct[];
    } catch (err) {
      console.warn("[stockflow-inventory-bridge] Mart price lookup skipped:", err);
    }
  }

  if (stockflowClient) {
    try {
      const { data: logRows } = await stockflowClient
        .from("audit_log")
        .select("details")
        .eq("entity", "mart_inventory_mapping")
        .eq("action", "mart_inventory_mapping_replace")
        .order("id", { ascending: false })
        .limit(1);
      const rawMappings = logRows?.[0]?.details?.mappings;
      if (Array.isArray(rawMappings)) {
        mappings = rawMappings.filter(
          (m: any) => typeof m?.stockflowItemId === "string" && typeof m?.martProductId === "string"
        );
      }
    } catch {
      // Ignore if audit_log mapping does not exist yet
    }
  }

  return { martProducts, mappings };
}

interface ExistingBillerProduct {
  id: string;
  org_id: string;
  name: string;
  sku: string | null;
  hsn_code: string | null;
  category: string | null;
  material: string | null;
  steps: number | null;
  unit: string | null;
  purchase_price: number | null;
  selling_price: number | null;
  mrp: number | null;
  gst_rate: number | null;
  stock_quantity: number | null;
  low_stock_alert: number | null;
  is_active: boolean | null;
  stockflow_item_id?: string | null;
}

function findMatchingProduct(
  sfItem: StockflowItemRow,
  products: ExistingBillerProduct[]
): ExistingBillerProduct | undefined {
  const byId = products.find((p) => p.stockflow_item_id && p.stockflow_item_id === sfItem.id);
  if (byId) return byId;

  const targetSku = (sfItem.sku || "").trim().toLowerCase();
  if (targetSku) {
    const bySku = products.find((p) => (p.sku || "").trim().toLowerCase() === targetSku);
    if (bySku) return bySku;
  }

  const targetName = (sfItem.name || "").trim().toLowerCase();
  if (targetName) {
    return products.find((p) => (p.name || "").trim().toLowerCase() === targetName);
  }
  return undefined;
}

async function getPrimarySellerOrgId(billerAdmin: any): Promise<string | null> {
  const { data } = await billerAdmin
    .from("organizations")
    .select("id")
    .eq("is_primary_seller", true)
    .order("created_at", { ascending: true })
    .limit(1);
  return data?.[0]?.id || null;
}

async function upsertSingleStockflowItem(
  billerAdmin: any,
  orgId: string,
  sfItem: StockflowItemRow,
  categoryName: string | null,
  existingProducts: ExistingBillerProduct[],
  nowIso: string,
  resolvedPricing?: { sellingPrice: number; purchasePrice: number; mrp: number }
): Promise<"created" | "updated"> {
  const existing = findMatchingProduct(sfItem, existingProducts);
  const itemKind = normalizeStockflowKind(sfItem.kind);
  const isLadder = FINISHED_KINDS.has(itemKind);
  const sellableStock = computeSellableStock(sfItem.available_stock, sfItem.reserved_stock);
  const reservedStock = Math.max(0, Number(sfItem.reserved_stock || 0));
  const minStock = Math.max(0, Number(sfItem.min_stock || 0));
  const material = isLadder
    ? existing?.material || inferMaterial(sfItem.name, sfItem.model, sfItem.variant)
    : existing?.material || "";
  const steps = isLadder ? existing?.steps ?? inferSteps(sfItem.name, sfItem.variant) : null;
  const resolvedSell = resolvedPricing?.sellingPrice || 0;
  const resolvedBuy = resolvedPricing?.purchasePrice || 0;
  const resolvedMrp = resolvedPricing?.mrp || 0;
  const defaultCategory = isLadder
    ? "Step Ladders"
    : itemKind === "raw_material"
    ? "Raw Materials"
    : "Components & Parts";

  if (existing) {
    const nextSellingPrice =
      Number(existing.selling_price || 0) > 0 ? Number(existing.selling_price) : resolvedSell;
    const nextPurchasePrice =
      Number(existing.purchase_price || 0) > 0 ? Number(existing.purchase_price) : resolvedBuy;
    const nextMrp =
      Number(existing.mrp || 0) > 0 ? Number(existing.mrp) : resolvedMrp || nextSellingPrice;

    const { error } = await billerAdmin
      .from("products")
      .update({
        name: sfItem.name,
        sku: sfItem.sku || existing.sku || "",
        unit: existing.unit || normalizeUnit(sfItem.unit),
        category: categoryName || existing.category || defaultCategory,
        item_kind: itemKind,
        track_in_stockflow: true,
        material,
        steps,
        purchase_price: nextPurchasePrice,
        selling_price: nextSellingPrice,
        mrp: nextMrp,
        stock_quantity: sellableStock,
        low_stock_alert: minStock > 0 ? minStock : existing.low_stock_alert ?? 5,
        stockflow_item_id: sfItem.id,
        stockflow_reserved_stock: reservedStock,
        stockflow_synced_at: nowIso,
        is_active: sfItem.approved !== false,
        updated_at: nowIso,
      })
      .eq("id", existing.id)
      .eq("org_id", orgId);

    if (error) throw new Error(error.message);
    return "updated";
  }

  const { error } = await billerAdmin.from("products").insert({
    org_id: orgId,
    name: sfItem.name,
    sku: sfItem.sku || "",
    barcode: "",
    hsn_code: inferHsn(sfItem.name, material),
    category: categoryName || defaultCategory,
    item_kind: itemKind,
    track_in_stockflow: true,
    material,
    steps,
    unit: normalizeUnit(sfItem.unit),
    purchase_price: resolvedBuy,
    selling_price: resolvedSell,
    mrp: resolvedMrp || resolvedSell,
    gst_rate: 18,
    stock_quantity: sellableStock,
    low_stock_alert: minStock > 0 ? minStock : 5,
    is_active: sfItem.approved !== false,
    stockflow_item_id: sfItem.id,
    stockflow_reserved_stock: reservedStock,
    stockflow_synced_at: nowIso,
    updated_at: nowIso,
  });

  if (error) throw new Error(error.message);
  return "created";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const stockflowUrl = Deno.env.get("STOCKFLOW_SUPABASE_URL");
    const stockflowKey = Deno.env.get("STOCKFLOW_SUPABASE_SERVICE_ROLE_KEY");
    const signingSecret = Deno.env.get("MART_ORDERS_SIGNING_SECRET") || "";

    const billerAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const rawBody = await req.text();
    const url = new URL(req.url);
    const parsedBody = rawBody ? JSON.parse(rawBody) : {};
    const action = url.searchParams.get("action") || parsedBody.action || "pull_finished_ladders";
    const nowIso = new Date().toISOString();

    // 1. Real-time HMAC-verified DB webhook from Stockflow Planner `public.items`
    if (action === "ingest_stockflow_webhook") {
      const ts = req.headers.get("x-mart-timestamp");
      const sig = req.headers.get("x-mart-signature");
      const valid = await verifyHmacSignature(rawBody, ts, sig, signingSecret);
      if (!valid) return json({ error: "Invalid HMAC signature" }, 401);

      const primaryOrgId = await getPrimarySellerOrgId(billerAdmin);
      if (!primaryOrgId) return json({ error: "No primary seller organization configured" }, 404);

      const eventType = String(parsedBody.type || "UPDATE").toUpperCase();
      const rec: StockflowItemRow | null = parsedBody.record || (parsedBody.id ? parsedBody : null);
      const oldRec: StockflowItemRow | null = parsedBody.old_record || null;
      const targetId = rec?.id || oldRec?.id;
      if (!targetId) return json({ error: "Missing Stockflow item record id" }, 400);

      if (eventType === "DELETE" || !rec || !SYNCABLE_KINDS.has(String(rec.kind || "").toLowerCase())) {
        await billerAdmin
          .from("products")
          .update({
            is_active: false,
            stockflow_synced_at: nowIso,
            updated_at: nowIso,
          })
          .eq("org_id", primaryOrgId)
          .eq("stockflow_item_id", targetId);

        return json({ ok: true, action: "deactivated", stockflowItemId: targetId });
      }

      const { data: existingProducts, error: prodErr } = await billerAdmin
        .from("products")
        .select("*")
        .eq("org_id", primaryOrgId);
      if (prodErr) return json({ error: prodErr.message }, 500);

      const { martProducts, mappings } = await loadPricingContext(
        stockflowUrl && stockflowKey
          ? createClient(stockflowUrl, stockflowKey, {
              auth: { persistSession: false, autoRefreshToken: false },
            })
          : undefined
      );
      const pricing = FINISHED_KINDS.has(String(rec.kind || "").toLowerCase())
        ? resolvePricingForItem(rec, martProducts, mappings)
        : extractPricingFromSpecs(rec.specifications, rec.description);

      const mode = await upsertSingleStockflowItem(
        billerAdmin,
        primaryOrgId,
        rec,
        null,
        (existingProducts || []) as ExistingBillerProduct[],
        nowIso,
        pricing
      );

      return json({ ok: true, mode, stockflowItemId: rec.id });
    }

    // 2. Authenticated Biller primary-seller member check for pull & push actions
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Authorization required" }, 401);

    const { data: userRes, error: authErr } = await billerAdmin.auth.getUser(jwt);
    if (authErr || !userRes?.user) return json({ error: "Invalid token" }, 401);

    const { data: sellerMember } = await billerAdmin
      .from("organization_memberships")
      .select("org_id, role, organizations!inner(is_primary_seller)")
      .eq("user_id", userRes.user.id)
      .eq("is_active", true)
      .eq("organizations.is_primary_seller", true)
      .in("role", ["store_owner", "admin", "manager", "accountant"])
      .limit(1);

    if (!sellerMember || sellerMember.length === 0) {
      return json(
        { error: "Only Himgiri primary seller users can sync Stockflow finished inventory" },
        403
      );
    }

    const primaryOrgId = sellerMember[0].org_id;

    if (!stockflowUrl || !stockflowKey) {
      return json(
        {
          error:
            "STOCKFLOW_SUPABASE_URL / STOCKFLOW_SUPABASE_SERVICE_ROLE_KEY secrets are not configured",
        },
        503
      );
    }

    const stockflowClient = createClient(stockflowUrl, stockflowKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (action === "pull_finished_ladders" || action === "pull_all_inventory") {
      const targetKinds =
        action === "pull_finished_ladders" && parsedBody.onlyLadders === true
          ? ["finished", "assembly"]
          : ["finished", "assembly", "component", "raw_material"];

      const [
        { data: sfItems, error: sfErr },
        { data: sfCategories },
        { data: existingProducts, error: prodErr },
        pricingCtx,
      ] = await Promise.all([
        stockflowClient
          .from("items")
          .select(
            "id, sku, name, kind, unit, available_stock, reserved_stock, min_stock, approved, category_id, model, variant, specifications, description"
          )
          .in("kind", targetKinds)
          .eq("approved", true)
          .order("name", { ascending: true }),
        stockflowClient.from("categories").select("id, name"),
        billerAdmin.from("products").select("*").eq("org_id", primaryOrgId),
        loadPricingContext(stockflowClient),
      ]);

      if (sfErr) return json({ error: sfErr.message }, 500);
      if (prodErr) return json({ error: prodErr.message }, 500);

      const categoryMap = new Map<string, string>(
        (sfCategories || []).map((c: any) => [c.id, String(c.name || "Step Ladders")])
      );

      let createdCount = 0;
      let updatedCount = 0;
      const workingProducts = [...((existingProducts || []) as ExistingBillerProduct[])];

      for (const item of (sfItems || []) as StockflowItemRow[]) {
        const categoryName = item.category_id ? categoryMap.get(item.category_id) || null : null;
        const pricing = FINISHED_KINDS.has(String(item.kind || "").toLowerCase())
          ? resolvePricingForItem(item, pricingCtx.martProducts, pricingCtx.mappings)
          : extractPricingFromSpecs(item.specifications, item.description);
        const mode = await upsertSingleStockflowItem(
          billerAdmin,
          primaryOrgId,
          item,
          categoryName,
          workingProducts,
          nowIso,
          pricing
        );
        if (mode === "created") createdCount += 1;
        else updatedCount += 1;
      }

      return json({
        ok: true,
        orgId: primaryOrgId,
        syncedCount: (sfItems || []).length,
        createdCount,
        updatedCount,
        syncedAt: nowIso,
      });
    }

    if (action === "approve_inward_to_stockflow") {
      const requestNumber = String(parsedBody.requestNumber || "INW");
      const supplierName = String(parsedBody.supplierName || "").trim();
      const reference = String(parsedBody.reference || requestNumber);
      const rawItems = Array.isArray(parsedBody.items) ? parsedBody.items : [];

      if (rawItems.length === 0) {
        return json({ ok: true, results: [], syncedAt: nowIso });
      }

      const { data: orgProducts } = await billerAdmin
        .from("products")
        .select("id, sku, name, unit, item_kind, stockflow_item_id")
        .eq("org_id", primaryOrgId);

      const byProductId = new Map<string, any>((orgProducts || []).map((p: any) => [p.id, p]));
      const results: Array<{
        productId?: string;
        stockflowItemId: string;
        sku: string;
        nextAvailable: number;
      }> = [];

      for (const it of rawItems) {
        const approvedQty = Number(it?.approvedQty || 0);
        if (!Number.isFinite(approvedQty) || approvedQty <= 0) continue;

        const linkedProduct = it.productId ? byProductId.get(it.productId) : null;
        const targetSfId = it.stockflowItemId || linkedProduct?.stockflow_item_id || null;
        const targetSku = String(it.sku || linkedProduct?.sku || "").trim();
        const itemName = String(it.productName || linkedProduct?.name || "").trim();

        let sfItem: any = null;
        if (targetSfId) {
          const { data } = await stockflowClient
            .from("items")
            .select("id, sku, name, available_stock, reserved_stock")
            .eq("id", targetSfId)
            .maybeSingle();
          sfItem = data;
        }
        if (!sfItem && targetSku) {
          const { data } = await stockflowClient
            .from("items")
            .select("id, sku, name, available_stock, reserved_stock")
            .eq("sku", targetSku)
            .maybeSingle();
          sfItem = data;
        }

        // Create item in StockFlow if it was a newly created Biller component / non-ladder item
        if (!sfItem && itemName) {
          const nextSku = targetSku || `BL-${Date.now().toString(36).toUpperCase()}`;
          const { data: insertedSf, error: insErr } = await stockflowClient
            .from("items")
            .insert({
              sku: nextSku,
              name: itemName,
              kind: mapBillerKindToStockflowKind(it.itemKind || linkedProduct?.item_kind),
              unit: normalizeUnit(it.unit || linkedProduct?.unit || "PCS"),
              available_stock: 0,
              reserved_stock: 0,
              min_stock: 5,
              approved: true,
              specifications: it.unitPrice ? JSON.stringify({ purchase_price: Number(it.unitPrice) }) : null,
            })
            .select("id, sku, name, available_stock, reserved_stock")
            .single();

          if (!insErr && insertedSf) {
            sfItem = insertedSf;
          }
        }

        if (!sfItem) continue;

        const mutation = await applyStockflowLedgerMutation(stockflowClient, sfItem, approvedQty, {
          reason: `Inward Approved #${requestNumber}${supplierName ? ` (${supplierName})` : ""}`,
          reference,
          source: "himgiribiller_inward",
        });

        if (!mutation.ok) {
          console.warn("[stockflow-inventory-bridge] Inward mutation warning:", mutation.error);
          continue;
        }

        await stockflowClient.from("audit_log").insert({
          action: "biller_inward_approved",
          entity: "items",
          entity_id: sfItem.id,
          details: {
            source: "himgiribiller",
            request_id: parsedBody.requestId || null,
            request_number: requestNumber,
            supplier_name: supplierName,
            approved_qty: approvedQty,
            damaged_qty: Number(it.damagedQty || 0),
            next_available: mutation.nextAvailable,
            sku: sfItem.sku,
            reference,
            actor_user_id: userRes.user.id,
          },
        });

        const updatedSellable = computeSellableStock(mutation.nextAvailable, sfItem.reserved_stock);
        if (linkedProduct?.id) {
          await billerAdmin
            .from("products")
            .update({
              stockflow_item_id: sfItem.id,
              track_in_stockflow: true,
              stockflow_reserved_stock: Number(sfItem.reserved_stock || 0),
              stock_quantity: updatedSellable,
              stockflow_synced_at: nowIso,
              updated_at: nowIso,
            })
            .eq("id", linkedProduct.id)
            .eq("org_id", primaryOrgId);
        }

        results.push({
          productId: linkedProduct?.id,
          stockflowItemId: sfItem.id,
          sku: sfItem.sku,
          nextAvailable: mutation.nextAvailable,
        });
      }

      return json({ ok: true, results, syncedAt: nowIso });
    }

    if (action === "push_stock_delta") {
      const rawAdjustments = Array.isArray(parsedBody.adjustments) ? parsedBody.adjustments : [];
      if (rawAdjustments.length === 0) {
        return json({ ok: true, pushedCount: 0, syncedAt: nowIso });
      }

      const { data: orgProducts } = await billerAdmin
        .from("products")
        .select("id, sku, name, item_kind, track_in_stockflow, stockflow_item_id")
        .eq("org_id", primaryOrgId);

      const byProductId = new Map<string, any>((orgProducts || []).map((p: any) => [p.id, p]));
      const bySku = new Map<string, any>(
        (orgProducts || [])
          .filter((p: any) => p.sku)
          .map((p: any) => [String(p.sku).trim().toLowerCase(), p])
      );

      const results: Array<{ stockflowItemId: string; sku: string; nextAvailable: number }> = [];

      for (const adj of rawAdjustments) {
        const delta = Number(adj?.delta || 0);
        if (!Number.isFinite(delta) || delta === 0) continue;

        const linkedProduct =
          (adj.productId ? byProductId.get(adj.productId) : null) ||
          (adj.sku ? bySku.get(String(adj.sku).trim().toLowerCase()) : null);

        if (linkedProduct && (linkedProduct.item_kind === "service" || (!linkedProduct.stockflow_item_id && linkedProduct.track_in_stockflow === false))) {
          continue;
        }

        const targetSfId = adj.stockflowItemId || linkedProduct?.stockflow_item_id || null;
        const targetSku = adj.sku || linkedProduct?.sku || null;

        let sfQuery = stockflowClient
          .from("items")
          .select("id, sku, name, available_stock, reserved_stock");

        if (targetSfId) {
          sfQuery = sfQuery.eq("id", targetSfId);
        } else if (targetSku) {
          sfQuery = sfQuery.eq("sku", targetSku);
        } else {
          continue;
        }

        const { data: sfItem, error: sfReadErr } = await sfQuery.maybeSingle();
        if (sfReadErr || !sfItem) continue;

        const currentAvail = Number(sfItem.available_stock || 0);
        const mutation = await applyStockflowLedgerMutation(stockflowClient, sfItem, delta, {
          reason: adj.reason || "invoice_stock_update",
          reference: adj.reference || undefined,
          source: "himgiribiller",
        });

        if (!mutation.ok) {
          console.warn("[stockflow-inventory-bridge] Failed updating Stockflow item:", mutation.error);
          continue;
        }

        await stockflowClient.from("audit_log").insert({
          action: "biller_stock_sync",
          entity: "items",
          entity_id: sfItem.id,
          details: {
            source: "himgiribiller",
            delta,
            previous_available: currentAvail,
            next_available: mutation.nextAvailable,
            sku: sfItem.sku,
            reason: adj.reason || "invoice_stock_update",
            reference: adj.reference || null,
            actor_user_id: userRes.user.id,
          },
        });

        const updatedSellable = computeSellableStock(mutation.nextAvailable, sfItem.reserved_stock);
        if (linkedProduct?.id) {
          await billerAdmin
            .from("products")
            .update({
              stockflow_item_id: sfItem.id,
              track_in_stockflow: true,
              stockflow_reserved_stock: Number(sfItem.reserved_stock || 0),
              stock_quantity: updatedSellable,
              stockflow_synced_at: nowIso,
              updated_at: nowIso,
            })
            .eq("id", linkedProduct.id)
            .eq("org_id", primaryOrgId);
        }

        results.push({
          stockflowItemId: sfItem.id,
          sku: sfItem.sku,
          nextAvailable: mutation.nextAvailable,
        });
      }

      return json({
        ok: true,
        pushedCount: results.length,
        results,
        syncedAt: nowIso,
      });
    }

    return json({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    console.error("[stockflow-inventory-bridge] error:", err);
    return json({ error: err instanceof Error ? err.message : "Unknown error" }, 500);
  }
});
