import { describe, it, expect } from "vitest";
import {
  resolveStepsCount,
  resolveLadderUnitRate,
  getAggregateVolumeTierForLines,
  recalculateLinesForCustomerStepRate,
  isTankProductOrLine,
  inferTankLitres,
  resolveTankLitres,
  resolveTankUnitRate,
} from "@/utils/stepPricing";
import type { ProductRecord } from "@/services/productsService";

const sampleProducts: ProductRecord[] = [
  {
    id: "prod-4",
    org_id: "org-1",
    name: "Himgiri 4-Step Iron Fold Ladder",
    sku: "HL-IRN-4",
    barcode: "",
    hsn_code: "73269099",
    category: "Ladders",
    material: "Iron",
    steps: 4,
    unit: "PCS",
    purchase_price: 1200,
    selling_price: 1850,
    mrp: 2499,
    gst_rate: 18,
    stock_quantity: 50,
    low_stock_alert: 5,
    is_active: true,
  },
  {
    id: "prod-6",
    org_id: "org-1",
    name: "Himgiri 6-Step Aluminium Ladder",
    sku: "HL-ALU-6",
    barcode: "",
    hsn_code: "76169990",
    category: "Ladders",
    material: "Aluminium",
    steps: 6,
    unit: "PCS",
    purchase_price: 2400,
    selling_price: 3950,
    mrp: 5299,
    gst_rate: 18,
    stock_quantity: 30,
    low_stock_alert: 5,
    is_active: true,
  },
  {
    id: "prod-tank-1000",
    org_id: "org-1",
    name: "Himgiri 3L 1000L Water Tank",
    sku: "HT-3L-1000",
    barcode: "",
    hsn_code: "39251000",
    category: "Water Tanks",
    item_kind: "tank",
    material: "HDPE",
    litres: 1000,
    unit: "PCS",
    purchase_price: 3200,
    selling_price: 5500,
    mrp: 6999,
    gst_rate: 18,
    stock_quantity: 20,
    low_stock_alert: 5,
    is_active: true,
  },
];

