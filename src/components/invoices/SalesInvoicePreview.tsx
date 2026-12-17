import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import {
  DEFAULT_INVOICE_DESIGN,
  INVOICE_ACCENT_PALETTES,
  normalizeInvoiceDesign,
  type BankAccountRecord,
  type InvoiceDesignSettings,
} from "@/hooks/useStoreSettings";
import { formatINR } from "@/lib/utils";
import {
  getBrandInitials,
  isStoreLitreRateEnabled,
  isStoreStepRateEnabled,
  readActiveBrandSnapshot,
} from "@/config/brand";
import { numberToIndianRupees } from "@/utils/numberToWords";
import { getTransModeLabel } from "@/utils/ewayBillValidation";
import type { EwayTransMode } from "@/types/ewayBill";
import HimgiriLogo from "@/assets/logo.svg";
import CredSmartLogo from "@/assets/credsmart-logo.jpg";

export interface PreviewInvoiceLine {
  id: string;
  productName: string;
  hsn: string;
  quantity: number;
  unit: string;
  rate: number;
  discountPercent: number;
  taxRate: number;
  lineTotal: number;
  taxableAmount?: number;
  discountAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  steps?: number | null;
  stepRate?: number | null;
  litres?: number | null;
  litreRate?: number | null;
  altQty?: number;
  altUnit?: string;
}

export interface PreviewAdditionalCharge {
  id: string;
  name: string;
  amount: string;
  taxRate: string;
}

export interface PreviewShippingAddress {
  name?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  phone?: string;
}

export interface SalesInvoicePreviewProps {
  mode?: "sales" | "purchase" | "quotation" | "delivery_challan" | "proforma_invoice";
  org: OrgData | null;
  invoiceNumber: string;
  originalInvoiceNumber?: string;
  invoiceDate: string;
  dueDate?: string;
  showDueDate?: boolean;
  poNumber?: string;
  ewayBillNumber?: string;
  vehicleNumber?: string;
  lrNumber?: string;
  transMode?: EwayTransMode;
  placeOfSupply?: string;
  party: PartyRecord | null;
  shippingAddress?: PreviewShippingAddress | null;
  lines: PreviewInvoiceLine[];
  subtotal: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  isInterState: boolean;
  additionalCharges: PreviewAdditionalCharge[];
  additionalChargesBase: number;
  additionalChargesTax: number;
  discountAmount: number;
  roundOff: number;
  grandTotal: number;
  amountReceived: number;
  balanceAmount: number;
  showNotes: boolean;
  notes: string;
  showTerms: boolean;
  terms: string;
  bankAccount: BankAccountRecord | null;
  qrCodeDataUrl: string | null;
  qrVpa: string | null;
  signatureDataUrl: string | null;
  design?: InvoiceDesignSettings;
}

