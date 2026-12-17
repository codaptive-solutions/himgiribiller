export interface BundleTier {
  minQuantity: number;
  maxQuantity?: number;
  discountPercentage: number;
  label: string;
  badge: string;
  description: string;
}

export const BUNDLE_TIERS: readonly BundleTier[] = [
  {
    minQuantity: 200,
    discountPercentage: 20,
    label: "Super Bulk Tier (200+ Units)",
    badge: "20% OFF",
    description: "Maximum wholesale margin with 20% discount & priority doorstep delivery.",
  },
  {
    minQuantity: 100,
    maxQuantity: 199,
    discountPercentage: 15,
    label: "Mega Wholesale Tier (100–199 Units)",
    badge: "15% OFF",
    description: "High-volume wholesale pricing with 15% discount & free logistics.",
  },
  {
    minQuantity: 50,
    maxQuantity: 99,
    discountPercentage: 10,
    label: "Wholesale Tier (50–99 Units)",
    badge: "10% OFF",
    description: "Standard commercial distributor tier with 10% volume discount.",
  },
  {
    minQuantity: 20,
    maxQuantity: 49,
    discountPercentage: 5,
    label: "Bulk Starter Tier (20–49 Units)",
    badge: "5% OFF",
    description: "Retailer starter bundle with 5% margin discount.",
  },
  {
    minQuantity: 10,
    maxQuantity: 19,
    discountPercentage: 0,
    label: "Minimum Wholesale Tier (10–19 Units)",
    badge: "Base Wholesale",
    description: "Base factory price tier for small batch reseller orders.",
  },
  {
    minQuantity: 1,
    maxQuantity: 9,
    discountPercentage: 0,
    label: "Sample / Retail Tier (<10 Units)",
    badge: "Sample Unit",
    description: "Individual evaluation orders without volume wholesale discount.",
  },
] as const;

export function getDiscountTier(totalUnits: number): BundleTier {
  const safeUnits = Math.max(1, Math.floor(totalUnits || 0));
  return (
    BUNDLE_TIERS.find(
      (tier) =>
        safeUnits >= tier.minQuantity &&
        (tier.maxQuantity === undefined || safeUnits <= tier.maxQuantity)
    ) || BUNDLE_TIERS[BUNDLE_TIERS.length - 1]
  );
}

export function inferLadderHsn(productName: string, material?: string): string {
  const haystack = `${productName} ${material || ""}`.toLowerCase();
  if (haystack.includes("tank")) {
    return "39251000";
  }
  if (haystack.includes("iron") || haystack.includes("steel") || haystack.includes("ms ")) {
    return "73269099";
  }
  return "76169990";
}
