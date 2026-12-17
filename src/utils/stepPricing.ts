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
  pricingMode?: "manual" | "step_rate" | "litre_rate" | "party_price";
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
 * Resolves the effective unit sales price for a catalog item with priority:
 * 1) Explicit party-wise custom product price (when party Custom Inventory is ON)
 * 2) Himgiri Store tank per-litre pricing (litres * customerLitreRate)
 * 3) Ladder per-step pricing (steps * customerStepRate)
 * 4) Fallback catalog / manual rate
 */
export function resolveProductUnitPrice(params: {
  productId?: string | null;
  productName?: string | null;
  category?: string | null;
  itemKind?: ProductItemKind | null;
  steps?: number | null;
  litres?: number | null;
  fallbackRate?: number | null;
  customerStepRate?: number | null;
  customerLitreRate?: number | null;
  isHimgiriStore?: boolean;
  isPurchase?: boolean;
  usePartyCustomPrices?: boolean;
  partyProductPrices?: Record<string, number> | null;
}): {
  rate: number;
  pricingMode: "manual" | "step_rate" | "litre_rate" | "party_price";
  steps: number | null;
  stepRate: number | null;
  litres: number | null;
  litreRate: number | null;
} {
  const isTank = isTankProductOrLine({
    productName: params.productName,
    category: params.category,
    itemKind: params.itemKind,
    litres: params.litres,
  });
  const resolvedLitres = isTank
    ? resolveTankLitres(
        params.productName,
        params.litres,
        undefined,
        params.category,
        params.itemKind
      )
    : null;
  const resolvedSteps = isTank
    ? null
    : resolveStepsCount(params.productName, params.steps);

  if (params.isPurchase) {
    return {
      rate: Math.max(0, Number(params.fallbackRate || 0)),
      pricingMode: "manual",
      steps: resolvedSteps,
      stepRate: null,
      litres: resolvedLitres,
      litreRate: null,
    };
  }

  if (
    params.usePartyCustomPrices &&
    params.productId &&
    params.partyProductPrices &&
    Object.prototype.hasOwnProperty.call(params.partyProductPrices, params.productId)
  ) {
    const customPrice = Number(params.partyProductPrices[params.productId]);
    if (Number.isFinite(customPrice) && customPrice >= 0) {
      return {
        rate: Math.round(customPrice * 100) / 100,
        pricingMode: "party_price",
        steps: resolvedSteps,
        stepRate: null,
        litres: resolvedLitres,
        litreRate: null,
      };
    }
  }

  if (isTank) {
    const resolvedTank = resolveTankUnitRate({
      litres: resolvedLitres,
      customerLitreRate: params.customerLitreRate,
      fallbackRate: params.fallbackRate,
      isHimgiriStore: params.isHimgiriStore,
    });
    return {
      rate: resolvedTank.rate,
      pricingMode: resolvedTank.pricingMode,
      steps: null,
      stepRate: null,
      litres: resolvedLitres,
      litreRate:
        resolvedTank.pricingMode === "litre_rate"
          ? Number(params.customerLitreRate || 0)
          : null,
    };
  }

  const resolvedLadder = resolveLadderUnitRate({
    steps: resolvedSteps,
    customerStepRate: params.customerStepRate,
    fallbackRate: params.fallbackRate,
  });
  return {
    rate: resolvedLadder.rate,
    pricingMode: resolvedLadder.pricingMode,
    steps: resolvedSteps,
    stepRate:
      resolvedLadder.pricingMode === "step_rate"
        ? Number(params.customerStepRate || 0)
        : null,
    litres: null,
    litreRate: null,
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
 * Resolves the effective unit sales price for a catalog item with priority:
 * 1) Explicit party-wise custom product price (when party Custom Inventory is ON)
 * 2) Himgiri Store tank per-litre pricing (litres * customerLitreRate)
 * 3) Ladder per-step pricing (steps * customerStepRate)
 * 4) Fallback catalog / manual rate
 */
