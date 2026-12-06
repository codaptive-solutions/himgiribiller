import { getDiscountTier, type BundleTier } from "@/utils/bundlePricing";
import { inferLadderSteps } from "@/lib/stockflowInventorySync";
import type { ProductRecord } from "@/services/productsService";

export interface StepRateLineCandidate {
  productId?: string;
  productName: string;
  steps?: number | null;
  stepRate?: number | null;
  pricingMode?: "manual" | "step_rate";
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
 * Recalculates draft invoice lines whenever the customer's step_rate or
 * volume tier discount setting changes.
 */
export function recalculateLinesForCustomerStepRate<T extends StepRateLineCandidate>(params: {
  lines: T[];
  products: ProductRecord[];
  customerStepRate: number;
  applyVolumeTiers: boolean;
  isPurchase?: boolean;
}): {
  lines: T[];
  totalLadderUnits: number;
  appliedTier: BundleTier;
} {
  const { lines, products, customerStepRate, applyVolumeTiers, isPurchase = false } = params;
  const productById = new Map(products.map((p) => [p.id, p]));

  const withResolvedRates = lines.map((line) => {
    const prod = line.productId ? productById.get(line.productId) : undefined;
    const steps = resolveStepsCount(line.productName || prod?.name, line.steps ?? prod?.steps);

    if (isPurchase || !steps || steps <= 0 || customerStepRate <= 0) {
      return {
        ...line,
        steps: steps ?? line.steps ?? null,
        stepRate: null,
        pricingMode: "manual" as const,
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
