import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { inferLadderHsn } from "@/utils/bundlePricing";

export type ProductItemKind =
  | "finished"
  | "assembly"
  | "component"
  | "raw_material"
  | "general"
  | "service"
  | "tank";

export const PRODUCT_ITEM_KIND_LABELS: Record<ProductItemKind, string> = {
  finished: "Finished Ladder",
  assembly: "Ladder Assembly",
  component: "Component",
  raw_material: "Raw Material",
  general: "Non-Ladder / General",
  service: "Service",
  tank: "Water Tank",
};

export function resolveProductItemKind(
  product?: Partial<Pick<ProductRecord, "item_kind" | "category" | "steps" | "litres" | "stockflow_item_id">> | null
): ProductItemKind {
  if (product?.item_kind) return product.item_kind;
  const cat = (product?.category || "").trim().toLowerCase();
  if (cat === "services" || cat === "service") return "service";
  if (cat.includes("component") || cat.includes("spare") || cat.includes("fitting")) return "component";
  if (cat.includes("raw")) return "raw_material";
  if (product?.steps != null || product?.stockflow_item_id) return "finished";
  if (cat.includes("ladder")) return "finished";
  if (product?.litres != null || cat.includes("tank")) return "tank";
  return "general";
}

export function isLadderItemKind(kind?: ProductItemKind | null): boolean {
  return kind === "finished" || kind === "assembly";
}

export function isTankItemKind(kind?: ProductItemKind | null): boolean {
  return kind === "tank";
}

export function isComponentOrRawKind(kind?: ProductItemKind | null): boolean {
  return kind === "component" || kind === "raw_material";
}

export interface ProductRecord {
  id: string;
  org_id: string;
  name: string;
  sku: string;
  barcode: string;
  hsn_code: string;
  category: string;
  item_kind?: ProductItemKind;
  track_in_stockflow?: boolean;
  material: string;
  steps?: number | null;
  litres?: number | null;
  unit: string;
  alt_unit?: string | null;
  alt_unit_conversion?: number | null;
  purchase_price: number;
  selling_price: number;
  mrp: number;
  gst_rate: number;
  stock_quantity: number;
  low_stock_alert: number;
  is_active: boolean;
  stockflow_item_id?: string | null;
  stockflow_reserved_stock?: number | null;
  stockflow_synced_at?: string | null;
  created_at?: string;
}

const LOCAL_PRODUCTS_PREFIX = "himgiri_biller_products_";

export function getLocalCachedProducts(orgId: string): ProductRecord[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_PRODUCTS_PREFIX}${orgId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setLocalCachedProducts(orgId: string, products: ProductRecord[]) {
  try {
    localStorage.setItem(`${LOCAL_PRODUCTS_PREFIX}${orgId}`, JSON.stringify(products));
  } catch {
    // ignore
  }
}

export function notifyStockUpdated(orgId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("himgiri_stock_updated", { detail: { orgId } }));
  }
}