function formatSlashDate(iso: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatAmountPlain(val: number): string {
  const num = Number(val) || 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

function appendMissingLocationParts(
  baseAddress: string,
  parts: Array<string | null | undefined>
): string {
  const cleanBase = (baseAddress || "").trim();
  const missing = parts.filter(
    (part): part is string =>
      Boolean(part && part.trim() && !cleanBase.toLowerCase().includes(part.trim().toLowerCase()))
  );
  if (!cleanBase) return missing.join(", ");
  if (missing.length === 0) return cleanBase;
  return `${cleanBase}, ${missing.join(", ")}`;
}

interface ResolvedLineComputation {
  line: PreviewInvoiceLine;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  subQtyText: string;
  subRateText: string;
}

interface HsnSummaryRow {
  key: string;
  hsn: string;
  taxableValue: number;
  taxRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTaxAmount: number;
}

export function SalesInvoicePreview({
  mode = "sales",
  org,
  invoiceNumber,
  originalInvoiceNumber,
  invoiceDate,
  dueDate,
  showDueDate,
  poNumber,
  ewayBillNumber,
  vehicleNumber,
  lrNumber,
  transMode,
  placeOfSupply,
  party,
  shippingAddress,
  lines,
  taxableTotal,
  cgstTotal,
  sgstTotal,
  igstTotal,
  taxTotal,
  isInterState,
  additionalCharges,
  additionalChargesTax,
  discountAmount,
  roundOff,
  grandTotal,
  amountReceived,
  balanceAmount,
  showNotes,
  notes,
  showTerms,
  terms,
  bankAccount,
  qrCodeDataUrl,
  qrVpa,
  signatureDataUrl,
  design,
}: SalesInvoicePreviewProps) {
  const resolvedDesign = normalizeInvoiceDesign(design || DEFAULT_INVOICE_DESIGN);
  const palette = INVOICE_ACCENT_PALETTES[resolvedDesign.accentColor];
  const isModern = resolvedDesign.templateStyle === "modern_clean";
  const isMinimal = resolvedDesign.templateStyle === "minimal_compact";
  const useCustomAccent =
    resolvedDesign.accentColor !== "slate" || isModern || isMinimal;

  const outerPadClass =
    resolvedDesign.fontScale === "compact"
      ? "p-3 sm:p-4"
      : "p-4 sm:p-6";
  const containerFontClass =
    resolvedDesign.fontScale === "compact"
      ? "text-[11px]"
      : resolvedDesign.fontScale === "large"
      ? "text-[13px]"
      : "text-xs";
  const tableFontClass =
    resolvedDesign.fontScale === "compact"
      ? "text-[10px]"
      : resolvedDesign.fontScale === "large"
      ? "text-xs"
      : "text-[11px]";

  const outerFrameStyle = useCustomAccent
    ? { borderColor: isMinimal ? "#cbd5e1" : palette.borderHex }
    : undefined;
  const tableHeaderStyle = resolvedDesign.headerBgTint
    ? useCustomAccent
      ? {
          backgroundColor: palette.softBgHex,
          color: palette.headerTextHex,
        }
      : undefined
    : { backgroundColor: "#ffffff" };

  const isPurchase = mode === "purchase";
  const isQuotation = mode === "quotation";
  const isDeliveryChallan = mode === "delivery_challan";
  const isProforma = mode === "proforma_invoice";
  const isNonPaymentDoc = isQuotation || isDeliveryChallan || isProforma;

  const customSalesTitle = resolvedDesign.salesInvoiceTitle.trim() || "TAX INVOICE";
  const docTitle = isPurchase
    ? "PURCHASE INVOICE"
    : isQuotation
    ? "QUOTATION / ESTIMATE"
    : isDeliveryChallan
    ? "DELIVERY CHALLAN"
    : isProforma
    ? "PROFORMA INVOICE"
    : customSalesTitle;
  const copyBadgeText = resolvedDesign.copyLabel.trim();

  const hasLineDiscounts = lines.some((l) => l.discountPercent > 0);
  const amountInWords =
    grandTotal === 0 ? "Zero Rupees" : numberToIndianRupees(grandTotal);

  const termsLines = terms
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const brandSnapshot = readActiveBrandSnapshot();
  const rawLegalName = org?.legal_name?.trim() || "";
  const rawBrandName = org?.name?.trim() || "";
  const fallbackSellerTitle = brandSnapshot.is_custom_scratch
    ? brandSnapshot.store_name?.trim() || "Business Name"
    : "Himgiri Ladders";
  const sellerDisplayName =
    resolvedDesign.sellerNameMode === "brand_only"
      ? rawBrandName || rawLegalName || fallbackSellerTitle
      : rawLegalName || rawBrandName || fallbackSellerTitle;
  const effectiveSellerLogo = org?.logo_url || brandSnapshot.logo_url || "";
  const hideDefaultHimgiriLogo =
    Boolean(brandSnapshot.use_monogram_when_no_logo || brandSnapshot.is_custom_scratch) &&
    !effectiveSellerLogo;
  const sellerMonogram =
    (brandSnapshot.monogram || getBrandInitials(sellerDisplayName)).slice(0, 2).toUpperCase();
  const sellerSubName =
    resolvedDesign.sellerNameMode === "legal_and_brand" &&
    rawLegalName &&
    rawBrandName &&
    rawLegalName.toLowerCase() !== rawBrandName.toLowerCase()
      ? rawBrandName
      : "";
  const sellerAddress = appendMissingLocationParts(org?.address || "", [
    org?.city,
    org?.state,
    org?.pincode,
  ]);
  const sellerPan =
    org?.pan?.trim() ||
    (org?.gstin && org.gstin.trim().length >= 12 ? org.gstin.trim().slice(2, 12) : "");

  const billToPartyName =
    party?.name || party?.company_name || (isPurchase ? "Supplier" : "Cash Sale");
  const billToAddress = appendMissingLocationParts(party?.address || "", [
    party?.city,
    party?.state,
    party?.pincode,
  ]);
  const billToPan =
    party?.pan?.trim() ||
    (party?.gstin && party?.gstin.trim().length >= 12 ? party.gstin.trim().slice(2, 12) : "");
  const resolvedPlaceOfSupply =
    placeOfSupply?.trim() ||
    (party?.state_code && party?.state
      ? `${party.state_code}-${party.state}`
      : party?.state || org?.state || "");
  const billToMobile = party?.phone || (!party && org?.phone) || "";

  const showShipTo =
    resolvedDesign.showShipTo &&
    !isPurchase &&
    Boolean(party || shippingAddress?.address || shippingAddress?.name);
  const shipPartyName =
    party?.name || party?.company_name || shippingAddress?.name || "Cash Sale";
  const customShipName =
    shippingAddress?.name &&
    shippingAddress.name.trim() !== "Business Name" &&
    shippingAddress.name.trim().toLowerCase() !== shipPartyName.trim().toLowerCase()
      ? shippingAddress.name.trim()
      : "";
  const shipMobile = shippingAddress?.phone || party?.phone || (!party && org?.phone) || "";
  const shipAddress = appendMissingLocationParts(
    shippingAddress?.address || party?.address || "",
    [
      shippingAddress?.city ?? party?.city,
      shippingAddress?.state ?? party?.state,
      shippingAddress?.pincode ?? party?.pincode,
    ]
  );

  // Resolve per-line taxable and tax components accurately for item rows & HSN summary
  const computedLines: ResolvedLineComputation[] = lines.map((line) => {
    const qty = Number(line.quantity) || 0;
    const rate = Number(line.rate) || 0;
    const discPct = Number(line.discountPercent) || 0;
    const fallbackTaxable = Number((qty * rate * (1 - discPct / 100)).toFixed(2));
    const taxable =
      line.taxableAmount !== undefined ? Number(line.taxableAmount) : fallbackTaxable;
    const taxRate = Number(line.taxRate) || 0;
    const lineTaxTotal = Number(((taxable * taxRate) / 100).toFixed(2));

    const igst =
      line.igstAmount !== undefined
        ? Number(line.igstAmount)
        : isInterState
        ? lineTaxTotal
        : 0;
    const cgst =
      line.cgstAmount !== undefined
        ? Number(line.cgstAmount)
        : isInterState
        ? 0
        : Number((lineTaxTotal / 2).toFixed(2));
    const sgst =
      line.sgstAmount !== undefined
        ? Number(line.sgstAmount)
        : isInterState
        ? 0
        : Number((lineTaxTotal / 2).toFixed(2));

    const litreEnabledForPreview = isStoreLitreRateEnabled(org);
    const stepEnabledForPreview = isStoreStepRateEnabled(org);
    const steps =
      resolvedDesign.showStepSubUnits &&
      line.steps &&
      line.steps > 0 &&
      (stepEnabledForPreview || Number(line.stepRate || 0) > 0)
        ? Number(line.steps)
        : 0;
    const litres =
      resolvedDesign.showStepSubUnits &&
      line.litres &&
      line.litres > 0 &&
      (litreEnabledForPreview || Number(line.litreRate || 0) > 0)
        ? Number(line.litres)
        : 0;

    let subQtyText = "";
    if (resolvedDesign.showStepSubUnits) {
      if (line.altQty && line.altUnit) {
        subQtyText = `${formatAmountPlain(line.altQty)} ${line.altUnit}`;
      } else if (litres > 0 && qty > 0) {
        subQtyText = `${formatAmountPlain(qty * litres)} LTR`;
      } else if (steps > 0 && qty > 0) {
        subQtyText = `${formatAmountPlain(qty * steps)} NOS`;
      }
    }

    let subRateText = "";
    if (resolvedDesign.showStepSubUnits && litres > 0 && rate > 0) {
      const perLitre =
        line.litreRate && line.litreRate > 0 ? Number(line.litreRate) : rate / litres;
      subRateText = `₹${formatAmountPlain(perLitre)}/LTR`;
    } else if (resolvedDesign.showStepSubUnits && steps > 0 && rate > 0) {
      const perStep =
        line.stepRate && line.stepRate > 0 ? Number(line.stepRate) : rate / steps;
      subRateText = `₹${formatAmountPlain(perStep)}/NOS`;
    }

    return {
      line,
      taxable,
      cgst,
      sgst,
      igst,
      subQtyText,
      subRateText,
    };
  });

  const totalQty = computedLines.reduce((sum, item) => sum + (Number(item.line.quantity) || 0), 0);

  // Build tax breakdown rows inside the item table (e.g. IGST @18% or CGST @9% + SGST @9%)
  const rateBuckets = new Map<number, { cgst: number; sgst: number; igst: number }>();
  for (const item of computedLines) {
    const r = Number(item.line.taxRate) || 0;
    if (r <= 0 && item.cgst === 0 && item.sgst === 0 && item.igst === 0) continue;
    const cur = rateBuckets.get(r) || { cgst: 0, sgst: 0, igst: 0 };
    cur.cgst += item.cgst;
    cur.sgst += item.sgst;
    cur.igst += item.igst;
    rateBuckets.set(r, cur);
  }

  const taxSummaryRows: Array<{ label: string; amount: number }> = [];
  const totalCombinedTax = Number((taxTotal + additionalChargesTax).toFixed(2));
  if (totalCombinedTax > 0) {
    if (rateBuckets.size > 0) {
      for (const [rate, sums] of Array.from(rateBuckets.entries()).sort((a, b) => a[0] - b[0])) {
        if (isInterState) {
          if (sums.igst > 0) {
            taxSummaryRows.push({ label: `IGST @${rate}%`, amount: Number(sums.igst.toFixed(2)) });
          }
        } else {
          const halfRate = Number((rate / 2).toFixed(2));
          if (sums.cgst > 0) {
            taxSummaryRows.push({ label: `CGST @${halfRate}%`, amount: Number(sums.cgst.toFixed(2)) });
          }
          if (sums.sgst > 0) {
            taxSummaryRows.push({ label: `SGST @${halfRate}%`, amount: Number(sums.sgst.toFixed(2)) });
          }
        }
      }
      if (additionalChargesTax > 0) {
        taxSummaryRows.push({
          label: isInterState ? "Additional Charges IGST" : "Additional Charges GST",
          amount: Number(additionalChargesTax.toFixed(2)),
        });
      }
    }
    if (taxSummaryRows.length === 0) {
      if (isInterState) {
        taxSummaryRows.push({
          label: "IGST",
          amount: Number((igstTotal + additionalChargesTax).toFixed(2)),
        });
      } else {
        taxSummaryRows.push({
          label: "CGST",
          amount: Number((cgstTotal + additionalChargesTax / 2).toFixed(2)),
        });
        taxSummaryRows.push({
          label: "SGST",
          amount: Number((sgstTotal + additionalChargesTax / 2).toFixed(2)),
        });
      }
    }
  }

  // Build HSN/SAC summary rows
  const hsnMap = new Map<string, HsnSummaryRow>();
  for (const item of computedLines) {
    const hsnCode = (item.line.hsn || "-").trim() || "-";
    const taxRate = Number(item.line.taxRate) || 0;
    const key = `${hsnCode}__${taxRate}`;
    const existing = hsnMap.get(key) || {
      key,
      hsn: hsnCode,
      taxableValue: 0,
      taxRate,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalTaxAmount: 0,
    };
    existing.taxableValue = Number((existing.taxableValue + item.taxable).toFixed(2));
    existing.cgstAmount = Number((existing.cgstAmount + item.cgst).toFixed(2));
    existing.sgstAmount = Number((existing.sgstAmount + item.sgst).toFixed(2));
    existing.igstAmount = Number((existing.igstAmount + item.igst).toFixed(2));
    existing.totalTaxAmount = Number(
      (existing.cgstAmount + existing.sgstAmount + existing.igstAmount).toFixed(2)
    );
    hsnMap.set(key, existing);
  }
  const hsnRows = Array.from(hsnMap.values());
  const hsnTotalTaxable = hsnRows.reduce((s, r) => s + r.taxableValue, 0);
  const hsnTotalCgst = hsnRows.reduce((s, r) => s + r.cgstAmount, 0);
  const hsnTotalSgst = hsnRows.reduce((s, r) => s + r.sgstAmount, 0);
  const hsnTotalIgst = hsnRows.reduce((s, r) => s + r.igstAmount, 0);
  const hsnTotalTax = hsnRows.reduce((s, r) => s + r.totalTaxAmount, 0);

  // Resolve effective bank & UPI details (explicit selection or org defaults)
  const effectiveBankHolder =
    bankAccount?.accountHolderName ||
    bankAccount?.accountName ||
    org?.account_holder ||
    org?.legal_name ||
    org?.name ||
    "";
  const effectiveBankIfsc = bankAccount?.ifscCode || org?.ifsc || "";
  const effectiveBankAccNo = bankAccount?.accountNumber || org?.account_number || "";
  const effectiveBankName =
    [bankAccount?.bankName || org?.bank_name, bankAccount?.branchName]
      .filter(Boolean)
      .join(", ");
  const hasBankDetails = Boolean(effectiveBankAccNo || effectiveBankIfsc || effectiveBankName);
  const effectiveUpi = qrVpa || bankAccount?.upiId || org?.upi_id || "";

  const numberLabel = isQuotation
    ? "Quotation No."
    : isDeliveryChallan
    ? "Challan No."
    : isProforma
    ? "Proforma Invoice No."
    : "Invoice No.";
  const dateLabel = isQuotation
    ? "Quotation Date"
    : isDeliveryChallan
    ? "Challan Date"
    : isProforma
    ? "Proforma Invoice Date"
    : "Invoice Date";

  const hasExtraMeta = Boolean(
    ewayBillNumber?.trim() ||
      vehicleNumber?.trim() ||
      (showDueDate && dueDate) ||
      poNumber?.trim() ||
      (isPurchase && originalInvoiceNumber?.trim()) ||
      lrNumber?.trim() ||
      transMode
  );

  const showHsnCol = resolvedDesign.showHsnColumn;
  const showRateCol = resolvedDesign.showRateColumn;
  const itemTableColCount =
    4 + (showHsnCol ? 1 : 0) + (showRateCol ? 1 : 0) + (hasLineDiscounts ? 1 : 0);

  const showBankBox = resolvedDesign.showBankDetails;
  const showQrBox = resolvedDesign.showPaymentQr;
  const showBankOrQrRow = showBankBox || showQrBox;
  const hasPaymentSummaryRow =
    resolvedDesign.showPaymentSummary &&
    !isNonPaymentDoc &&
    (amountReceived > 0 || balanceAmount > 0);
  const showTermsBlock = resolvedDesign.showTerms && termsLines.length > 0;
  const showNotesBlock = showNotes && Boolean(notes.trim());
  const showBottomLeftCol = showTermsBlock || showNotesBlock || hasPaymentSummaryRow || resolvedDesign.showTerms;
  const showSignatureCol = resolvedDesign.showSignature;
  const showBottomFooterRow = showBottomLeftCol || showSignatureCol;
  const effectiveSignatureLabel =
    resolvedDesign.signatureLabel.trim() || "Authorised Signatory";

  const showSellerEmailLine = resolvedDesign.showSellerEmail && Boolean(org?.email);
  const showSellerPhoneLine =
    resolvedDesign.showSellerPhone && Boolean(org?.phone) && (!showSellerEmailLine || resolvedDesign.showSellerPhone);

  return (
    <div
      data-template={resolvedDesign.templateStyle}
      data-accent={resolvedDesign.accentColor}
      className={`max-w-[794px] mx-auto bg-white text-slate-900 ${outerPadClass}`}
    >
      {/* Top Document Title Strip Outside Border (for classic / minimal templates) */}
      {!isModern && (
        <div className="flex items-center justify-between gap-2 pb-1.5">
          <div className="flex items-center gap-2">
            <span
              className="text-[11px] font-bold tracking-wide text-slate-950 uppercase"
              style={useCustomAccent ? { color: palette.primaryHex } : undefined}
            >
              {docTitle}
            </span>
            {copyBadgeText && (
              <span
                className="px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide border border-slate-400 text-slate-700 bg-white"
                style={
                  useCustomAccent
                    ? { borderColor: palette.primaryHex, color: palette.headerTextHex }
                    : undefined
                }
              >
                {copyBadgeText}
              </span>
            )}
          </div>
          {isPurchase && originalInvoiceNumber?.trim() && (
            <span className="text-[10px] text-slate-600 font-mono">
              Supplier Inv.: {originalInvoiceNumber}
            </span>
          )}
        </div>
      )}

      {/* Main Boxed GST Tax Invoice Container */}
      <div
        className={`border ${isMinimal ? "border-slate-300" : isModern ? "rounded-lg overflow-hidden border-slate-300" : "border-slate-500"} ${containerFontClass} bg-white`}
        style={outerFrameStyle}
      >
        {isModern && (
          <div
            className="px-3.5 py-2 flex items-center justify-between gap-2 text-white"
            style={{ backgroundColor: palette.primaryHex }}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold tracking-wider uppercase">{docTitle}</span>
              {isPurchase && originalInvoiceNumber?.trim() && (
                <span className="text-[10px] opacity-90 font-mono">
                  (Supplier Inv.: {originalInvoiceNumber})
                </span>
              )}
            </div>
            {copyBadgeText && (
              <span className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded bg-white/20 text-white border border-white/30">
                {copyBadgeText}
              </span>
            )}
          </div>
        )}

        {/* Row 1: Seller Info + Invoice Metadata Grid */}
        <div
          className={`grid grid-cols-1 md:grid-cols-12 print:grid-cols-12 border-b ${isMinimal || isModern ? "border-slate-300" : "border-slate-500"}`}
          style={outerFrameStyle}
        >
          {/* Seller Header */}
          <div
            className={`md:col-span-6 print:col-span-6 p-3 border-b md:border-b-0 print:border-b-0 md:border-r print:border-r ${isMinimal || isModern ? "border-slate-300" : "border-slate-500"} flex items-start gap-3`}
            style={outerFrameStyle}
          >
            {resolvedDesign.showLogo &&
              (hideDefaultHimgiriLogo ? (
                <div
                  className="h-14 w-14 shrink-0 border border-slate-300 bg-slate-900 text-white flex items-center justify-center font-black text-lg tracking-tight"
                  style={useCustomAccent ? { backgroundColor: palette.primaryHex } : undefined}
                >
                  {sellerMonogram}
                </div>
              ) : (
                <img
                  src={effectiveSellerLogo || HimgiriLogo}
                  alt={sellerDisplayName}
                  className="h-14 w-14 object-contain shrink-0 border border-slate-200 p-0.5 bg-white"
                />
              ))}
            <div className={`min-w-0 space-y-0.5 ${tableFontClass} leading-snug`}>
              <h2
                className="text-sm sm:text-base font-bold text-slate-950 uppercase tracking-tight leading-tight"
                style={useCustomAccent ? { color: palette.headerTextHex } : undefined}
              >
                {sellerDisplayName}
              </h2>
              {sellerSubName && (
                <p className="text-[10px] font-semibold text-slate-700">{sellerSubName}</p>
              )}
              {resolvedDesign.showSellerAddress && sellerAddress && (
                <p className="text-slate-700">{sellerAddress}</p>
              )}
              {resolvedDesign.showSellerGstin && org?.gstin && (
                <p className="text-slate-800">
                  <span className="font-semibold">GSTIN:</span>{" "}
                  <span className="font-mono">{org.gstin}</span>
                </p>
              )}
              {resolvedDesign.showSellerPan && sellerPan && (
                <p className="text-slate-800">
                  <span className="font-semibold">PAN Number:</span>{" "}
                  <span className="font-mono">{sellerPan}</span>
                </p>
              )}
              {(showSellerEmailLine || showSellerPhoneLine) && (
                <p className="text-slate-700 break-all flex flex-wrap gap-x-3 gap-y-0.5">
                  {showSellerEmailLine && (
                    <span>
                      <span className="font-semibold">Email:</span> {org?.email}
                    </span>
                  )}
                  {showSellerPhoneLine && (
                    <span>
                      <span className="font-semibold">Mobile:</span> {org?.phone}
                    </span>
                  )}
                </p>
              )}
            </div>
          </div>

          {/* Invoice Metadata Grid */}
          <div className="md:col-span-6 print:col-span-6 flex flex-col divide-y divide-slate-400">
            <div className="grid grid-cols-2 divide-x divide-slate-400 flex-1">
              <div className="p-2.5 flex flex-col justify-center">
                <span className="text-[10px] text-slate-600">{numberLabel}</span>
                <span className="text-xs font-bold font-mono text-slate-950 break-all">
                  {invoiceNumber || "1"}
                </span>
              </div>
              <div className="p-2.5 flex flex-col justify-center">
                <span className="text-[10px] text-slate-600">{dateLabel}</span>
                <span className="text-xs font-bold font-mono text-slate-950">
                  {formatSlashDate(invoiceDate)}
                </span>
              </div>
            </div>

            {resolvedDesign.showEwayVehicleRow && (hasExtraMeta || !isQuotation) && (
              <div className="grid grid-cols-2 divide-x divide-slate-400 flex-1">
                <div className="p-2.5 flex flex-col justify-center">
                  <span className="text-[10px] text-slate-600">E-way Bill No.</span>
                  <span className="text-xs font-bold font-mono text-slate-950 break-all">
                    {ewayBillNumber?.trim() || "-"}
                  </span>
                </div>
                <div className="p-2.5 flex flex-col justify-center">
                  <span className="text-[10px] text-slate-600">Vehicle No.</span>
                  <span className="text-xs font-bold font-mono text-slate-950 uppercase">
                    {vehicleNumber?.trim() || "-"}
                  </span>
                </div>
              </div>
            )}

            {((showDueDate && dueDate) || poNumber?.trim() || lrNumber?.trim() || transMode) && (
              <div className="px-2.5 py-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-slate-700 bg-slate-50/70">
                {showDueDate && dueDate && (
                  <span>
                    <span className="font-semibold">Due Date:</span>{" "}
                    <span className="font-mono">{formatSlashDate(dueDate)}</span>
                  </span>
                )}
                {poNumber?.trim() && (
                  <span>
                    <span className="font-semibold">PO No.:</span> {poNumber}
                  </span>
                )}
                {transMode && (
                  <span>
                    <span className="font-semibold">Mode:</span> {getTransModeLabel(transMode)}
                  </span>
                )}
                {lrNumber?.trim() && (
                  <span>
                    <span className="font-semibold">LR/Doc No.:</span>{" "}
                    <span className="font-mono">{lrNumber}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: BILL TO & SHIP TO */}
        <div
          className={
            showShipTo
              ? "grid grid-cols-1 md:grid-cols-12 print:grid-cols-12 border-b border-slate-500"
              : "border-b border-slate-500"
          }
          style={outerFrameStyle}
        >
          <div
            className={
              showShipTo
                ? `md:col-span-6 print:col-span-6 p-3 border-b md:border-b-0 print:border-b-0 md:border-r print:border-r border-slate-500 space-y-0.5 ${tableFontClass} leading-snug`
                : `p-3 space-y-0.5 ${tableFontClass} leading-snug`
            }
            style={outerFrameStyle}
          >
            <p
              className="text-[10px] font-bold uppercase tracking-wide text-slate-700"
              style={useCustomAccent ? { color: palette.primaryHex } : undefined}
            >
              {isPurchase ? "BILL FROM" : "BILL TO"}
            </p>
            <p className="text-xs font-bold text-slate-950 uppercase">{billToPartyName}</p>
            {billToAddress && (
              <p className="text-slate-700">
                <span className="font-semibold">Address:</span> {billToAddress}
              </p>
            )}
            {((resolvedDesign.showBuyerGstin && party?.gstin) ||
              (resolvedDesign.showPlaceOfSupply && resolvedPlaceOfSupply)) && (
              <p className="text-slate-800 flex flex-wrap gap-x-3 gap-y-0.5">
                {resolvedDesign.showBuyerGstin && party?.gstin && (
                  <span>
                    <span className="font-semibold">GSTIN:</span>{" "}
                    <span className="font-mono">{party.gstin}</span>
                  </span>
                )}
                {resolvedDesign.showPlaceOfSupply && resolvedPlaceOfSupply && (
                  <span>
                    <span className="font-semibold">Place of Supply:</span> {resolvedPlaceOfSupply}
                  </span>
                )}
              </p>
            )}
            {(billToMobile || (resolvedDesign.showBuyerPan && billToPan)) && (
              <p className="text-slate-800 flex flex-wrap gap-x-3 gap-y-0.5">
                {billToMobile && (
                  <span>
                    <span className="font-semibold">Mobile:</span> {billToMobile}
                  </span>
                )}
                {resolvedDesign.showBuyerPan && billToPan && (
                  <span>
                    <span className="font-semibold">PAN Number:</span>{" "}
                    <span className="font-mono">{billToPan}</span>
                  </span>
                )}
              </p>
            )}
          </div>

          {showShipTo && (
            <div className={`md:col-span-6 print:col-span-6 p-3 space-y-0.5 ${tableFontClass} leading-snug`}>
              <p
                className="text-[10px] font-bold uppercase tracking-wide text-slate-700"
                style={useCustomAccent ? { color: palette.primaryHex } : undefined}
              >
                SHIP TO
              </p>
              <p className="text-xs font-bold text-slate-950 uppercase">{shipPartyName}</p>
              {customShipName && (
                <p className="text-[11px] font-semibold text-slate-800">{customShipName}</p>
              )}
              {shipAddress && (
                <p className="text-slate-700">
                  <span className="font-semibold">Address:</span> {shipAddress}
                </p>
              )}
              {shipMobile && (
                <p className="text-slate-800">
                  <span className="font-semibold">Mobile:</span> {shipMobile}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Row 3: Items Table with Subtle Centered Watermark */}
        <div
          className="relative border-b border-slate-500 overflow-x-auto"
          style={outerFrameStyle}
        >
          {resolvedDesign.showWatermark && (
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden"
            >
              {resolvedDesign.watermarkText.trim() || hideDefaultHimgiriLogo ? (
                <span className="text-2xl sm:text-4xl font-black uppercase tracking-widest text-slate-900 opacity-[0.06] -rotate-12 text-center px-4">
                  {resolvedDesign.watermarkText.trim() || sellerDisplayName}
                </span>
              ) : (
                <img
                  src={effectiveSellerLogo || HimgiriLogo}
                  alt=""
                  className="w-48 h-48 object-contain opacity-[0.06]"
                />
              )}
            </div>
          )}

          <table className={`relative z-10 w-full ${tableFontClass} border-collapse`}>
            <thead>
              <tr
                className="bg-slate-100/90 border-b border-slate-500 text-slate-900 uppercase"
                style={{ ...tableHeaderStyle, ...outerFrameStyle }}
              >
                <th className="py-1.5 px-2 text-center font-bold border-r border-slate-400 w-12">
                  S.NO.
                </th>
                <th className="py-1.5 px-2.5 text-left font-bold border-r border-slate-400">
                  ITEMS
                </th>
                {showHsnCol && (
                  <th className="py-1.5 px-2 text-center font-bold border-r border-slate-400 w-20">
                    HSN
                  </th>
                )}
                <th className="py-1.5 px-2 text-right font-bold border-r border-slate-400 w-24">
                  QTY.
                </th>
                {showRateCol && (
                  <th className="py-1.5 px-2 text-right font-bold border-r border-slate-400 w-24">
                    RATE
                  </th>
                )}
                {hasLineDiscounts && (
                  <th className="py-1.5 px-2 text-right font-bold border-r border-slate-400 w-16">
                    DISC.
                  </th>
                )}
                <th className="py-1.5 px-2.5 text-right font-bold w-28">AMOUNT</th>
              </tr>
            </thead>
            <tbody>
              {computedLines.length === 0 ? (
                <tr>
                  <td
                    colSpan={itemTableColCount}
                    className="h-24 text-center text-slate-400 italic"
                  >
                    No line items added
                  </td>
                </tr>
              ) : (
                computedLines.map((item, idx) => (
                  <tr key={item.line.id} className="align-top">
                    <td className="py-1.5 px-2 text-center font-mono text-slate-700 border-r border-slate-400">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-2.5 font-semibold text-slate-900 border-r border-slate-400 uppercase">
                      {item.line.productName}
                    </td>
                    {showHsnCol && (
                      <td className="py-1.5 px-2 text-center font-mono text-slate-700 border-r border-slate-400">
                        {item.line.hsn || "-"}
                      </td>
                    )}
                    <td className="py-1.5 px-2 text-right font-mono text-slate-900 border-r border-slate-400">
                      <div className="font-semibold">
                        {formatAmountPlain(item.line.quantity)} {item.line.unit}
                      </div>
                      {item.subQtyText && (
                        <div className="text-[10px] text-slate-500">{item.subQtyText}</div>
                      )}
                    </td>
                    {showRateCol && (
                      <td className="py-1.5 px-2 text-right font-mono text-slate-900 border-r border-slate-400">
                        <div>{formatAmountPlain(item.line.rate)}</div>
                        {item.subRateText && (
                          <div className="text-[10px] text-slate-500">{item.subRateText}</div>
                        )}
                      </td>
                    )}
                    {hasLineDiscounts && (
                      <td className="py-1.5 px-2 text-right font-mono text-slate-700 border-r border-slate-400">
                        {item.line.discountPercent > 0 ? `${item.line.discountPercent}%` : "-"}
                      </td>
                    )}
                    <td className="py-1.5 px-2.5 text-right font-mono font-medium text-slate-900">
                      {formatAmountPlain(item.taxable)}
                    </td>
                  </tr>
                ))
              )}

              {/* Spacer row to preserve crisp column lines above tax summary */}
              {computedLines.length > 0 && computedLines.length < 6 && (
                <tr>
                  <td className="h-8 border-r border-slate-400" />
                  <td className="h-8 border-r border-slate-400" />
                  {showHsnCol && <td className="h-8 border-r border-slate-400" />}
                  <td className="h-8 border-r border-slate-400" />
                  {showRateCol && <td className="h-8 border-r border-slate-400" />}
                  {hasLineDiscounts && <td className="h-8 border-r border-slate-400" />}
                  <td className="h-8" />
                </tr>
              )}

              {/* Additional Charges inside table */}
              {additionalCharges.map((charge) => {
                const base = Math.max(0, Number(charge.amount) || 0);
                if (!charge.name.trim() && base === 0) return null;
                return (
                  <tr key={charge.id} className="text-slate-700">
                    <td className="py-1 px-2 border-r border-slate-400" />
                    <td className="py-1 px-2.5 text-right font-medium border-r border-slate-400">
                      {charge.name || "Additional Charge"}
                    </td>
                    {showHsnCol && <td className="py-1 px-2 text-center border-r border-slate-400">-</td>}
                    <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                    {showRateCol && <td className="py-1 px-2 text-right border-r border-slate-400">-</td>}
                    {hasLineDiscounts && (
                      <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                    )}
                    <td className="py-1 px-2.5 text-right font-mono">{formatINR(base)}</td>
                  </tr>
                );
              })}

              {/* Tax Breakdown Rows */}
              {resolvedDesign.showTaxBreakdownRows &&
                taxSummaryRows.map((row) => (
                  <tr key={row.label} className="text-slate-800">
                    <td className="py-1 px-2 border-r border-slate-400" />
                    <td className="py-1 px-2.5 text-right font-semibold border-r border-slate-400">
                      {row.label}
                    </td>
                    {showHsnCol && <td className="py-1 px-2 text-center border-r border-slate-400">-</td>}
                    <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                    {showRateCol && <td className="py-1 px-2 text-right border-r border-slate-400">-</td>}
                    {hasLineDiscounts && (
                      <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                    )}
                    <td className="py-1 px-2.5 text-right font-mono">{formatINR(row.amount)}</td>
                  </tr>
                ))}

              {/* Overall Discount Row */}
              {discountAmount > 0 && (
                <tr className="text-slate-800">
                  <td className="py-1 px-2 border-r border-slate-400" />
                  <td className="py-1 px-2.5 text-right font-medium border-r border-slate-400">
                    Discount
                  </td>
                  {showHsnCol && <td className="py-1 px-2 text-center border-r border-slate-400">-</td>}
                  <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                  {showRateCol && <td className="py-1 px-2 text-right border-r border-slate-400">-</td>}
                  {hasLineDiscounts && (
                    <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                  )}
                  <td className="py-1 px-2.5 text-right font-mono">-{formatINR(discountAmount)}</td>
                </tr>
              )}

              {/* Round Off Row */}
              {roundOff !== 0 && (
                <tr className="text-slate-800">
                  <td className="py-1 px-2 border-r border-slate-400" />
                  <td className="py-1 px-2.5 text-right font-medium border-r border-slate-400">
                    Round Off
                  </td>
                  {showHsnCol && <td className="py-1 px-2 text-center border-r border-slate-400">-</td>}
                  <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                  {showRateCol && <td className="py-1 px-2 text-right border-r border-slate-400">-</td>}
                  {hasLineDiscounts && (
                    <td className="py-1 px-2 text-right border-r border-slate-400">-</td>
                  )}
                  <td className="py-1 px-2.5 text-right font-mono">
                    {roundOff < 0 ? "-" : ""}
                    {formatINR(Math.abs(roundOff))}
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr
                className="bg-slate-100/90 border-t border-slate-500 font-bold text-slate-950 uppercase"
                style={{ ...tableHeaderStyle, ...outerFrameStyle }}
              >
                <td className="py-1.5 px-2 border-r border-slate-400" />
                <td className="py-1.5 px-2.5 text-right border-r border-slate-400">TOTAL</td>
                {showHsnCol && <td className="py-1.5 px-2 border-r border-slate-400" />}
                <td className="py-1.5 px-2 text-right font-mono border-r border-slate-400">
                  {formatAmountPlain(totalQty)}
                </td>
                {showRateCol && <td className="py-1.5 px-2 border-r border-slate-400" />}
                {hasLineDiscounts && <td className="py-1.5 px-2 border-r border-slate-400" />}
                <td className="py-1.5 px-2.5 text-right font-mono">{formatINR(grandTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Row 4: HSN/SAC Tax Summary Table */}
        {resolvedDesign.showHsnSummaryTable && hsnRows.length > 0 && (
          <div className="border-b border-slate-500 overflow-x-auto" style={outerFrameStyle}>
            <table className={`w-full ${tableFontClass} border-collapse`}>
              <thead>
                <tr
                  className="bg-slate-100/90 border-b border-slate-400 text-slate-900 font-bold"
                  style={tableHeaderStyle}
                >
                  <th
                    rowSpan={2}
                    className="py-1.5 px-2.5 text-center border-r border-slate-400 w-24"
                  >
                    HSN/SAC
                  </th>
                  <th rowSpan={2} className="py-1.5 px-2.5 text-right border-r border-slate-400">
                    Taxable Value
                  </th>
                  {isInterState ? (
                    <th
                      colSpan={2}
                      className="py-1 px-2 text-center border-r border-b border-slate-400"
                    >
                      IGST
                    </th>
                  ) : (
                    <>
                      <th
                        colSpan={2}
                        className="py-1 px-2 text-center border-r border-b border-slate-400"
                      >
                        CGST
                      </th>
                      <th
                        colSpan={2}
                        className="py-1 px-2 text-center border-r border-b border-slate-400"
                      >
                        SGST
                      </th>
                    </>
                  )}
                  <th rowSpan={2} className="py-1.5 px-2.5 text-right w-32">
                    Total Tax Amount
                  </th>
                </tr>
                <tr
                  className="bg-slate-100/90 border-b border-slate-500 text-slate-800 font-semibold text-[10px]"
                  style={{ ...tableHeaderStyle, ...outerFrameStyle }}
                >
                  {isInterState ? (
                    <>
                      <th className="py-1 px-2 text-right border-r border-slate-400 w-16">Rate</th>
                      <th className="py-1 px-2 text-right border-r border-slate-400 w-24">
                        Amount
                      </th>
                    </>
                  ) : (
                    <>
                      <th className="py-1 px-2 text-right border-r border-slate-400 w-14">Rate</th>
                      <th className="py-1 px-2 text-right border-r border-slate-400 w-20">
                        Amount
                      </th>
                      <th className="py-1 px-2 text-right border-r border-slate-400 w-14">Rate</th>
                      <th className="py-1 px-2 text-right border-r border-slate-400 w-20">
                        Amount
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {hsnRows.map((row) => (
                  <tr key={row.key} className="font-mono text-slate-900">
                    <td className="py-1 px-2.5 text-center border-r border-slate-400">{row.hsn}</td>
                    <td className="py-1 px-2.5 text-right border-r border-slate-400">
                      {formatAmountPlain(row.taxableValue)}
                    </td>
                    {isInterState ? (
                      <>
                        <td className="py-1 px-2 text-right border-r border-slate-400">
                          {row.taxRate}%
                        </td>
                        <td className="py-1 px-2 text-right border-r border-slate-400">
                          {formatAmountPlain(row.igstAmount)}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-1 px-2 text-right border-r border-slate-400">
                          {Number((row.taxRate / 2).toFixed(2))}%
                        </td>
                        <td className="py-1 px-2 text-right border-r border-slate-400">
                          {formatAmountPlain(row.cgstAmount)}
                        </td>
                        <td className="py-1 px-2 text-right border-r border-slate-400">
                          {Number((row.taxRate / 2).toFixed(2))}%
                        </td>
                        <td className="py-1 px-2 text-right border-r border-slate-400">
                          {formatAmountPlain(row.sgstAmount)}
                        </td>
                      </>
                    )}
                    <td className="py-1 px-2.5 text-right font-medium">
                      {formatINR(row.totalTaxAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr
                  className="bg-slate-100/90 border-t border-slate-500 font-bold font-mono text-slate-950"
                  style={{ ...tableHeaderStyle, ...outerFrameStyle }}
                >
                  <td className="py-1.5 px-2.5 text-center font-sans border-r border-slate-400">
                    Total
                  </td>
                  <td className="py-1.5 px-2.5 text-right border-r border-slate-400">
                    {formatAmountPlain(hsnTotalTaxable || taxableTotal)}
                  </td>
                  {isInterState ? (
                    <>
                      <td className="py-1.5 px-2 border-r border-slate-400" />
                      <td className="py-1.5 px-2 text-right border-r border-slate-400">
                        {formatAmountPlain(hsnTotalIgst)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-1.5 px-2 border-r border-slate-400" />
                      <td className="py-1.5 px-2 text-right border-r border-slate-400">
                        {formatAmountPlain(hsnTotalCgst)}
                      </td>
                      <td className="py-1.5 px-2 border-r border-slate-400" />
                      <td className="py-1.5 px-2 text-right border-r border-slate-400">
                        {formatAmountPlain(hsnTotalSgst)}
                      </td>
                    </>
                  )}
                  <td className="py-1.5 px-2.5 text-right">{formatINR(hsnTotalTax)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Row 5: Total Amount (in words) */}
        {resolvedDesign.showAmountInWords && (
          <div
            className={`border-b border-slate-500 px-3 py-2 ${tableFontClass} space-y-0.5`}
            style={outerFrameStyle}
          >
            <p className="font-bold text-slate-900">Total Amount (in words)</p>
            <p className="text-slate-800">{amountInWords}</p>
          </div>
        )}

        {/* Row 6: 2x2 Bottom Grid (Bank Details / Payment QR / Terms / Authorised Signatory) */}
        {(showBankOrQrRow || showBottomFooterRow) && (
          <div className="grid grid-cols-1 md:grid-cols-12 print:grid-cols-12">
            {/* Top-Left: Bank Details */}
            {showBankBox && (
              <div
                className={`${
                  showQrBox
                    ? "md:col-span-6 print:col-span-6 md:border-r print:border-r"
                    : "md:col-span-12 print:col-span-12"
                } p-3 ${showBottomFooterRow ? "border-b border-slate-500" : ""} space-y-1 ${tableFontClass}`}
                style={outerFrameStyle}
              >
                <p className="font-bold text-slate-950">Bank Details</p>
                {hasBankDetails ? (
                  <div className="grid grid-cols-[88px_1fr] gap-y-0.5 text-slate-800">
                    {effectiveBankHolder && (
                      <>
                        <span className="text-slate-600">Name:</span>
                        <span className="font-semibold uppercase">{effectiveBankHolder}</span>
                      </>
                    )}
                    {effectiveBankIfsc && (
                      <>
                        <span className="text-slate-600">IFSC Code:</span>
                        <span className="font-mono">{effectiveBankIfsc}</span>
                      </>
                    )}
                    {effectiveBankAccNo && (
                      <>
                        <span className="text-slate-600">Account No:</span>
                        <span className="font-mono">{effectiveBankAccNo}</span>
                      </>
                    )}
                    {effectiveBankName && (
                      <>
                        <span className="text-slate-600">Bank:</span>
                        <span>{effectiveBankName}</span>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="text-slate-500 text-[10px]">
                    No bank account selected for this invoice.
                  </p>
                )}
              </div>
            )}

            {/* Top-Right: Payment QR Code */}
            {showQrBox && (
              <div
                className={`${
                  showBankBox
                    ? "md:col-span-6 print:col-span-6"
                    : "md:col-span-12 print:col-span-12"
                } p-3 ${showBottomFooterRow ? "border-b border-slate-500" : ""} flex items-start justify-between gap-3 ${tableFontClass}`}
                style={outerFrameStyle}
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-bold text-slate-950">Payment QR Code</p>
                  {effectiveUpi ? (
                    <>
                      <p className="text-slate-600 text-[10px]">UPI ID:</p>
                      <p className="font-mono text-slate-900 break-all">{effectiveUpi}</p>
                      <div className="flex flex-wrap items-center gap-1 pt-1 text-[9px] font-semibold text-slate-600">
                        <span className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50">
                          GPay
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50">
                          PhonePe
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50">
                          Paytm
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50">
                          UPI
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-slate-500 text-[10px]">
                      Select a payment QR / UPI account to display QR code.
                    </p>
                  )}
                </div>
                {qrCodeDataUrl && (
                  <img
                    src={qrCodeDataUrl}
                    alt="UPI Payment QR"
                    className="w-20 h-20 border border-slate-300 p-0.5 bg-white shrink-0"
                  />
                )}
              </div>
            )}

            {/* Bottom-Left: Terms and Conditions (+ Notes & Payment Summary) */}
            {showBottomLeftCol && (
              <div
                className={`${
                  showSignatureCol
                    ? "md:col-span-6 print:col-span-6 border-b md:border-b-0 print:border-b-0 md:border-r print:border-r border-slate-500"
                    : "md:col-span-12 print:col-span-12"
                } p-3 space-y-2 ${tableFontClass}`}
                style={outerFrameStyle}
              >
                {showTermsBlock && (
                  <div className="space-y-0.5">
                    <p className="font-bold text-slate-950">Terms and Conditions</p>
                    <div className="space-y-0.5 text-slate-700 leading-snug">
                      {termsLines.map((line, idx) => (
                        <p key={idx}>{line}</p>
                      ))}
                    </div>
                  </div>
                )}

                {showNotesBlock && (
                  <div className="space-y-0.5">
                    <p className="font-bold text-slate-950">Notes</p>
                    <p className="text-slate-700 whitespace-pre-line leading-snug">{notes}</p>
                  </div>
                )}

                {hasPaymentSummaryRow && (
                  <div className="pt-1 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-slate-700">
                    <span>
                      <span className="font-semibold">
                        {isPurchase ? "Paid Amount:" : "Received Amount:"}
                      </span>{" "}
                      <span className="font-mono font-semibold text-slate-900">
                        {formatINR(amountReceived)}
                      </span>
                    </span>
                    {balanceAmount > 0 && (
                      <span>
                        <span className="font-semibold">Balance Amount:</span>{" "}
                        <span className="font-mono font-semibold text-slate-900">
                          {formatINR(balanceAmount)}
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Bottom-Right: Authorised Signatory */}
            {showSignatureCol && (
              <div
                className={`${
                  showBottomLeftCol
                    ? "md:col-span-6 print:col-span-6 items-center"
                    : "md:col-span-12 print:col-span-12 items-end"
                } p-3 flex flex-col justify-end text-center min-h-[104px]`}
              >
                {signatureDataUrl ? (
                  <img
                    src={signatureDataUrl}
                    alt={effectiveSignatureLabel}
                    className="h-12 w-auto object-contain mb-1.5"
                  />
                ) : (
                  <div className="h-8" />
                )}
                <p className="text-[11px] font-semibold text-slate-900 border-t border-slate-400 pt-1 px-4">
                  {effectiveSignatureLabel} For {sellerDisplayName}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Optional Custom Footer Note / Declaration */}
        {resolvedDesign.customFooterNote.trim() && (
          <div
            className="border-t border-slate-400 px-3 py-1.5 text-center text-[10px] font-medium text-slate-700"
            style={outerFrameStyle}
          >
            {resolvedDesign.customFooterNote.trim()}
          </div>
        )}
      </div>

      {/* Powered By CREDSMART Footer */}
      {resolvedDesign.showCredSmartFooter && (
        <div className="pt-3 flex items-center justify-center">
          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3 py-1 rounded border border-slate-200 bg-white text-[11px] text-slate-600">
            <span className="font-medium">Powered By CREDSMART</span>
            <img
              src={CredSmartLogo}
              alt="CREDSMART"
              className="h-7 w-auto object-contain shrink-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