describe("Per-User Step-Rate Pricing Engine", () => {
  it("resolves step counts and calculates per-user unit rates accurately", () => {
    expect(resolveStepsCount("Himgiri 5-Step Aluminium Ladder")).toBe(5);
    expect(resolveStepsCount("Custom Ladder", 7)).toBe(7);

    const partnerA = resolveLadderUnitRate({
      steps: 6,
      customerStepRate: 450,
      fallbackRate: 3950,
    });
    expect(partnerA).toEqual({ rate: 2700, pricingMode: "step_rate" });

    const partnerB = resolveLadderUnitRate({
      steps: 6,
      customerStepRate: 520,
      fallbackRate: 3950,
    });
    expect(partnerB).toEqual({ rate: 3120, pricingMode: "step_rate" });

    const walkIn = resolveLadderUnitRate({
      steps: 6,
      customerStepRate: 0,
      fallbackRate: 3950,
    });
    expect(walkIn).toEqual({ rate: 3950, pricingMode: "manual" });
  });

  it("recalculates draft invoice lines per user step_rate and applies Mart volume tier discounts", () => {
    const draft = [
      {
        productId: "prod-4",
        productName: "Himgiri 4-Step Iron Fold Ladder",
        quantity: 10,
        rate: 1850,
        discountPercent: 0,
      },
      {
        productId: "prod-6",
        productName: "Himgiri 6-Step Aluminium Ladder",
        quantity: 15,
        rate: 3950,
        discountPercent: 0,
      },
    ];

    const resA = recalculateLinesForCustomerStepRate({
      lines: draft,
      products: sampleProducts,
      customerStepRate: 450,
      applyVolumeTiers: true,
    });

    expect(resA.totalLadderUnits).toBe(25);
    expect(resA.appliedTier.discountPercentage).toBe(5);
    expect(resA.lines[0].rate).toBe(1800); // 4 * 450
    expect(resA.lines[1].rate).toBe(2700); // 6 * 450
    expect(resA.lines[0].discountPercent).toBe(5);
    expect(resA.lines[1].discountPercent).toBe(5);

    const withoutTiers = recalculateLinesForCustomerStepRate({
      lines: draft,
      products: sampleProducts,
      customerStepRate: 500,
      applyVolumeTiers: false,
    });
    expect(withoutTiers.lines[0].rate).toBe(2000);
    expect(withoutTiers.lines[1].rate).toBe(3000);
    expect(withoutTiers.lines[0].discountPercent).toBe(0);
  });

  it("computes aggregate ladder count ignoring non-step items", () => {
    const tierInfo = getAggregateVolumeTierForLines([
      { productName: "Himgiri 4-Step Ladder", steps: 4, quantity: 30 },
      { productName: "Himgiri 6-Step Ladder", steps: 6, quantity: 20 },
      { productName: "Rubber Anti-Skid Shoe", steps: null, quantity: 100 },
    ]);
    expect(tierInfo.totalLadderUnits).toBe(50);
    expect(tierInfo.tier.discountPercentage).toBe(10);
  });

  it("resolves tank litres and computes Himgiri-only per-litre unit rates accurately", () => {
    expect(isTankProductOrLine({ productName: "Himgiri 1000L Water Tank" })).toBe(true);
    expect(isTankProductOrLine({ productName: "5L Engine Oil", itemKind: "general" })).toBe(false);

    expect(inferTankLitres("Himgiri 1000L Water Tank")).toBe(1000);
    expect(inferTankLitres("Himgiri 3-Layer 750 Litre Water Tank")).toBe(750);
    expect(inferTankLitres("Himgiri 3L 1500L Overhead Tank")).toBe(1500);
    expect(inferTankLitres("5L Engine Oil", null, "Lubricants", "general")).toBeNull();
    expect(resolveTankLitres("Custom Storage Tank", 2000, null, "Water Tanks", "tank")).toBe(2000);

    const himgiriRate = resolveTankUnitRate({
      litres: 1000,
      customerLitreRate: 4.5,
      fallbackRate: 5500,
      isHimgiriStore: true,
    });
    expect(himgiriRate).toEqual({ rate: 4500, pricingMode: "litre_rate" });

    const nonHimgiriRate = resolveTankUnitRate({
      litres: 1000,
      customerLitreRate: 4.5,
      fallbackRate: 5500,
      isHimgiriStore: false,
    });
    expect(nonHimgiriRate).toEqual({ rate: 5500, pricingMode: "manual" });
  });

  it("recalculates mixed ladder + tank invoice lines strictly applying per-litre pricing to Himgiri Store", () => {
    const mixedDraft = [
      {
        productId: "prod-6",
        productName: "Himgiri 6-Step Aluminium Ladder",
        quantity: 20,
        rate: 3950,
        discountPercent: 0,
      },
      {
        productId: "prod-tank-1000",
        productName: "Himgiri 3L 1000L Water Tank",
        itemKind: "tank" as const,
        quantity: 4,
        rate: 5500,
        discountPercent: 0,
      },
    ];

    const himgiriRes = recalculateLinesForCustomerStepRate({
      lines: mixedDraft,
      products: sampleProducts,
      customerStepRate: 450,
      customerLitreRate: 4.25,
      applyVolumeTiers: true,
      isHimgiriStore: true,
    });

    expect(himgiriRes.lines[0].pricingMode).toBe("step_rate");
    expect(himgiriRes.lines[0].rate).toBe(2700);
    expect(himgiriRes.lines[0].discountPercent).toBe(5);
    expect(himgiriRes.lines[1].pricingMode).toBe("litre_rate");
    expect(himgiriRes.lines[1].litres).toBe(1000);
    expect(himgiriRes.lines[1].litreRate).toBe(4.25);
    expect(himgiriRes.lines[1].rate).toBe(4250);
    expect(himgiriRes.lines[1].discountPercent).toBe(0);

    const otherStoreRes = recalculateLinesForCustomerStepRate({
      lines: mixedDraft,
      products: sampleProducts,
      customerStepRate: 450,
      customerLitreRate: 4.25,
      applyVolumeTiers: true,
      isHimgiriStore: false,
    });
    expect(otherStoreRes.lines[1].pricingMode).toBe("manual");
    expect(otherStoreRes.lines[1].litreRate).toBeNull();
    expect(otherStoreRes.lines[1].rate).toBe(5500);
  });
});
