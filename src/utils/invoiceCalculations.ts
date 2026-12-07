export interface InvoiceCalculationItemInput {
  quantity: number;
  rate: number;
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  taxType?: "exclusive" | "inclusive";
  altQty?: number;
  altUnit?: string;
  altUnitConversion?: number;
}

export interface InvoiceCalculationInput {
  items: InvoiceCalculationItemInput[];
  defaultTaxType?: "exclusive" | "inclusive";
  overallDiscountType: "flat" | "percent";
  overallDiscountValue: number;
  discountTiming?: "before_tax" | "after_tax";
  showAdditionalCharges?: boolean;
  additionalChargesAmount?: number;
  autoRoundOff: boolean;
  manualRoundOff: number;
  isInterState: boolean;
}

export function extractStateCode(gstinOrPlace?: string | null): string {
  const clean = (gstinOrPlace || "").trim();
  const match = clean.match(/^(\d{2})/);
  return match ? match[1] : "";
}

export function isInterStateSupply(
  sellerStateCodeOrGstin?: string | null,
  buyerGstinOrPlace?: string | null
): boolean {
  const sellerCode = extractStateCode(sellerStateCodeOrGstin) || "09";
  const buyerCode = extractStateCode(buyerGstinOrPlace);
  if (!buyerCode) return false;
  return sellerCode !== buyerCode;
}