export function resolveProductUnitPrice(params: {
  productId?: string | null;
  productName?: string | null;
  category?: string | null;
  itemKind?: ProductItemKind | null;
  steps?: number | null;
  litres?: number | null;
  fallbackRate?: number | null;
  customerStepRate?: number | null;
  customerLitreRate?: number | null;
  isHimgiriStore?: boolean;
  isPurchase?: boolean;
  usePartyCustomPrices?: boolean;
  partyProductPrices?: Record<string, number> | null;
}): {
  rate: number;
  pricingMode: "manual" | "step_rate" | "litre_rate" | "party_price";
  steps: number | null;
  stepRate: number | null;
  litres: number | null;
  litreRate: number | null;
} {
  const isTank = isTankProductOrLine({
    productName: params.productName,
    category: params.category,
    itemKind: params.itemKind,
    litres: params.litres,
  });
  const resolvedLitres = isTank
    ? resolveTankLitres(
        params.productName,
        params.litres,
        undefined,
        params.category,
        params.itemKind
      )
    : null;
  const resolvedSteps = isTank
    ? null
    : resolveStepsCount(params.productName, params.steps);

  if (params.isPurchase) {
    return {
      rate: Math.max(0, Number(params.fallbackRate || 0)),
      pricingMode: "manual",
      steps: resolvedSteps,
      stepRate: null,
      litres: resolvedLitres,
      litreRate: null,
    };
  }

  if (
    params.usePartyCustomPrices &&
    params.productId &&
    params.partyProductPrices &&
    Object.prototype.hasOwnProperty.call(params.partyProductPrices, params.productId)
  ) {
    const customPrice = Number(params.partyProductPrices[params.productId]);
    if (Number.isFinite(customPrice) && customPrice >= 0) {
      return {
        rate: Math.round(customPrice * 100) / 100,
        pricingMode: "party_price",
        steps: resolvedSteps,
        stepRate: null,
        litres: resolvedLitres,
        litreRate: null,
      };
    }
  }

  if (isTank) {
    const resolvedTank = resolveTankUnitRate({
      litres: resolvedLitres,
      customerLitreRate: params.customerLitreRate,
      fallbackRate: params.fallbackRate,
      isHimgiriStore: params.isHimgiriStore,
    });
    return {
      rate: resolvedTank.rate,
      pricingMode: resolvedTank.pricingMode,
      steps: null,
      stepRate: null,
      litres: resolvedLitres,
      litreRate:
        resolvedTank.pricingMode === "litre_rate"
          ? Number(params.customerLitreRate || 0)
          : null,
    };
  }

  const resolvedLadder = resolveLadderUnitRate({
    steps: resolvedSteps,
    customerStepRate: params.customerStepRate,
    fallbackRate: params.fallbackRate,
  });
  return {
    rate: resolvedLadder.rate,
    pricingMode: resolvedLadder.pricingMode,
    steps: resolvedSteps,
    stepRate:
      resolvedLadder.pricingMode === "step_rate"
        ? Number(params.customerStepRate || 0)
        : null,
    litres: null,
    litreRate: null,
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
  usePartyCustomPrices?: boolean;
  partyProductPrices?: Record<string, number> | null;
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
    usePartyCustomPrices = false,
    partyProductPrices = null,
  } = params;
  const productById = new Map(products.map((p) => [p.id, p]));

  const withResolvedRates = lines.map((line) => {
    const prod = line.productId ? productById.get(line.productId) : undefined;
    const itemKind = line.itemKind ?? (prod ? resolveProductItemKind(prod) : undefined);

    if (
      !isPurchase &&
      usePartyCustomPrices &&
      line.productId &&
      partyProductPrices &&
      Object.prototype.hasOwnProperty.call(partyProductPrices, line.productId)
    ) {
      const customPrice = Number(partyProductPrices[line.productId]);
      if (Number.isFinite(customPrice) && customPrice >= 0) {
        const isTank = isTankProductOrLine({
          productName: line.productName || prod?.name,
          category: prod?.category,
          itemKind,
          litres: line.litres ?? prod?.litres,
        });
        const litres = isTank
          ? resolveTankLitres(
              line.productName || prod?.name,
              line.litres ?? prod?.litres,
              undefined,
              prod?.category,
              itemKind
            )
          : null;
        const steps = isTank
          ? null
          : resolveStepsCount(line.productName || prod?.name, line.steps ?? prod?.steps);
        return {
          ...line,
          steps,
          stepRate: null,
          litres,
          litreRate: null,
          pricingMode: "party_price" as const,
          rate: Math.round(customPrice * 100) / 100,
          discountPercent: line.pricingMode === "step_rate" ? 0 : line.discountPercent,
        };
      }
    }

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
          (line.pricingMode === "litre_rate" || line.pricingMode === "party_price") &&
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
        (line.pricingMode === "step_rate" || line.pricingMode === "party_price") &&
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
