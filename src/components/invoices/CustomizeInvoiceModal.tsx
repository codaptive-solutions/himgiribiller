import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_INVOICE_DESIGN,
  INVOICE_ACCENT_PALETTES,
  normalizeInvoiceDesign,
  useInvoiceDesignSettings,
  useUpdateInvoiceDesignSettings,
  type InvoiceAccentColor,
  type InvoiceDesignSettings,
  type InvoiceFontScale,
  type InvoiceSellerNameMode,
  type InvoiceTemplateStyle,
} from "@/hooks/useStoreSettings";
import type { OrgData } from "@/hooks/useOrganization";
import {
  SalesInvoicePreview,
  type SalesInvoicePreviewProps,
} from "@/components/invoices/SalesInvoicePreview";
import { isStoreLitreRateEnabled, isStoreStepRateEnabled } from "@/config/brand";
import { toast } from "sonner";
import {
  Check,
  FileText,
  LayoutGrid,
  Paintbrush,
  Palette,
  RotateCcw,
  Save,
  Table2,
} from "lucide-react";

export type CustomizePreviewData = Omit<SalesInvoicePreviewProps, "design">;

interface CustomizeInvoiceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  org?: OrgData | null;
  previewData?: CustomizePreviewData | null;
}

type CustomizerTab = "theme" | "header" | "table" | "footer";

const TEMPLATE_OPTIONS: Array<{
  id: InvoiceTemplateStyle;
  title: string;
  description: string;
}> = [
  {
    id: "classic_boxed",
    title: "Classic Boxed",
    description: "Traditional full-grid GST tax invoice borders.",
  },
  {
    id: "modern_clean",
    title: "Modern Clean",
    description: "Bold colored banner header & sleek rounded frame.",
  },
  {
    id: "minimal_compact",
    title: "Minimal Compact",
    description: "Lighter hairline dividers with clean open spacing.",
  },
];

const COPY_LABEL_PRESETS = [
  { value: "ORIGINAL", label: "ORIGINAL" },
  { value: "ORIGINAL FOR RECIPIENT", label: "ORIGINAL FOR RECIPIENT" },
  { value: "DUPLICATE FOR TRANSPORTER", label: "DUPLICATE FOR TRANSPORTER" },
  { value: "TRIPLICATE FOR SUPPLIER", label: "TRIPLICATE FOR SUPPLIER" },
  { value: "", label: "Hidden (No Badge)" },
];

const SELLER_NAME_OPTIONS: Array<{ value: InvoiceSellerNameMode; label: string }> = [
  { value: "legal_and_brand", label: "Legal + Brand" },
  { value: "legal_only", label: "Legal Name Only" },
  { value: "brand_only", label: "Brand Name Only" },
];

const FONT_SCALE_OPTIONS: Array<{ value: InvoiceFontScale; label: string }> = [
  { value: "compact", label: "Compact" },
  { value: "normal", label: "Normal" },
  { value: "large", label: "Large" },
];

