import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { inferLadderHsn } from "@/utils/bundlePricing";
import type { ProductItemKind, ProductRecord } from "@/services/productsService";
import { isLadderItemKind, resolveProductItemKind } from "@/services/productsService";
import type { DocumentLineItem, DocumentType } from "@/types/documents";

export interface StockflowFinishedItem {
  id: string;
  sku: string;
  name: string;
  kind: string;
  unit?: string | null;
  available_stock?: number | null;
  reserved_stock?: number | null;
  min_stock?: number | null;
  approved?: boolean | null;
  model?: string | null;
  variant?: string | null;
  specifications?: string | null;
  description?: string | null;
  category?: string | null;
}

export interface MartPriceRecord {
  id: string;
  name: string;
  barcode?: string | null;
  price?: number | null;
  sale_price?: number | null;
  mrp?: number | null;
}

export interface ResolvedItemPricing {
  sellingPrice: number;
  purchasePrice: number;
  mrp: number;
}

export interface StockflowDeltaAdjustment {
  productId?: string;
  stockflowItemId?: string;
  sku?: string;
  delta: number;
  reason?: string;
  reference?: string;
}

export function normalizeMatchLabel(value: string | null | undefined): string {
  return (value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[–—-]/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractPricingFromSpecifications(
  specifications?: string | null,
  description?: string | null
): ResolvedItemPricing {
  const combined = `${specifications || ""}\n${description || ""}`.trim();
  if (!combined) return { sellingPrice: 0, purchasePrice: 0, mrp: 0 };

  if (combined.startsWith("{")) {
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
      // Ignore non-JSON specifications text
    }
  }

  return { sellingPrice: 0, purchasePrice: 0, mrp: 0 };
}

export function resolveStockflowPricing(
  sfItem: Pick<StockflowFinishedItem, "id" | "sku" | "name" | "specifications" | "description">,
  martProducts: MartPriceRecord[],
  explicitMappings: Array<{ stockflowItemId: string; martProductId: string }> = []
): ResolvedItemPricing {
  const martById = new Map(martProducts.map((p) => [p.id, p]));
  const mappedId = explicitMappings.find((m) => m.stockflowItemId === sfItem.id)?.martProductId;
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

  return extractPricingFromSpecifications(sfItem.specifications, sfItem.description);
}

export function computeSellableStock(
  availableStock: number | null | undefined,
  reservedStock: number | null | undefined
): number {
  const avail = Number(availableStock || 0);
  const reserved = Number(reservedStock || 0);
  if (!Number.isFinite(avail)) return 0;
  return Math.max(0, Number((avail - (Number.isFinite(reserved) ? reserved : 0)).toFixed(2)));
}

export function inferLadderMaterial(
  name: string,
  model?: string | null,
  variant?: string | null
): string {
  const haystack = `${name} ${model || ""} ${variant || ""}`.toLowerCase();
  if (haystack.includes("iron") || haystack.includes("steel") || haystack.includes("ms ")) {
    return "Iron";
  }
  if (haystack.includes("fiberglass") || haystack.includes("frp")) {
    return "Fiberglass";
  }
  return "Aluminium";
}

export function inferLadderSteps(name: string, variant?: string | null): number | null {
  const match = `${name} ${variant || ""}`.match(/(\d+)\s*[- ]?\s*step/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function matchBillerProduct(
  sfItem: Pick<StockflowFinishedItem, "id" | "sku" | "name">,
  products: ProductRecord[]
): ProductRecord | undefined {
  const byStockflowId = products.find(
    (p) => p.stockflow_item_id && p.stockflow_item_id === sfItem.id
  );
  if (byStockflowId) return byStockflowId;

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

export function normalizeStockflowKind(kind?: string | null): ProductItemKind {
  const clean = String(kind || "").trim().toLowerCase();
  if (clean === "assembly") return "assembly";
  if (clean === "component") return "component";
  if (clean === "raw_material") return "raw_material";
  return "finished";
}

export function buildStockflowProductPayload(
  orgId: string,
  sfItem: StockflowFinishedItem,
  existing?: ProductRecord
): Partial<ProductRecord> {
  const itemKind = normalizeStockflowKind(sfItem.kind);
  const isLadder = isLadderItemKind(itemKind);
  const material = isLadder
    ? existing?.material || inferLadderMaterial(sfItem.name, sfItem.model, sfItem.variant)
    : existing?.material || "";
  const steps = isLadder
    ? existing?.steps ?? inferLadderSteps(sfItem.name, sfItem.variant)
    : null;
  const sellableStock = computeSellableStock(sfItem.available_stock, sfItem.reserved_stock);
  const minStock = Math.max(0, Number(sfItem.min_stock || 0));
  const defaultCategory = isLadder
    ? "Step Ladders"
    : itemKind === "raw_material"
    ? "Raw Materials"
    : "Components & Parts";

  return {
    org_id: orgId,
    name: sfItem.name,
    sku: sfItem.sku || existing?.sku || "",
    hsn_code: existing?.hsn_code || inferLadderHsn(sfItem.name, material),
    category: sfItem.category || existing?.category || defaultCategory,
    item_kind: itemKind,
    track_in_stockflow: true,
    material,
    steps,
    unit: existing?.unit || String(sfItem.unit || "PCS").trim().toUpperCase() || "PCS",
    purchase_price: existing?.purchase_price ?? 0,
    selling_price: existing?.selling_price ?? 0,
    mrp: existing?.mrp ?? 0,
    gst_rate: existing?.gst_rate ?? 18,
    stock_quantity: sellableStock,
    low_stock_alert: minStock > 0 ? minStock : existing?.low_stock_alert ?? 5,
    is_active: sfItem.approved !== false,
    stockflow_item_id: sfItem.id,
    stockflow_reserved_stock: Math.max(0, Number(sfItem.reserved_stock || 0)),
  };
}

export function buildStockDeltasForDocument(
  docType: DocumentType,
  items: DocumentLineItem[],
  documentNumber?: string
): StockflowDeltaAdjustment[] {
  const stockMultiplier =
    docType === "sales_invoice" || docType === "purchase_return"
      ? -1
      : docType === "purchase_invoice" || docType === "sales_return"
      ? 1
      : 0;

  if (stockMultiplier === 0) return [];

  return items
    .filter(
      (it) =>
        Number(it.quantity || 0) > 0 &&
        it.itemKind !== "service" &&
        it.trackInStockflow !== false &&
        Boolean(it.productId || it.sku)
    )
    .map((it) => ({
      productId: it.productId || undefined,
      sku: it.sku || undefined,
      delta: stockMultiplier * Number(it.quantity),
      reason: docType,
      reference: documentNumber || undefined,
    }));
}

export interface InwardStockflowApprovalItem {
  productId?: string;
  stockflowItemId?: string | null;
  productName: string;
  sku?: string;
  unit?: string;
  itemKind?: ProductItemKind;
  approvedQty: number;
  damagedQty?: number;
  unitPrice?: number;
}

export async function approveInwardRequestInStockflow(params: {
  orgId: string;
  requestId: string;
  requestNumber: string;
  supplierName?: string;
  reference?: string;
  items: InwardStockflowApprovalItem[];
}): Promise<{
  ok: boolean;
  results: Array<{ productId?: string; stockflowItemId: string; sku: string; nextAvailable: number }>;
  error?: string;
}> {
  if (!isSupabaseConfigured || typeof navigator === "undefined" || !navigator.onLine) {
    return { ok: false, results: [], error: "Offline or Supabase not configured" };
  }

  try {
    const { data: orgRow } = await supabase
      .from("organizations")
      .select("is_primary_seller")
      .eq("id", params.orgId)
      .maybeSingle();

    if (!orgRow?.is_primary_seller) {
      return { ok: false, results: [], error: "Only primary seller orgs sync with StockFlow warehouse" };
    }

    const { data, error } = await supabase.functions.invoke("stockflow-inventory-bridge", {
      body: {
        action: "approve_inward_to_stockflow",
        requestId: params.requestId,
        requestNumber: params.requestNumber,
        supplierName: params.supplierName || "",
        reference: params.reference || params.requestNumber,
        items: params.items.map((it) => ({
          ...it,
          itemKind: it.itemKind || resolveProductItemKind({}),
        })),
      },
    });

    if (error) return { ok: false, results: [], error: error.message };
    if (data?.error) return { ok: false, results: [], error: data.error };
    return { ok: true, results: Array.isArray(data?.results) ? data.results : [] };
  } catch (err) {
    return {
      ok: false,
      results: [],
      error: err instanceof Error ? err.message : "Failed syncing inward request to StockFlow",
    };
  }
}

export async function pushStockDeltasToStockflow(
  orgId: string,
  docType: DocumentType,
  items: DocumentLineItem[],
  documentNumber?: string
): Promise<boolean> {
  if (!isSupabaseConfigured || typeof navigator === "undefined" || !navigator.onLine) {
    return false;
  }

  const adjustments = buildStockDeltasForDocument(docType, items, documentNumber);
  if (adjustments.length === 0) return false;

  try {
    const { data: orgRow } = await supabase
      .from("organizations")
      .select("is_primary_seller")
      .eq("id", orgId)
      .maybeSingle();

    if (!orgRow?.is_primary_seller) {
      return false;
    }

    const { error } = await supabase.functions.invoke("stockflow-inventory-bridge", {
      body: {
        action: "push_stock_delta",
        adjustments,
      },
    });

    if (error) {
      console.warn("[stockflowInventorySync] push_stock_delta error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[stockflowInventorySync] push_stock_delta failed:", err);
    return false;
  }
}
