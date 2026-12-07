import { describe, it, expect } from "vitest";
import {
  computeSellableStock,
  inferLadderMaterial,
  inferLadderSteps,
  matchBillerProduct,
  buildStockflowProductPayload,
  buildStockDeltasForDocument,
  resolveStockflowPricing,
  type StockflowFinishedItem,
  type MartPriceRecord,
} from "@/lib/stockflowInventorySync";
import type { ProductRecord } from "@/services/productsService";

const baseProduct: ProductRecord = {
  id: "prod-1",
  org_id: "org-1",
  name: "Himgiri 5-Step Aluminium Ladder",
  sku: "HM-ALU-5",
  barcode: "",
  hsn_code: "76169990",
  category: "Step Ladders",
  material: "Aluminium",
  steps: 5,
  unit: "PCS",
  purchase_price: 900,
  selling_price: 1450,
  mrp: 1799,
  gst_rate: 18,
  stock_quantity: 12,
  low_stock_alert: 5,
  is_active: true,
};

describe("Stockflow Finished Ladder Inventory Sync", () => {
  it("computes sellable stock as available minus reserved floored at zero", () => {
    expect(computeSellableStock(50, 8)).toBe(42);
    expect(computeSellableStock(5, 12)).toBe(0);
    expect(computeSellableStock(undefined, 3)).toBe(0);
    expect(computeSellableStock(14.5, 2.25)).toBe(12.25);
  });

  it("infers ladder material and step counts from item metadata", () => {
    expect(inferLadderMaterial("Himgiri Heavy Duty Iron 6-Step Ladder")).toBe("Iron");
    expect(inferLadderMaterial("Himgiri 4 Step Fiberglass Ladder")).toBe("Fiberglass");
    expect(inferLadderMaterial("Himgiri Telescopic Ladder")).toBe("Aluminium");
    expect(inferLadderSteps("Himgiri 7-Step MS Iron Ladder")).toBe(7);
    expect(inferLadderSteps("Himgiri Heavy Platform Ladder", "9 Step")).toBe(9);
    expect(inferLadderSteps("Himgiri Platform Stool")).toBeNull();
  });

  it("matches existing Biller products by stockflow_item_id, then SKU, then name", () => {
    const products: ProductRecord[] = [
      { ...baseProduct, id: "prod-by-id", sku: "OLD-SKU", stockflow_item_id: "sf-100" },
      { ...baseProduct, id: "prod-by-sku", sku: "HM-IRON-4", name: "Four Step Iron" },
      { ...baseProduct, id: "prod-by-name", sku: "DIFFERENT", name: "Himgiri 6-Step Stepladder" },
    ];

    expect(
      matchBillerProduct({ id: "sf-100", sku: "HM-IRON-4", name: "Four Step Iron" }, products)?.id
    ).toBe("prod-by-id");
    expect(
      matchBillerProduct({ id: "sf-200", sku: "hm-iron-4", name: "Unrelated Name" }, products)?.id
    ).toBe("prod-by-sku");
    expect(
      matchBillerProduct({ id: "sf-300", sku: "NEW-SKU", name: " himgiri 6-step stepladder " }, products)?.id
    ).toBe("prod-by-name");
    expect(
      matchBillerProduct({ id: "sf-999", sku: "NOPE", name: "Unknown" }, products)
    ).toBeUndefined();
  });

  it("builds upsert payload preserving existing commercial prices and inferring new iron HSN", () => {
    const sfItem: StockflowFinishedItem = {
      id: "sf-iron-6",
      sku: "HM-IR-6",
      name: "Himgiri 6-Step Iron Ladder",
      kind: "finished",
      unit: "pcs",
      available_stock: 30,
      reserved_stock: 6,
      min_stock: 10,
      approved: true,
    };

    const newPayload = buildStockflowProductPayload("org-1", sfItem);
    expect(newPayload.hsn_code).toBe("73269099");
    expect(newPayload.material).toBe("Iron");
    expect(newPayload.steps).toBe(6);
    expect(newPayload.stock_quantity).toBe(24);
    expect(newPayload.stockflow_reserved_stock).toBe(6);
    expect(newPayload.low_stock_alert).toBe(10);

    const updatePayload = buildStockflowProductPayload("org-1", sfItem, baseProduct);
    expect(updatePayload.selling_price).toBe(1450);
    expect(updatePayload.hsn_code).toBe("76169990");
    expect(updatePayload.stock_quantity).toBe(24);
  });

  it("builds stock delta adjustments for sales, returns, and non-posting drafts", () => {
    const lineItems = [
      {
        productId: "prod-1",
        productName: "Himgiri 5-Step Aluminium Ladder",
        sku: "HM-ALU-5",
        hsn: "76169990",
        quantity: 4,
        unit: "PCS",
        rate: 1450,
        taxRate: 18,
        taxableAmount: 5800,
        cgstAmount: 522,
        sgstAmount: 522,
        igstAmount: 0,
        lineTotal: 6844,
      },
    ];

    expect(buildStockDeltasForDocument("sales_invoice", lineItems, "INV-2026-010")).toEqual([
      {
        productId: "prod-1",
        sku: "HM-ALU-5",
        delta: -4,
        reason: "sales_invoice",
        reference: "INV-2026-010",
      },
    ]);

    expect(buildStockDeltasForDocument("sales_return", lineItems, "SR-001")).toEqual([
      {
        productId: "prod-1",
        sku: "HM-ALU-5",
        delta: 4,
        reason: "sales_return",
        reference: "SR-001",
      },
    ]);

    expect(buildStockDeltasForDocument("quotation", lineItems, "QT-001")).toEqual([]);
  });

  it("resolves pricing from Mart explicit mapping, SKU barcode, or Stockflow JSON specs", () => {
    const martProducts: MartPriceRecord[] = [
      { id: "m-1", name: "Himgiri Smart Buy 5 Step Iron Ladder", barcode: "NYR-HIM-IR-05", price: 3250, mrp: 5999 },
      { id: "m-2", name: "Himgiri Star 10 Step Ladder Blue", barcode: "HIM-10S-BGI", price: 6500, sale_price: 5900, mrp: 8999 },
    ];

    expect(
      resolveStockflowPricing(
        { id: "sf-1", sku: "HIM-5S-BGI", name: "HIMGIRI STAR 5 STEP LADDER BLUE" },
        martProducts,
        [{ stockflowItemId: "sf-1", martProductId: "m-1" }]
      )
    ).toEqual({ sellingPrice: 3250, purchasePrice: 0, mrp: 5999 });

    expect(
      resolveStockflowPricing(
        { id: "sf-2", sku: "HIM-10S-BGI", name: "Custom Label" },
        martProducts
      )
    ).toEqual({ sellingPrice: 5900, purchasePrice: 0, mrp: 8999 });

    expect(
      resolveStockflowPricing(
        {
          id: "sf-3",
          sku: "HIM-8S-BGI",
          name: "HIMGIRI STAR 8 STEP LADDER BLUE",
          specifications: JSON.stringify({ selling_price: 4950, purchase_price: 3800, mrp: 6999 }),
        },
        martProducts
      )
    ).toEqual({ sellingPrice: 4950, purchasePrice: 3800, mrp: 6999 });
  });

  it("classifies synced components/raw materials without forcing ladder steps", () => {
    const sfComponent: StockflowFinishedItem = {
      id: "sf-comp-1",
      sku: "CMP-RUB-SHOE",
      name: "Non-Slip Rubber Shoe Cap",
      kind: "component",
      unit: "PCS",
      available_stock: 500,
      reserved_stock: 50,
      min_stock: 100,
      approved: true,
    };

    const payload = buildStockflowProductPayload("org-1", sfComponent);
    expect(payload.item_kind).toBe("component");
    expect(payload.track_in_stockflow).toBe(true);
    expect(payload.steps).toBeNull();
    expect(payload.category).toBe("Components & Parts");
    expect(payload.stock_quantity).toBe(450);
  });

  it("skips services and untracked general items when building StockFlow deltas", () => {
    const mixedLines = [
      {
        id: "l-1",
        productId: "prod-1",
        productName: "5-Step Ladder",
        sku: "HM-ALU-5",
        itemKind: "finished" as const,
        trackInStockflow: true,
        quantity: 2,
        unit: "PCS",
        rate: 1500,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 18,
        taxableAmount: 3000,
        cgstAmount: 270,
        sgstAmount: 270,
        igstAmount: 0,
        lineTotal: 3540,
      },
      {
        id: "l-2",
        productId: "prod-srv",
        productName: "Freight Delivery Service",
        sku: "SRV-FREIGHT",
        itemKind: "service" as const,
        trackInStockflow: false,
        quantity: 1,
        unit: "NOS",
        rate: 500,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 18,
        taxableAmount: 500,
        cgstAmount: 45,
        sgstAmount: 45,
        igstAmount: 0,
        lineTotal: 590,
      },
      {
        id: "l-3",
        productId: "prod-gen",
        productName: "Biller-Only Packing Tape",
        sku: "GEN-TAPE",
        itemKind: "general" as const,
        trackInStockflow: false,
        quantity: 5,
        unit: "ROL",
        rate: 40,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 18,
        taxableAmount: 200,
        cgstAmount: 18,
        sgstAmount: 18,
        igstAmount: 0,
        lineTotal: 236,
      },
    ];

    const deltas = buildStockDeltasForDocument("sales_invoice", mixedLines, "INV-2026-099");
    expect(deltas).toHaveLength(1);
    expect(deltas[0].sku).toBe("HM-ALU-5");
    expect(deltas[0].delta).toBe(-2);
  });
});
