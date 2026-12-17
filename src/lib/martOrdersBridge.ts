import type { DocumentLineItem } from "@/types/documents";
import { inferLadderHsn } from "@/utils/bundlePricing";
import { calculateInvoiceBreakdown, isInterStateSupply } from "@/utils/invoiceCalculations";
import { normalizeMatchLabel } from "@/lib/stockflowInventorySync";
import {
  isTankProductOrLine,
  resolveStepsCount,
  resolveTankLitres,
} from "@/utils/stepPricing";
import { resolveProductItemKind, type ProductRecord } from "@/services/productsService";
import { STORE_METADATA } from "@/config/brand";

export type MartOrderStatus =
  | "pending"
  | "new"
  | "assigned"
  | "scheduled"
  | "processing"
  | "preparing"
  | "in_production"
  | "packed"
  | "out_for_delivery"
  | "dispatched"
  | "completed"
  | "delivered"
  | "cancelled";

export type StockflowStatus =
  | "new"
  | "assigned"
  | "scheduled"
  | "dispatched"
  | "delivered"
  | "cancelled";

export interface MartCustomBundleSubItem {
  id?: string;
  productId?: string;
  name?: string;
  productName?: string;
  sku?: string;
  hsnCode?: string;
  steps?: number;
  litres?: number;
  quantity: number;
  price?: number;
  unitPrice?: number;
  effectiveUnitPrice?: number;
  effectivePricePerStep?: number;
  discountPercent?: number;
  stepRateApplied?: number;
  litreRateApplied?: number;
}

export interface MartOrderItem {
  id?: string;
  productId?: string;
  name: string;
  quantity: number;
  price?: number;
  steps?: number;
  litres?: number;
  bundle_units?: number;
  bundleUnits?: number;
  totalLadderUnits?: number;
  baseUnitPrice?: number;
  discountedUnitPrice?: number;
  discountPercent?: number;
  stepRateApplied?: number;
  litreRateApplied?: number;
  taxMode?: "exclusive" | "inclusive";
  gstRate?: number;
  sku?: string;
  hsnCode?: string;
  isCustomBundle?: boolean;
  customBundleItems?: MartCustomBundleSubItem[];
}

export interface MartLiveOrder {
  id: string;
  order_number: string;
  user_id?: string | null;
  customer_name: string;
  customer_phone?: string;
  customer_email?: string;
  company_name?: string;
  gstin?: string;
  delivery_address: string;
  city?: string;
  state?: string;
  pincode?: string;
  items: MartOrderItem[];
  subtotal: number;
  discount: number;
  delivery_charge: number;
  total: number;
  payment_method: string;
  delivery_type: string;
  status: string;
  customer_step_rate?: number;
  customer_litre_rate?: number;
  pricing_snapshot?: {
    step_rate?: number;
    profile_step_rate?: number;
    litre_rate?: number;
    profile_litre_rate?: number;
    approval_status?: string | null;
  } | null;
  queue_position: number | null;
  orders_ahead: number;
  total_in_queue: number;
  estimated_minutes: number | null;
  assigned_foreman_id?: string | null;
  assigned_foreman_name?: string;
  foreman_remark?: string;
  stockflow_synced_at?: string | null;
  mart_created_at: string;
  mart_updated_at: string;
  synced_at: string;
  linked_document_id?: string | null;
  linked_network_invoice_id?: string | null;
}

