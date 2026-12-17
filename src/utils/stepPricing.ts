import { getDiscountTier, type BundleTier } from "@/utils/bundlePricing";
import { inferLadderSteps } from "@/lib/stockflowInventorySync";
import {
  resolveProductItemKind,
  type ProductItemKind,
  type ProductRecord,
} from "@/services/productsService";

export interface StepRateLineCandidate {
  productId?: string;
  productName: string;
  itemKind?: ProductItemKind | null;
  steps?: number | null;
  stepRate?: number | null;
  litres?: number | null;
  litreRate?: number | null;
  pricingMode?: "manual" | "step_rate" | "litre_rate";
  quantity: number;
  rate: number;
  discountPercent: number;
}

/**
 * Resolves the step count for a ladder SKU from explicit metadata or product name.
 */
export function resolveStepsCount(
  productName?: string | null,
  explicitSteps?: number | null,
  variant?: string | null
): number | null {
  if (typeof explicitSteps === "number" && Number.isFinite(explicitSteps) && explicitSteps > 0) {
    return Math.round(explicitSteps);
  }
  return inferLadderSteps(productName || "", variant);
}

/**
 * Identifies whether a catalog product or line item represents a tank eligible for
 * Himgiri Store's custom per-litre pricing.
 */
export function isTankProductOrLine(
  params?: {
    productName?: string | null;
    category?: string | null;
    itemKind?: ProductItemKind | null;
    litres?: number | null;
  } | null
): boolean {
  if (!params) return false;
  if (params.itemKind === "tank") return true;
  if (
    params.itemKind === "component" ||
    params.itemKind === "raw_material" ||
    params.itemKind === "service" ||
    params.itemKind === "assembly"
  ) {
    return false;
  }
  if (typeof params.litres === "number" && Number.isFinite(params.litres) && params.litres > 0) {
    return true;
  }
  const haystack = `${params.productName || ""} ${params.category || ""}`;
  return /\btanks?\b/i.test(haystack);
}

/**
 * Extracts tank capacity in litres from product name or variant when the item is a tank.
 * Handles multi-token names like "Himgiri 3L 1000L Water Tank" by preferring explicit
 * Ltr/Litre units and larger capacities.
 */
export function inferTankLitres(
  productName?: string | null,
  variant?: string | null,
  category?: string | null,
  itemKind?: ProductItemKind | null,
  explicitIsTank = false
): number | null {
  const isTank =
    explicitIsTank ||
    isTankProductOrLine({
      productName,
      category,
      itemKind,
    });
  if (!isTank) return null;

  const haystack = `${productName || ""} ${variant || ""}`;
  const matches = Array.from(
    haystack.matchAll(/(\d+(?:\.\d+)?)\s*[- ]?\s*(ltrs?|litres?|liters?|l)\b/gi)
  );
  if (matches.length === 0) return null;

  const parsed = matches
    .map((m) => ({
      value: Number(m[1]),
      explicitUnit: m[2].toLowerCase() !== "l",
    }))
    .filter((m) => Number.isFinite(m.value) && m.value > 0);

  if (parsed.length === 0) return null;
  if (parsed.length === 1) return Math.round(parsed[0].value * 100) / 100;

  parsed.sort((a, b) => {
    if (a.explicitUnit !== b.explicitUnit) return a.explicitUnit ? -1 : 1;
    return b.value - a.value;
  });
  return Math.round(parsed[0].value * 100) / 100;
}

/**
 * Resolves the capacity in litres for a tank SKU from explicit metadata or product name.
 */
export function resolveTankLitres(
  productName?: string | null,
  explicitLitres?: number | null,
  variant?: string | null,
  category?: string | null,
  itemKind?: ProductItemKind | null
): number | null {
  if (typeof explicitLitres === "number" && Number.isFinite(explicitLitres) && explicitLitres > 0) {
    return Math.round(explicitLitres * 100) / 100;
  }
  return inferTankLitres(productName, variant, category, itemKind);
}

/**
 * Computes unit ladder rate = steps * customerStepRate when both are valid (> 0).
 * Falls back to the product's catalog selling price or manual rate otherwise.
 */
export function resolveLadderUnitRate(params: {
  steps?: number | null;
  customerStepRate?: number | null;
  fallbackRate?: number | null;
}): {
  rate: number;
  pricingMode: "step_rate" | "manual";
} {
  const steps = Number(params.steps || 0);
  const stepRate = Number(params.customerStepRate || 0);
  if (Number.isFinite(steps) && steps > 0 && Number.isFinite(stepRate) && stepRate > 0) {
    return {
      rate: Math.round(steps * stepRate * 100) / 100,
      pricingMode: "step_rate",
    };
  }
  return {
    rate: Math.max(0, Number(params.fallbackRate || 0)),
    pricingMode: "manual",
  };
}

/**
 * Computes unit tank rate = litres * customerLitreRate for Himgiri Store when both are valid (> 0).
 * Falls back to the product's catalog selling price or manual rate otherwise.
 */