export function calculateInvoiceBreakdown(input: InvoiceCalculationInput) {
  const docTaxType = input.defaultTaxType || "exclusive";

  const recalculatedItems = input.items.map((item) => {
    const primaryQty = Number(item.quantity) || 0;
    const unitRate = Number(item.rate) || 0;
    const itemTaxType = item.taxType || docTaxType;
    const taxRate = Number(item.taxRate) || 0;

    const rawSub = primaryQty * unitRate;
    const itemDiscount =
      item.discountPercent > 0
        ? (rawSub * (Number(item.discountPercent) || 0)) / 100
        : Number(item.discountAmount) || 0;

    let taxable = 0;
    let taxAmount = 0;

    if (itemTaxType === "inclusive") {
      const grossAfterDiscount = Math.max(0, rawSub - itemDiscount);
      taxable = taxRate > 0 ? grossAfterDiscount / (1 + taxRate / 100) : grossAfterDiscount;
      taxAmount = grossAfterDiscount - taxable;
    } else {
      taxable = Math.max(0, rawSub - itemDiscount);
      taxAmount = (taxable * taxRate) / 100;
    }

    const igst = input.isInterState ? taxAmount : 0;
    const cgst = input.isInterState ? 0 : taxAmount / 2;
    const sgst = input.isInterState ? 0 : taxAmount / 2;

    return {
      ...item,
      quantity: primaryQty,
      taxType: itemTaxType,
      discountAmount: Number(itemDiscount.toFixed(2)),
      taxableAmount: Number(taxable.toFixed(2)),
      cgstAmount: Number(cgst.toFixed(2)),
      sgstAmount: Number(sgst.toFixed(2)),
      igstAmount: Number(igst.toFixed(2)),
      lineTotal: Number((taxable + taxAmount).toFixed(2)),
    };
  });

  const rawSubtotal = recalculatedItems.reduce(
    (acc, item) => acc + (Number(item.quantity) || 0) * (Number(item.rate) || 0),
    0
  );

  const itemDiscounts = recalculatedItems.reduce(
    (acc, item) => acc + Number(item.discountAmount || 0),
    0
  );

  const taxableBase = recalculatedItems.reduce(
    (acc, item) => acc + Number(item.taxableAmount || 0),
    0
  );

  const discountTiming = input.discountTiming || "before_tax";
  const rawOverallDiscountInput = Number(input.overallDiscountValue) || 0;
  const beforeTaxDiscount =
    discountTiming === "before_tax"
      ? input.overallDiscountType === "percent"
        ? (taxableBase * rawOverallDiscountInput) / 100
        : rawOverallDiscountInput
      : 0;

  const finalTaxable = Math.max(0, taxableBase - beforeTaxDiscount);
  const weightedItems = recalculatedItems.map((item) => {
    const itemTaxableValue = Number(item.taxableAmount || 0);
    const share = taxableBase > 0 ? itemTaxableValue / taxableBase : 0;
    const weightedTaxable = finalTaxable * share;
    const taxRate = Number(item.taxRate) || 0;
    const taxAmount = (weightedTaxable * taxRate) / 100;

    const igst = input.isInterState ? taxAmount : 0;
    const cgst = input.isInterState ? 0 : taxAmount / 2;
    const sgst = input.isInterState ? 0 : taxAmount / 2;

    return {
      ...item,
      taxableAmount: Number(weightedTaxable.toFixed(2)),
      cgstAmount: Number(cgst.toFixed(2)),
      sgstAmount: Number(sgst.toFixed(2)),
      igstAmount: Number(igst.toFixed(2)),
      lineTotal: Number((weightedTaxable + taxAmount).toFixed(2)),
    };
  });

  const discountedTaxableTotal = weightedItems.reduce(
    (acc, item) => acc + Number(item.taxableAmount || 0),
    0
  );
  const cgstTotal = weightedItems.reduce((acc, item) => acc + Number(item.cgstAmount || 0), 0);
  const sgstTotal = weightedItems.reduce((acc, item) => acc + Number(item.sgstAmount || 0), 0);
  const igstTotal = weightedItems.reduce((acc, item) => acc + Number(item.igstAmount || 0), 0);
  const taxTotal = cgstTotal + sgstTotal + igstTotal;
  const additionalCharges = input.showAdditionalCharges
    ? Number(input.additionalChargesAmount) || 0
    : 0;
  const preRoundAfterTaxTotal = discountedTaxableTotal + taxTotal + additionalCharges;
  const afterTaxDiscount =
    discountTiming === "after_tax"
      ? input.overallDiscountType === "percent"
        ? (preRoundAfterTaxTotal * rawOverallDiscountInput) / 100
        : rawOverallDiscountInput
      : 0;
  const overallDiscount = discountTiming === "after_tax" ? afterTaxDiscount : beforeTaxDiscount;
  const totalDiscount = itemDiscounts + overallDiscount;
  const unroundedGrand = Math.max(0, preRoundAfterTaxTotal - afterTaxDiscount);

  let roundedGrand = unroundedGrand;
  let roundOff = 0;

  if (input.autoRoundOff) {
    roundedGrand = Math.round(unroundedGrand);
    roundOff = Number((roundedGrand - unroundedGrand).toFixed(2));
  } else {
    roundedGrand = Number((unroundedGrand + (Number(input.manualRoundOff) || 0)).toFixed(2));
    roundOff = Number(input.manualRoundOff) || 0;
  }

  return {
    recalculatedItems: weightedItems,
    totals: {
      totalQty: weightedItems.reduce((acc, item) => acc + (Number(item.quantity) || 0), 0),
      rawSubtotal: Number(rawSubtotal.toFixed(2)),
      itemDiscounts: Number(itemDiscounts.toFixed(2)),
      overallDiscount: Number(overallDiscount.toFixed(2)),
      totalDiscount: Number(totalDiscount.toFixed(2)),
      taxableTotal: Number(discountedTaxableTotal.toFixed(2)),
      cgstTotal: Number(cgstTotal.toFixed(2)),
      sgstTotal: Number(sgstTotal.toFixed(2)),
      igstTotal: Number(igstTotal.toFixed(2)),
      taxTotal: Number(taxTotal.toFixed(2)),
      additionalCharges: Number(additionalCharges.toFixed(2)),
      roundOff,
      grandTotal: Number(roundedGrand.toFixed(2)),
    },
  };
}