export const ACTIVE_QUEUE_STATUSES = [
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

export function mapMartToStockflowStatus(status: string): StockflowStatus {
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
    case "en_route":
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

export function mapStockflowToMartStatus(status: string): MartOrderStatus {
  switch ((status || "").toLowerCase()) {
    case "new":
      return "pending";
    case "assigned":
      return "assigned";
    case "scheduled":
      return "scheduled";
    case "dispatched":
      return "out_for_delivery";
    case "delivered":
      return "completed";
    case "cancelled":
      return "cancelled";
    default:
      return "processing";
  }
}

export async function createMartSignature(
  body: string,
  timestamp: string,
  secret: string
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`));
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyMartSignature(
  body: string,
  timestamp: string | null,
  signature: string | null,
  secret: string,
  now = Date.now()
): Promise<boolean> {
  if (!timestamp || !signature || !secret) return false;
  const tsNum = Number(timestamp);
  if (Number.isNaN(tsNum)) return false;

  const tsMs = timestamp.length <= 10 ? tsNum * 1000 : tsNum;
  if (Math.abs(now - tsMs) > 5 * 60 * 1000) return false;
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

function matchCatalogProduct(
  candidate: { id?: string; productId?: string; sku?: string; name?: string },
  products: ProductRecord[]
): ProductRecord | undefined {
  if (products.length === 0) return undefined;

  const targetId = candidate.productId || candidate.id;
  if (targetId) {
    const byId = products.find((p) => p.id === targetId || p.stockflow_item_id === targetId);
    if (byId) return byId;
  }

  const skuKey = (candidate.sku || "").trim().toLowerCase();
  if (skuKey) {
    const bySku = products.find(
      (p) =>
        (p.sku || "").trim().toLowerCase() === skuKey ||
        (p.barcode || "").trim().toLowerCase() === skuKey
    );
    if (bySku) return bySku;
  }

  const rawName = (candidate.name || "").trim();
  if (!rawName) return undefined;

  const strippedName = rawName.split(" - ")[0].trim();
  const normFull = normalizeMatchLabel(rawName);
  const normStripped = normalizeMatchLabel(strippedName);

  return products.find((p) => {
    const pNorm = normalizeMatchLabel(p.name);
    return (normFull && pNorm === normFull) || (normStripped && pNorm === normStripped);
  });
}

function detectOrderTaxType(order: MartLiveOrder, rawItems: MartOrderItem[]): "exclusive" | "inclusive" {
  const explicitMode = rawItems.find((it) => it.taxMode === "exclusive" || it.taxMode === "inclusive")?.taxMode;
  if (explicitMode) return explicitMode;

  const subtotal = Number(order.subtotal || 0);
  const delivery = Number(order.delivery_charge || 0);
  const total = Number(order.total || 0);

  if (subtotal > 0 && total >= Math.round(subtotal * 1.15) + delivery - 2) {
    return "exclusive";
  }
  return "inclusive";
}

interface ExpandedOrderLine {
  productId?: string;
  productName: string;
  sku?: string;
  hsn: string;
  steps: number | null;
  stepRate: number | null;
  litres: number | null;
  litreRate: number | null;
  pricingMode: "manual" | "step_rate" | "litre_rate";
  quantity: number;
  rate: number;
  discountPercent: number;
  taxRate: number;
}

export function buildInvoiceDraftFromMartOrder(
  order: MartLiveOrder,
  sellerStateCode = STORE_METADATA.stateCode,
  options?: {
    products?: ProductRecord[];
    fallbackStepRate?: number;
    fallbackLitreRate?: number;
  }
) {
  const isInterState = isInterStateSupply(sellerStateCode, order.gstin || order.state);
  const products = options?.products || [];
  const rawItems: MartOrderItem[] =
    Array.isArray(order.items) && order.items.length > 0
      ? order.items
      : [{ name: "Himgiri Step Ladder Consignment", quantity: 1, price: order.total }];

  const defaultTaxType = detectOrderTaxType(order, rawItems);
  const orderStepRate =
    Number(order.customer_step_rate || 0) ||
    Number(order.pricing_snapshot?.step_rate || 0) ||
    Number(options?.fallbackStepRate || 0);
  const orderLitreRate =
    Number(order.customer_litre_rate || 0) ||
    Number(order.pricing_snapshot?.litre_rate || 0) ||
    Number(options?.fallbackLitreRate || 0);

  const expandedLines: ExpandedOrderLine[] = [];

  for (const it of rawItems) {
    const itemStepRate = Number(it.stepRateApplied || orderStepRate || 0);
    const itemLitreRate = Number(it.litreRateApplied || orderLitreRate || 0);
    const gstRate = Number(it.gstRate || 18);

    // 1. Expand custom multi-SKU Mart bundle into individual SKU invoice lines
    if (it.isCustomBundle && Array.isArray(it.customBundleItems) && it.customBundleItems.length > 0) {
      const bundleCount = Math.max(1, Number(it.quantity || 1));
      const activeSubItems = it.customBundleItems.filter((sub) => Number(sub.quantity || 0) > 0);

      for (const sub of activeSubItems) {
        const subName = (sub.name || sub.productName || "Himgiri Step Ladder").trim();
        const matchedProd = matchCatalogProduct(
          { id: sub.id, productId: sub.productId, sku: sub.sku, name: subName },
          products
        );
        const qty = Math.max(1, Number(sub.quantity || 1)) * bundleCount;
        const matchedKind = matchedProd ? resolveProductItemKind(matchedProd) : undefined;
        const isTank = isTankProductOrLine({
          productName: subName || matchedProd?.name,
          category: matchedProd?.category,
          itemKind: matchedKind,
          litres: sub.litres ?? matchedProd?.litres,
        });
        const litres = isTank
          ? resolveTankLitres(
              subName || matchedProd?.name,
              sub.litres ?? matchedProd?.litres,
              undefined,
              matchedProd?.category,
              matchedKind
            )
          : null;
        const steps = isTank
          ? null
          : resolveStepsCount(subName || matchedProd?.name, sub.steps ?? matchedProd?.steps);
        const subStepRate = Number(sub.stepRateApplied || itemStepRate || 0);
        const subLitreRate = Number(sub.litreRateApplied || itemLitreRate || 0);
        const hasUnitPrice = Number(sub.unitPrice || 0) > 0;
        const hasEffectiveUnit = Number(sub.effectiveUnitPrice || 0) > 0;

        let unitRate = 0;
        let discountPercent = Number(sub.discountPercent ?? it.discountPercent ?? 0);

        if (hasUnitPrice) {
          unitRate = Number(sub.unitPrice);
        } else if (isTank && litres && subLitreRate > 0) {
          unitRate = Math.round(litres * subLitreRate * 100) / 100;
        } else if (steps && subStepRate > 0) {
          unitRate = Math.round(steps * subStepRate * 100) / 100;
        } else if (hasEffectiveUnit) {
          unitRate = Number(sub.effectiveUnitPrice);
          discountPercent = 0;
        } else if (Number(sub.price || 0) > 0) {
          unitRate = Number(sub.price);
          discountPercent = 0;
        } else {
          unitRate = Number(matchedProd?.selling_price || 0);
        }

        expandedLines.push({
          productId: matchedProd?.id,
          productName: matchedProd?.name || subName,
          sku: sub.sku || matchedProd?.sku || undefined,
          hsn: sub.hsnCode || matchedProd?.hsn_code || inferLadderHsn(subName, matchedProd?.material),
          steps,
          stepRate: !isTank && subStepRate > 0 ? subStepRate : null,
          litres,
          litreRate: isTank && subLitreRate > 0 ? subLitreRate : null,
          pricingMode:
            isTank && litres && subLitreRate > 0
              ? "litre_rate"
              : steps && subStepRate > 0
              ? "step_rate"
              : "manual",
          quantity: qty,
          rate: unitRate,
          discountPercent,
          taxRate: gstRate,
        });
      }
      continue;
    }

    // 2. Expand single-product wholesale bundle (e.g. 20-Unit Bundle Pack) into per-ladder qty
    const bundleUnits = Number(it.bundleUnits || it.bundle_units || 0);
    if (bundleUnits > 1) {
      const bundleCount = Math.max(1, Number(it.quantity || 1));
      const actualQty = bundleCount * bundleUnits;
      const cleanName = it.name.split(" - ")[0].trim();
      const matchedProd = matchCatalogProduct(
        { id: it.id, productId: it.productId, sku: it.sku, name: cleanName || it.name },
        products
      );
      const steps = resolveStepsCount(it.name || matchedProd?.name, it.steps ?? matchedProd?.steps);
      const discountPercent = Number(it.discountPercent || 0);

      let unitRate = 0;
      if (Number(it.baseUnitPrice || 0) > 0) {
        unitRate = Number(it.baseUnitPrice);
      } else if (steps && itemStepRate > 0) {
        unitRate = Math.round(steps * itemStepRate * 100) / 100;
      } else if (Number(it.discountedUnitPrice || 0) > 0) {
        const discFactor = discountPercent > 0 && discountPercent < 100 ? 1 - discountPercent / 100 : 1;
        unitRate = Math.round((Number(it.discountedUnitPrice) / discFactor) * 100) / 100;
      } else {
        const bundleNetPrice = Number(it.price || 0);
        const discFactor = discountPercent > 0 && discountPercent < 100 ? 1 - discountPercent / 100 : 1;
        unitRate = Math.round(((bundleNetPrice / bundleUnits) / discFactor) * 100) / 100;
      }

      expandedLines.push({
        productId: matchedProd?.id,
        productName: matchedProd?.name || cleanName || it.name,
        sku: it.sku || matchedProd?.sku || undefined,
        hsn: it.hsnCode || matchedProd?.hsn_code || inferLadderHsn(it.name, matchedProd?.material),
        steps,
        stepRate: itemStepRate > 0 ? itemStepRate : null,
        litres: null,
        litreRate: null,
        pricingMode: steps && itemStepRate > 0 ? "step_rate" : "manual",
        quantity: actualQty,
        rate: unitRate,
        discountPercent,
        taxRate: gstRate,
      });
      continue;
    }

    // 3. Standard single item
    const matchedProd = matchCatalogProduct(
      { id: it.id, productId: it.productId, sku: it.sku, name: it.name },
      products
    );
    const qty = Math.max(1, Number(it.quantity || 1));
    const matchedKind = matchedProd ? resolveProductItemKind(matchedProd) : undefined;
    const isTank = isTankProductOrLine({
      productName: it.name || matchedProd?.name,
      category: matchedProd?.category,
      itemKind: matchedKind,
      litres: it.litres ?? matchedProd?.litres,
    });
    const litres = isTank
      ? resolveTankLitres(
          it.name || matchedProd?.name,
          it.litres ?? matchedProd?.litres,
          undefined,
          matchedProd?.category,
          matchedKind
        )
      : null;
    const steps = isTank
      ? null
      : resolveStepsCount(it.name || matchedProd?.name, it.steps ?? matchedProd?.steps);
    const unitRate =
      Number(it.price || 0) > 0
        ? Number(it.price)
        : isTank && litres && itemLitreRate > 0
        ? Math.round(litres * itemLitreRate * 100) / 100
        : steps && itemStepRate > 0
        ? Math.round(steps * itemStepRate * 100) / 100
        : Number(matchedProd?.selling_price || 0);

    expandedLines.push({
      productId: matchedProd?.id,
      productName: matchedProd?.name || it.name,
      sku: it.sku || matchedProd?.sku || undefined,
      hsn: it.hsnCode || matchedProd?.hsn_code || inferLadderHsn(it.name, matchedProd?.material),
      steps,
      stepRate: !isTank && itemStepRate > 0 ? itemStepRate : null,
      litres,
      litreRate: isTank && itemLitreRate > 0 ? itemLitreRate : null,
      pricingMode:
        isTank && litres && itemLitreRate > 0
          ? "litre_rate"
          : steps && itemStepRate > 0
          ? "step_rate"
          : "manual",
      quantity: qty,
      rate: unitRate,
      discountPercent: Number(it.discountPercent || 0),
      taxRate: gstRate,
    });
  }

  // Only pass overallDiscountValue if order.discount is an extra coupon/order-level
  // deduction not already baked into the bundle item prices.
  const lineNetSum = expandedLines.reduce(
    (sum, l) => sum + l.quantity * l.rate * (1 - (l.discountPercent || 0) / 100),
    0
  );
  const rawOrderDiscount = Number(order.discount || 0);
  const orderSubtotal = Number(order.subtotal || 0);
  const shouldApplyOverallDiscount =
    rawOrderDiscount > 0 &&
    orderSubtotal > 0 &&
    Math.abs(lineNetSum - rawOrderDiscount - orderSubtotal) <= 2;

  const calc = calculateInvoiceBreakdown({
    items: expandedLines.map((l) => ({
      quantity: l.quantity,
      rate: l.rate,
      discountPercent: l.discountPercent,
      discountAmount: 0,
      taxRate: l.taxRate,
      taxType: defaultTaxType,
    })),
    defaultTaxType,
    overallDiscountType: "flat",
    overallDiscountValue: shouldApplyOverallDiscount ? rawOrderDiscount : 0,
    showAdditionalCharges: Number(order.delivery_charge || 0) > 0,
    additionalChargesAmount: Number(order.delivery_charge || 0),
    autoRoundOff: true,
    manualRoundOff: 0,
    isInterState,
  });

  const lineItems: DocumentLineItem[] = expandedLines.map((l, idx) => {
    const r = calc.recalculatedItems[idx];
    return {
      id: `mart-item-${idx}-${Date.now()}`,
      productId: l.productId,
      productName: l.productName,
      sku: l.sku,
      hsn: l.hsn,
      steps: l.steps,
      stepRate: l.stepRate,
      litres: l.litres,
      litreRate: l.litreRate,
      pricingMode: l.pricingMode,
      quantity: l.quantity,
      unit: "PCS",
      rate: l.rate,
      taxType: defaultTaxType,
      discountPercent: r?.discountPercent || 0,
      discountAmount: r?.discountAmount || 0,
      taxRate: l.taxRate,
      taxableAmount: r?.taxableAmount || 0,
      cgstAmount: r?.cgstAmount || 0,
      sgstAmount: r?.sgstAmount || 0,
      igstAmount: r?.igstAmount || 0,
      lineTotal: r?.lineTotal || 0,
    };
  });

  return {
    items: lineItems,
    totals: calc.totals,
    isInterState,
    defaultTaxType,
    effectiveStepRate: orderStepRate,
    effectiveLitreRate: orderLitreRate,
  };
}