function buildFallbackPreviewData(org?: OrgData | null): CustomizePreviewData {
  return {
    mode: "sales",
    org: org || {
      id: "sample-org",
      name: "Himgiri Ladders",
      legal_name: "KIESHNA ENTERPRISES",
      address: "Plot no 236, UK-2, Ecotech-3, Greater Noida",
      city: "Gautam Buddha Nagar",
      state: "Uttar Pradesh",
      state_code: "09",
      pincode: "201306",
      phone: "9599224945",
      email: "kieshnaenterprises@gmail.com",
      gstin: "09HFHPB4839F1ZB",
      pan: "HFHPB4839F",
      invoice_prefix: "INV-",
      logo_url: "",
      tax_rate: 18,
      business_type: "Wholesale Hardware & Ladders",
    },
    invoiceNumber: "INV-2026-042",
    invoiceDate: new Date().toISOString().slice(0, 10),
    ewayBillNumber: "471810223194",
    vehicleNumber: "UP16QT9830",
    placeOfSupply: org?.state || "Uttar Pradesh",
    party: {
      id: "sample-party",
      org_id: org?.id || "sample-org",
      party_type: "customer",
      name: "M/S RIDDHI VRIDDHI & CO.",
      phone: "9219038674",
      email: "",
      address: "Near Hanuman Mandir, Bahadrabad",
      city: "Haridwar",
      state: "Uttarakhand",
      state_code: "05",
      pincode: "249402",
      gstin: "05ADIPV6751A2ZJ",
      pan: "ADIPV6751A",
      opening_balance: 0,
      balance_type: "receivable",
      is_active: true,
    },
    lines: [
      {
        id: "sample-1",
        productName: "IRON LADDER 5 STEP",
        hsn: "7326",
        quantity: 10,
        unit: "PCS",
        rate: 1400,
        discountPercent: 0,
        taxRate: 18,
        taxableAmount: 14000,
        cgstAmount: 1260,
        sgstAmount: 1260,
        igstAmount: 0,
        lineTotal: 16520,
        steps: 5,
        stepRate: 280,
      },
      {
        id: "sample-2",
        productName: "ALUMINIUM LADDER 7 STEP",
        hsn: "7616",
        quantity: 5,
        unit: "PCS",
        rate: 2600,
        discountPercent: 0,
        taxRate: 18,
        taxableAmount: 13000,
        cgstAmount: 1170,
        sgstAmount: 1170,
        igstAmount: 0,
        lineTotal: 15340,
        steps: 7,
        stepRate: 371.43,
      },
    ],
    subtotal: 27000,
    taxableTotal: 27000,
    cgstTotal: 2430,
    sgstTotal: 2430,
    igstTotal: 0,
    taxTotal: 4860,
    isInterState: false,
    additionalCharges: [],
    additionalChargesBase: 0,
    additionalChargesTax: 0,
    discountAmount: 0,
    roundOff: 0,
    grandTotal: 31860,
    amountReceived: 15000,
    balanceAmount: 16860,
    showNotes: false,
    notes: "",
    showTerms: true,
    terms:
      "1. Goods once sold will not be taken back or exchanged\n2. All disputes are subject to jurisdiction only",
    bankAccount: {
      id: "sample-bank",
      accountName: org?.legal_name || org?.name || "Himgiri Ladders",
      accountHolderName: org?.account_holder || org?.legal_name || org?.name || "Himgiri Ladders",
      ifscCode: org?.ifsc || "IDFB0020169",
      accountNumber: org?.account_number || "50629366644",
      bankName: org?.bank_name || "IDFC FIRST BANK",
      upiId: org?.upi_id || "kieshnaenterprises@idfc",
      openingBalance: "0",
      asOfDate: "",
      hasBankDetails: true,
    },
    qrCodeDataUrl: null,
    qrVpa: org?.upi_id || "kieshnaenterprises@idfc",
    signatureDataUrl: null,
  };
}

interface ToggleRowProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

function CustomizerToggleRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 border-b border-border/60 last:border-b-0">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-xs font-medium cursor-pointer">
          {label}
        </Label>
        {hint && <p className="text-[11px] text-muted-foreground leading-tight">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export function CustomizeInvoiceModal({
  open,
  onOpenChange,
  orgId,
  org,
  previewData,
}: CustomizeInvoiceModalProps) {
  const { data: savedDesign } = useInvoiceDesignSettings(orgId);
  const updateDesign = useUpdateInvoiceDesignSettings(orgId);

  const [activeTab, setActiveTab] = useState<CustomizerTab>("theme");
  const [draft, setDraft] = useState<InvoiceDesignSettings>(DEFAULT_INVOICE_DESIGN);

  useEffect(() => {
    if (open && savedDesign) {
      setDraft(normalizeInvoiceDesign(savedDesign));
    }
  }, [open, savedDesign]);

  const updateField = <K extends keyof InvoiceDesignSettings>(
    key: K,
    value: InvoiceDesignSettings[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleReset = () => {
    setDraft({ ...DEFAULT_INVOICE_DESIGN });
    toast.info("Preview reset to default design. Click Save Customization to apply.");
  };

  const handleSave = async () => {
    try {
      await updateDesign.mutateAsync(draft);
      toast.success("Invoice customization saved");
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save invoice customization");
    }
  };

  const resolvedPreview = previewData || buildFallbackPreviewData(org);

  const tabs: Array<{ id: CustomizerTab; label: string; icon: typeof Palette }> = [
    { id: "theme", label: "Theme", icon: Palette },
    { id: "header", label: "Header", icon: FileText },
    { id: "table", label: "Table", icon: Table2 },
    { id: "footer", label: "Footer", icon: LayoutGrid },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl w-[calc(100vw-1rem)] sm:w-[96vw] max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
        {/* Header */}
        <DialogHeader className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-border shrink-0">
          <div className="flex items-center gap-2 pr-8">
            <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Paintbrush className="w-4 h-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Customize Invoice</DialogTitle>
              <p className="text-xs text-muted-foreground">
                Personalize layout template, colors, labels, columns, and footer sections with live
                preview.
              </p>
            </div>
          </div>
        </DialogHeader>

        {/* Split Pane Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left Controls */}
          <div className="lg:col-span-5 flex flex-col lg:min-h-0 border-b lg:border-b-0 lg:border-r border-border bg-background">
            {/* Section Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-2 border-b border-border bg-muted/30 shrink-0">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      active
                        ? "bg-background text-primary shadow-sm border border-border"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
              {activeTab === "theme" && (
                <>
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Template Layout
                    </Label>
                    <div className="space-y-2">
                      {TEMPLATE_OPTIONS.map((tpl) => {
                        const selected = draft.templateStyle === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => updateField("templateStyle", tpl.id)}
                            className={`w-full text-left p-3 rounded-xl border transition-all flex items-start justify-between gap-2 ${
                              selected
                                ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                                : "border-border hover:bg-muted/40"
                            }`}
                          >
                            <div>
                              <p className="text-xs font-bold text-foreground">{tpl.title}</p>
                              <p className="text-[11px] text-muted-foreground">{tpl.description}</p>
                            </div>
                            {selected && <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Accent Color
                    </Label>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.keys(INVOICE_ACCENT_PALETTES) as InvoiceAccentColor[]).map(
                        (colorKey) => {
                          const palette = INVOICE_ACCENT_PALETTES[colorKey];
                          const selected = draft.accentColor === colorKey;
                          return (
                            <button
                              key={colorKey}
                              type="button"
                              onClick={() => updateField("accentColor", colorKey)}
                              className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold transition-all ${
                                selected
                                  ? "border-primary bg-primary/10"
                                  : "border-border hover:bg-muted/40"
                              }`}
                            >
                              <span
                                className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                                style={{ backgroundColor: palette.primaryHex }}
                              />
                              <span className="truncate">{palette.label}</span>
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Print Font Size
                    </Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {FONT_SCALE_OPTIONS.map((opt) => (
                        <Button
                          key={opt.value}
                          type="button"
                          size="sm"
                          variant={draft.fontScale === opt.value ? "default" : "outline"}
                          className="h-8 text-xs"
                          onClick={() => updateField("fontScale", opt.value)}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border px-3 py-1">
                    <CustomizerToggleRow
                      id="design-header-tint"
                      label="Shaded Table Header & Total Rows"
                      hint="Add soft background shading to headers and totals"
                      checked={draft.headerBgTint}
                      onCheckedChange={(checked) => updateField("headerBgTint", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-watermark"
                      label="Show Watermark Behind Items"
                      checked={draft.showWatermark}
                      onCheckedChange={(checked) => updateField("showWatermark", checked)}
                    />
                  </div>

                  {draft.showWatermark && (
                    <div className="space-y-1.5">
                      <Label htmlFor="design-watermark-text" className="text-xs font-semibold">
                        Custom Watermark Text (Optional)
                      </Label>
                      <Input
                        id="design-watermark-text"
                        value={draft.watermarkText}
                        onChange={(e) => updateField("watermarkText", e.target.value)}
                        placeholder="Leave blank to use store logo watermark"
                        className="h-8 text-xs"
                      />
                    </div>
                  )}
                </>
              )}

              {activeTab === "header" && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="design-invoice-title" className="text-xs font-semibold">
                      Sales Invoice Document Title
                    </Label>
                    <Input
                      id="design-invoice-title"
                      value={draft.salesInvoiceTitle}
                      onChange={(e) => updateField("salesInvoiceTitle", e.target.value)}
                      placeholder="TAX INVOICE"
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="design-copy-label" className="text-xs font-semibold">
                      Invoice Copy Badge
                    </Label>
                    <select
                      id="design-copy-label"
                      value={draft.copyLabel}
                      onChange={(e) => updateField("copyLabel", e.target.value)}
                      className="w-full h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                    >
                      {COPY_LABEL_PRESETS.map((preset) => (
                        <option key={preset.label} value={preset.value}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold">Seller Business Name Format</Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {SELLER_NAME_OPTIONS.map((opt) => (
                        <Button
                          key={opt.value}
                          type="button"
                          size="sm"
                          variant={draft.sellerNameMode === opt.value ? "default" : "outline"}
                          className="h-8 text-[11px] px-2"
                          onClick={() => updateField("sellerNameMode", opt.value)}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border px-3 py-1">
                    <CustomizerToggleRow
                      id="design-show-logo"
                      label="Show Business Logo"
                      checked={draft.showLogo}
                      onCheckedChange={(checked) => updateField("showLogo", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-seller-address"
                      label="Show Seller Address"
                      checked={draft.showSellerAddress}
                      onCheckedChange={(checked) => updateField("showSellerAddress", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-seller-gstin"
                      label="Show Seller GSTIN"
                      checked={draft.showSellerGstin}
                      onCheckedChange={(checked) => updateField("showSellerGstin", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-seller-pan"
                      label="Show Seller PAN Number"
                      checked={draft.showSellerPan}
                      onCheckedChange={(checked) => updateField("showSellerPan", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-seller-email"
                      label="Show Seller Email"
                      checked={draft.showSellerEmail}
                      onCheckedChange={(checked) => updateField("showSellerEmail", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-seller-phone"
                      label="Show Seller Mobile Number"
                      checked={draft.showSellerPhone}
                      onCheckedChange={(checked) => updateField("showSellerPhone", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-eway-row"
                      label="Show E-Way Bill & Vehicle No. Row"
                      checked={draft.showEwayVehicleRow}
                      onCheckedChange={(checked) => updateField("showEwayVehicleRow", checked)}
                    />
                  </div>
                </>
              )}

              {activeTab === "table" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Bill To &amp; Ship To Details
                    </Label>
                    <div className="rounded-xl border border-border px-3 py-1">
                      <CustomizerToggleRow
                        id="design-show-ship-to"
                        label="Show Ship To Block"
                        checked={draft.showShipTo}
                        onCheckedChange={(checked) => updateField("showShipTo", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-buyer-gstin"
                        label="Show Buyer GSTIN"
                        checked={draft.showBuyerGstin}
                        onCheckedChange={(checked) => updateField("showBuyerGstin", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-buyer-pan"
                        label="Show Buyer PAN Number"
                        checked={draft.showBuyerPan}
                        onCheckedChange={(checked) => updateField("showBuyerPan", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-pos"
                        label="Show Place of Supply"
                        checked={draft.showPlaceOfSupply}
                        onCheckedChange={(checked) => updateField("showPlaceOfSupply", checked)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Items &amp; GST Tax Table
                    </Label>
                    <div className="rounded-xl border border-border px-3 py-1">
                      <CustomizerToggleRow
                        id="design-show-hsn"
                        label="Show HSN / SAC Column"
                        checked={draft.showHsnColumn}
                        onCheckedChange={(checked) => updateField("showHsnColumn", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-rate"
                        label="Show Unit Rate Column"
                        checked={draft.showRateColumn}
                        onCheckedChange={(checked) => updateField("showRateColumn", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-step-sub"
                        label={
                          isStoreLitreRateEnabled(org) && isStoreStepRateEnabled(org)
                            ? "Show Step (NOS) & Tank Litre (LTR) Sub-Units"
                            : isStoreLitreRateEnabled(org)
                            ? "Show Tank Litre Sub-Units (LTR)"
                            : "Show Ladder Step Sub-Units (NOS)"
                        }
                        hint={
                          isStoreLitreRateEnabled(org) && isStoreStepRateEnabled(org)
                            ? "Displays step count (e.g. 75 NOS) or tank litres (e.g. 5,000 LTR) & unit rate"
                            : isStoreLitreRateEnabled(org)
                            ? "Displays tank litres (e.g. 5,000 LTR) & ₹/LTR rate"
                            : "Displays step count (e.g. 75 NOS) & per-NOS rate"
                        }
                        checked={draft.showStepSubUnits}
                        onCheckedChange={(checked) => updateField("showStepSubUnits", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-tax-rows"
                        label="Show Tax Breakdown Rows Inside Table"
                        checked={draft.showTaxBreakdownRows}
                        onCheckedChange={(checked) => updateField("showTaxBreakdownRows", checked)}
                      />
                      <CustomizerToggleRow
                        id="design-show-hsn-summary"
                        label="Show HSN / SAC Tax Summary Table"
                        checked={draft.showHsnSummaryTable}
                        onCheckedChange={(checked) => updateField("showHsnSummaryTable", checked)}
                      />
                    </div>
                  </div>
                </>
              )}

              {activeTab === "footer" && (
                <>
                  <div className="rounded-xl border border-border px-3 py-1">
                    <CustomizerToggleRow
                      id="design-show-words"
                      label="Show Total Amount in Words"
                      checked={draft.showAmountInWords}
                      onCheckedChange={(checked) => updateField("showAmountInWords", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-bank"
                      label="Show Bank Details Box"
                      checked={draft.showBankDetails}
                      onCheckedChange={(checked) => updateField("showBankDetails", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-qr"
                      label="Show Payment QR Code & UPI ID"
                      checked={draft.showPaymentQr}
                      onCheckedChange={(checked) => updateField("showPaymentQr", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-payment-summary"
                      label="Show Received & Balance Amount"
                      checked={draft.showPaymentSummary}
                      onCheckedChange={(checked) => updateField("showPaymentSummary", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-terms"
                      label="Show Terms & Conditions"
                      checked={draft.showTerms}
                      onCheckedChange={(checked) => updateField("showTerms", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-signature"
                      label="Show Authorised Signatory Box"
                      checked={draft.showSignature}
                      onCheckedChange={(checked) => updateField("showSignature", checked)}
                    />
                    <CustomizerToggleRow
                      id="design-show-credsmart"
                      label="Show Powered By CREDSMART Footer"
                      checked={draft.showCredSmartFooter}
                      onCheckedChange={(checked) => updateField("showCredSmartFooter", checked)}
                    />
                  </div>

                  {draft.showSignature && (
                    <div className="space-y-1.5">
                      <Label htmlFor="design-signature-label" className="text-xs font-semibold">
                        Signature Heading Label
                      </Label>
                      <Input
                        id="design-signature-label"
                        value={draft.signatureLabel}
                        onChange={(e) => updateField("signatureLabel", e.target.value)}
                        placeholder="Authorised Signatory"
                        className="h-8 text-xs"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="design-footer-note" className="text-xs font-semibold">
                      Custom Declaration / Footer Note (Optional)
                    </Label>
                    <Input
                      id="design-footer-note"
                      value={draft.customFooterNote}
                      onChange={(e) => updateField("customFooterNote", e.target.value)}
                      placeholder="e.g. Subject to Gautam Buddha Nagar Jurisdiction. Thank you!"
                      className="h-8 text-xs"
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Live Preview */}
          <div className="lg:col-span-7 flex flex-col min-h-[420px] lg:min-h-0 bg-muted/30">
            <div className="px-4 py-2 border-b border-border bg-muted/40 flex items-center justify-between text-[11px] text-muted-foreground shrink-0">
              <span className="font-semibold text-foreground">Live Invoice Preview</span>
              <span>Updates immediately across Preview, PDF &amp; Print A4</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5">
              <SalesInvoicePreview {...resolvedPreview} design={draft} />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-3.5 sm:px-5 py-3 border-t border-border bg-background flex flex-wrap items-center justify-between gap-2 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs gap-1.5 text-muted-foreground"
            onClick={handleReset}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Default
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs gap-1.5"
              disabled={updateDesign.isPending}
              onClick={() => void handleSave()}
            >
              <Save className="w-3.5 h-3.5" />
              {updateDesign.isPending ? "Saving..." : "Save Customization"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