export const productsService = {
  async list(orgId: string): Promise<ProductRecord[]> {
    if (!orgId) return [];
    if (!isSupabaseConfigured) return getLocalCachedProducts(orgId);

    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("name", { ascending: true });

    if (error) {
      console.warn("[productsService] Falling back to local cache:", error.message);
      return getLocalCachedProducts(orgId);
    }

    const rows = (data || []) as ProductRecord[];
    setLocalCachedProducts(orgId, rows);
    return rows;
  },

  async create(
    orgId: string,
    input: Partial<ProductRecord> & { name: string }
  ): Promise<ProductRecord> {
    const resolvedKind = input.item_kind || resolveProductItemKind(input);
    const payload = {
      org_id: orgId,
      name: input.name.trim(),
      sku: input.sku || `HL-${Date.now().toString(36).toUpperCase()}`,
      barcode: input.barcode || "",
      hsn_code: input.hsn_code || inferLadderHsn(input.name, input.material),
      category:
        input.category ||
        (resolvedKind === "service"
          ? "Services"
          : resolvedKind === "tank"
          ? "Water Tanks"
          : isLadderItemKind(resolvedKind)
          ? "Ladders"
          : "General"),
      item_kind: resolvedKind,
      track_in_stockflow: Boolean(input.track_in_stockflow || input.stockflow_item_id),
      material: input.material || "",
      steps: input.steps ?? null,
      ...(input.litres != null ? { litres: Number(input.litres) } : {}),
      unit: (input.unit || "PCS").toUpperCase(),
      alt_unit: input.alt_unit || null,
      alt_unit_conversion: input.alt_unit_conversion ?? null,
      purchase_price: Number(input.purchase_price || 0),
      selling_price: Number(input.selling_price || 0),
      mrp: Number(input.mrp || input.selling_price || 0),
      gst_rate: Number(input.gst_rate ?? 18),
      stock_quantity: resolvedKind === "service" ? 0 : Number(input.stock_quantity || 0),
      low_stock_alert: Number(input.low_stock_alert ?? 5),
      stockflow_item_id: input.stockflow_item_id ?? null,
      is_active: true,
    };

    if (!isSupabaseConfigured) {
      const localProd: ProductRecord = {
        ...payload,
        id: `local-prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        created_at: new Date().toISOString(),
      };
      const existing = getLocalCachedProducts(orgId);
      setLocalCachedProducts(orgId, [localProd, ...existing]);
      notifyStockUpdated(orgId);
      return localProd;
    }

    const { data, error } = await supabase
      .from("products")
      .insert(payload)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to create product");
    }

    const existing = getLocalCachedProducts(orgId);
    setLocalCachedProducts(orgId, [data as ProductRecord, ...existing]);
    notifyStockUpdated(orgId);
    return data as ProductRecord;
  },

  async update(orgId: string, id: string, patch: Partial<ProductRecord>): Promise<ProductRecord> {
    if (!isSupabaseConfigured || id.startsWith("local-prod-")) {
      const existing = getLocalCachedProducts(orgId);
      const found = existing.find((p) => p.id === id);
      const updated: ProductRecord = {
        ...(found || {
          id,
          org_id: orgId,
          name: patch.name || "Product",
          sku: "",
          barcode: "",
          hsn_code: "76169990",
          category: "General",
          material: "",
          unit: "PCS",
          purchase_price: 0,
          selling_price: 0,
          mrp: 0,
          gst_rate: 18,
          stock_quantity: 0,
          low_stock_alert: 5,
          is_active: true,
        }),
        ...patch,
      };
      setLocalCachedProducts(
        orgId,
        found ? existing.map((p) => (p.id === id ? updated : p)) : [updated, ...existing]
      );
      notifyStockUpdated(orgId);
      return updated;
    }

    const { data, error } = await supabase
      .from("products")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("org_id", orgId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to update product");
    }
    const existing = getLocalCachedProducts(orgId);
    if (existing.some((p) => p.id === id)) {
      setLocalCachedProducts(
        orgId,
        existing.map((p) => (p.id === id ? (data as ProductRecord) : p))
      );
    }
    notifyStockUpdated(orgId);
    return data as ProductRecord;
  },

  async delete(orgId: string, id: string): Promise<void> {
    if (!orgId || !id) return;

    const cached = getLocalCachedProducts(orgId).filter((p) => p.id !== id);
    setLocalCachedProducts(orgId, cached);

    if (!isSupabaseConfigured || id.startsWith("local-prod-")) {
      notifyStockUpdated(orgId);
      return;
    }

    const { error } = await supabase
      .from("products")
      .delete()
      .eq("id", id)
      .eq("org_id", orgId);

    if (error) {
      const { error: softErr } = await supabase
        .from("products")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("org_id", orgId);
      if (softErr) throw new Error(softErr.message || error.message);
    }

    notifyStockUpdated(orgId);
  },

  async adjustStock(orgId: string, productId: string, delta: number): Promise<number> {
    if (!isSupabaseConfigured || productId.startsWith("local-prod-")) {
      const existing = getLocalCachedProducts(orgId);
      let nextVal = 0;
      const updated = existing.map((p) => {
        if (p.id !== productId) return p;
        nextVal = Math.max(0, Number(p.stock_quantity || 0) + Number(delta || 0));
        return { ...p, stock_quantity: nextVal };
      });
      setLocalCachedProducts(orgId, updated);
      notifyStockUpdated(orgId);
      return nextVal;
    }

    const { data, error } = await supabase.rpc("adjust_product_stock", {
      p_org_id: orgId,
      p_product_id: productId,
      p_delta: delta,
    });
    if (error) {
      console.warn("[productsService] adjustStock error:", error.message);
      return 0;
    }
    notifyStockUpdated(orgId);
    return Number(data || 0);
  },

  async seedHimgiriCatalog(orgId: string): Promise<number> {
    const starterLadders: Array<Partial<ProductRecord> & { name: string }> = [
      { name: "Himgiri 4-Step Iron Fold Ladder", sku: "HL-IRN-4", hsn_code: "73269099", material: "Iron / Carbon Steel", steps: 4, selling_price: 1850, purchase_price: 1400, mrp: 2499, gst_rate: 18, stock_quantity: 40 },
      { name: "Himgiri 5-Step Iron Fold Ladder", sku: "HL-IRN-5", hsn_code: "73269099", material: "Iron / Carbon Steel", steps: 5, selling_price: 2250, purchase_price: 1720, mrp: 2999, gst_rate: 18, stock_quantity: 35 },
      { name: "Himgiri 6-Step Iron Fold Ladder", sku: "HL-IRN-6", hsn_code: "73269099", material: "Iron / Carbon Steel", steps: 6, selling_price: 2650, purchase_price: 2050, mrp: 3599, gst_rate: 18, stock_quantity: 30 },
      { name: "Himgiri 5-Step Aluminium Heavy-Duty Ladder", sku: "HL-ALU-5", hsn_code: "76169990", material: "High-Grade Aluminium Alloy", steps: 5, selling_price: 3450, purchase_price: 2700, mrp: 4599, gst_rate: 18, stock_quantity: 25 },
      { name: "Himgiri 6-Step Aluminium Heavy-Duty Ladder", sku: "HL-ALU-6", hsn_code: "76169990", material: "High-Grade Aluminium Alloy", steps: 6, selling_price: 3950, purchase_price: 3100, mrp: 5299, gst_rate: 18, stock_quantity: 25 },
      { name: "Himgiri 7-Step Aluminium Heavy-Duty Ladder", sku: "HL-ALU-7", hsn_code: "76169990", material: "High-Grade Aluminium Alloy", steps: 7, selling_price: 4550, purchase_price: 3600, mrp: 5999, gst_rate: 18, stock_quantity: 20 },
    ];

    let inserted = 0;
    for (const item of starterLadders) {
      await this.create(orgId, item);
      inserted++;
    }
    return inserted;
  },
};
