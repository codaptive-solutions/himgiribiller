import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { inferLadderHsn } from "@/utils/bundlePricing";
import type { ProductRecord } from "@/services/productsService";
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
  category?: string | null;
}

export interface StockflowDeltaAdjustment {
  productId?: string;
  stockflowItemId?: string;
  sku?: string;
  delta: number;
  reason?: string;
  reference?: string;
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

export function buildStockflowProductPayload(
  orgId: string,
  sfItem: StockflowFinishedItem,
  existing?: ProductRecord
): Partial<ProductRecord> {
  const material = existing?.material || inferLadderMaterial(sfItem.name, sfItem.model, sfItem.variant);
  const steps = existing?.steps ?? inferLadderSteps(sfItem.name, sfItem.variant);
  const sellableStock = computeSellableStock(sfItem.available_stock, sfItem.reserved_stock);
  const minStock = Math.max(0, Number(sfItem.min_stock || 0));

  return {
    org_id: orgId,
    name: sfItem.name,
    sku: sfItem.sku || existing?.sku || "",
    hsn_code: existing?.hsn_code || inferLadderHsn(sfItem.name, material),
    category: sfItem.category || existing?.category || "Step Ladders",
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
    .filter((it) => Number(it.quantity || 0) > 0 && Boolean(it.productId || it.sku))
    .map((it) => ({
      productId: it.productId || undefined,
      sku: it.sku || undefined,
      delta: stockMultiplier * Number(it.quantity),
      reason: docType,
      reference: documentNumber || undefined,
    }));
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
