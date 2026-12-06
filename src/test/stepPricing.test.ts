import { describe, it, expect } from "vitest";
import {
  resolveStepsCount,
  resolveLadderUnitRate,
  getAggregateVolumeTierForLines,
  recalculateLinesForCustomerStepRate,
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
});