export function resolveTankUnitRate(params: {
  litres?: number | null;
  customerLitreRate?: number | null;
  fallbackRate?: number | null;
  isHimgiriStore?: boolean;
}): {
  rate: number;
  pricingMode: "litre_rate" | "manual";
} {
  const litres = Number(params.litres || 0);
  const litreRate = Number(params.customerLitreRate || 0);
  if (
    params.isHimgiriStore &&
    Number.isFinite(litres) &&
    litres > 0 &&
    Number.isFinite(litreRate) &&
    litreRate > 0
  ) {
    return {
      rate: Math.round(litres * litreRate * 100) / 100,
      pricingMode: "litre_rate",
    };
  }
  return {
    rate: Math.max(0, Number(params.fallbackRate || 0)),
    pricingMode: "manual",
  };
}

/**
 * Computes the total ladder units across all step-based items on a document
 * and returns the matching Mart-main wholesale volume tier (0%, 5%, 10%, 15%, 20%).
 */
export function getAggregateVolumeTierForLines(
  lines: Array<Pick<StepRateLineCandidate, "steps" | "quantity" | "productName">>
): {
  totalLadderUnits: number;
  tier: BundleTier;
} {
  const totalLadderUnits = lines.reduce((sum, line) => {
    const steps = resolveStepsCount(line.productName, line.steps);
    if (!steps || steps <= 0) return sum;
    return sum + Math.max(0, Number(line.quantity || 0));
  }, 0);

  return {
    totalLadderUnits,
    tier: getDiscountTier(totalLadderUnits),
  };
}

/**
 * Recalculates draft invoice lines whenever the customer's step_rate,
 * Himgiri tank litre_rate, or volume tier discount setting changes.
 */
export function recalculateLinesForCustomerStepRate<T extends StepRateLineCandidate>(params: {
  lines: T[];
  products: ProductRecord[];
  customerStepRate: number;
  applyVolumeTiers: boolean;
  isPurchase?: boolean;
  customerLitreRate?: number;
  isHimgiriStore?: boolean;
}): {
  lines: T[];
  totalLadderUnits: number;
  appliedTier: BundleTier;
} {
  const {
    lines,
    products,
    customerStepRate,
    applyVolumeTiers,
    isPurchase = false,
    customerLitreRate = 0,
    isHimgiriStore = false,
  } = params;
  const productById = new Map(products.map((p) => [p.id, p]));

  const withResolvedRates = lines.map((line) => {
    const prod = line.productId ? productById.get(line.productId) : undefined;
    const itemKind = line.itemKind ?? (prod ? resolveProductItemKind(prod) : undefined);
    const isTank = isTankProductOrLine({
      productName: line.productName || prod?.name,
      category: prod?.category,
      itemKind,
      litres: line.litres ?? prod?.litres,
    });

    if (isTank) {
      const litres = resolveTankLitres(
        line.productName || prod?.name,
        line.litres ?? prod?.litres,
        undefined,
        prod?.category,
        itemKind
      );
      if (isPurchase || !isHimgiriStore || !litres || litres <= 0 || customerLitreRate <= 0) {
        const shouldRevertCatalog =
          !isPurchase &&
          line.pricingMode === "litre_rate" &&
          prod &&
          Number(prod.selling_price || 0) > 0;
        return {
          ...line,
          steps: null,
          stepRate: null,
          litres: litres ?? line.litres ?? null,
          litreRate: null,
          pricingMode: "manual" as const,
          ...(shouldRevertCatalog ? { rate: Number(prod.selling_price) } : {}),
        };
      }

      const resolvedTank = resolveTankUnitRate({
        litres,
        customerLitreRate,
        fallbackRate: prod?.selling_price ?? line.rate,
        isHimgiriStore,
      });

      return {
        ...line,
        steps: null,
        stepRate: null,
        litres,
        litreRate: customerLitreRate,
        pricingMode: resolvedTank.pricingMode,
        rate: resolvedTank.rate,
      };
    }

    const steps = resolveStepsCount(line.productName || prod?.name, line.steps ?? prod?.steps);

    if (isPurchase || !steps || steps <= 0 || customerStepRate <= 0) {
      const shouldRevertCatalog =
        !isPurchase &&
        line.pricingMode === "step_rate" &&
        prod &&
        Number(prod.selling_price || 0) > 0;
      return {
        ...line,
        steps: steps ?? line.steps ?? null,
        stepRate: null,
        litres: null,
        litreRate: null,
        pricingMode: "manual" as const,
        ...(shouldRevertCatalog ? { rate: Number(prod.selling_price) } : {}),
      };
    }

    const resolved = resolveLadderUnitRate({
      steps,
      customerStepRate,
      fallbackRate: prod?.selling_price ?? line.rate,
    });

    return {
      ...line,
      steps,
      stepRate: customerStepRate,
      litres: null,
      litreRate: null,
      pricingMode: resolved.pricingMode,
      rate: resolved.rate,
    };
  });

  const { totalLadderUnits, tier } = getAggregateVolumeTierForLines(withResolvedRates);
  const discountPercent =
    !isPurchase && applyVolumeTiers && customerStepRate > 0 ? tier.discountPercentage : 0;

  const finalLines = withResolvedRates.map((line) => {
    if (line.pricingMode !== "step_rate") {
      return line;
    }
    return {
      ...line,
      discountPercent,
    };
  });

  return {
    lines: finalLines,
    totalLadderUnits,
    appliedTier: tier,
  };
}
