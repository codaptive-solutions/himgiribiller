import { useRef, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  SalesInvoicePreview,
  type PreviewAdditionalCharge,
  type PreviewInvoiceLine,
  type PreviewShippingAddress,
} from "@/components/invoices/SalesInvoicePreview";
import {
  CustomizeInvoiceModal,
  type CustomizePreviewData,
} from "@/components/invoices/CustomizeInvoiceModal";
import { EwayBillEditorModal } from "@/components/eway/EwayBillEditorModal";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import {
  useInvoiceDesignSettings,
  type BankAccountRecord,
  type InvoiceDesignSettings,
} from "@/hooks/useStoreSettings";
import type { BusinessDocument } from "@/types/documents";
import { downloadInvoicePdf } from "@/utils/whatsappPdfShare";
import { CheckCircle2, Download, Paintbrush, Printer, Truck, X } from "lucide-react";

interface SavedReceiptPreviewModalProps {
  open: boolean;
  onClose: () => void;
  document: BusinessDocument | null;
  mode: "sales" | "purchase" | "quotation" | "delivery_challan" | "proforma_invoice";
  org: OrgData | null;
  party: PartyRecord | null;
  shippingAddress?: PreviewShippingAddress | null;
  previewLines: PreviewInvoiceLine[];
  additionalCharges: PreviewAdditionalCharge[];
  additionalChargesBase: number;
  additionalChargesTax: number;
  discountAmount: number;
  isInterState: boolean;
  showDueDate: boolean;
  dueDate?: string;
  poNumber?: string;
  ewayBillNumber?: string;
  vehicleNumber?: string;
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

export function SavedReceiptPreviewModal({
  open,
  onClose,
  document: savedDoc,
  mode,
  org,
  party,
  shippingAddress,
  previewLines,
  additionalCharges,
  additionalChargesBase,
  additionalChargesTax,
  discountAmount,
  isInterState,
  showDueDate,
  dueDate,
  poNumber,
  ewayBillNumber,
  vehicleNumber,
  showNotes,
  notes,
  showTerms,
  terms,
  bankAccount,
  qrCodeDataUrl,
  qrVpa,
  signatureDataUrl,
  design,
}: SavedReceiptPreviewModalProps) {
  const receiptRef = useRef<HTMLDivElement>(null);
  const [ewbModalOpen, setEwbModalOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const { data: savedDesign } = useInvoiceDesignSettings(org?.id || savedDoc?.organizationId);
  const activeDesign = design || savedDesign;

  if (!savedDoc) return null;

  const effectiveParty: PartyRecord | null = party || {
    id: savedDoc.partyId || "saved-party",
    org_id: savedDoc.organizationId,
    party_type: savedDoc.partyType || "customer",
    name: savedDoc.partyName,
    phone: savedDoc.partyPhone || "",
    email: savedDoc.partyEmail || "",
    address: savedDoc.partyAddress || "",
    city: "",
    state: "",
    state_code: "",
    pincode:
      !savedDoc.billingAddress ||
      savedDoc.billingAddress.trim() === (savedDoc.partyAddress || "").trim()
        ? savedDoc.billingPincode || ""
        : "",
    gstin: savedDoc.partyGstin || "",
    pan:
      savedDoc.partyGstin && savedDoc.partyGstin.trim().length >= 12
        ? savedDoc.partyGstin.trim().slice(2, 12)
        : "",
    opening_balance: 0,
    balance_type: "receivable",
    is_active: true,
  };

  const resolvedPreviewLines: PreviewInvoiceLine[] =
    previewLines.length > 0
      ? previewLines
      : savedDoc.items.map((it, idx) => ({
          id: it.id || `saved-item-${idx}`,
          productName: it.productName,
          hsn: it.hsn || "",
          quantity: it.quantity,
          unit: it.unit || "PCS",
          rate: it.rate,
          discountPercent: it.discountPercent,
          taxRate: it.taxRate,
          lineTotal: it.lineTotal,
          taxableAmount: it.taxableAmount,
          discountAmount: it.discountAmount,
          cgstAmount: it.cgstAmount,
          sgstAmount: it.sgstAmount,
          igstAmount: it.igstAmount,
          steps: it.steps,
          stepRate: it.stepRate,
          litres: it.litres,
          litreRate: it.litreRate,
          altQty: it.altQty,
          altUnit: it.altUnit,
        }));

  const effectiveShipping: PreviewShippingAddress | null =
    shippingAddress ||
    (savedDoc.billingAddress || savedDoc.partyAddress || savedDoc.partyName
      ? {
          name: savedDoc.partyName,
          address: savedDoc.billingAddress || savedDoc.partyAddress || "",
          pincode: savedDoc.billingPincode || "",
          phone: savedDoc.partyPhone || "",
        }
      : null);

  const docLabel =
    mode === "purchase"
      ? "Purchase Invoice"
      : mode === "quotation"
      ? "Quotation / Estimate"
      : mode === "delivery_challan"
      ? "Delivery Challan"
      : mode === "proforma_invoice"
      ? "Proforma Invoice"
      : "Sales Invoice";

  const previewProps: CustomizePreviewData = {
    mode,
    org,
    invoiceNumber: savedDoc.documentNumber,
    originalInvoiceNumber: savedDoc.originalInvoiceNumber,
    invoiceDate: savedDoc.docDate,
    dueDate,
    showDueDate,
    poNumber,
    ewayBillNumber,
    vehicleNumber,
    lrNumber: savedDoc.transportDetails?.lrNumber,
    transMode: savedDoc.transportDetails?.transMode,
    placeOfSupply: savedDoc.placeOfSupply,
    party: effectiveParty,
    shippingAddress: effectiveShipping,
    lines: resolvedPreviewLines,
    subtotal: savedDoc.subtotal,
    taxableTotal: savedDoc.taxableTotal,
    cgstTotal: savedDoc.cgstTotal,
    sgstTotal: savedDoc.sgstTotal,
    igstTotal: savedDoc.igstTotal,
    taxTotal: savedDoc.taxTotal,
    isInterState,
    additionalCharges,
    additionalChargesBase,
    additionalChargesTax,
    discountAmount,
    roundOff: savedDoc.roundOff,
    grandTotal: savedDoc.grandTotal,
    amountReceived: savedDoc.paidAmount,
    balanceAmount: savedDoc.balanceDue,
    showNotes,
    notes,
    showTerms,
    terms,
    bankAccount,
    qrCodeDataUrl,
    qrVpa,
    signatureDataUrl,
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <DialogContent className="print-invoice-dialog max-w-5xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden [&>button]:hidden">
          {/* Action Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-5 py-3 border-b border-border bg-muted/40 print:hidden shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold truncate">
                  {docLabel} #{savedDoc.documentNumber}
                </h2>
                <p className="text-[11px] text-muted-foreground truncate">
                  Receipt saved • Preview, download PDF, print, or generate e-Way Bill
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-3 text-xs"
                onClick={() => setCustomizeOpen(true)}
              >
                <Paintbrush className="w-3.5 h-3.5 text-primary" />
                Customize
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-3 text-xs"
                onClick={() => downloadInvoicePdf(savedDoc, receiptRef.current)}
              >
                <Download className="w-3.5 h-3.5" />
                Save PDF
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-3 text-xs"
                onClick={() => window.print()}
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-3 text-xs"
                onClick={() => setEwbModalOpen(true)}
              >
                <Truck className="w-3.5 h-3.5 text-primary" />
                Generate E-Way Bill
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 px-3 text-xs"
                onClick={onClose}
              >
                <X className="w-3.5 h-3.5" />
                Close
              </Button>
            </div>
          </div>

          {/* Receipt Preview Container */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-muted/20 print:bg-white print:overflow-visible print:p-0">
            <div ref={receiptRef}>
              <SalesInvoicePreview {...previewProps} design={activeDesign} />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <CustomizeInvoiceModal
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        orgId={org?.id || savedDoc.organizationId}
        org={org}
        previewData={previewProps}
      />

      <EwayBillEditorModal
        open={ewbModalOpen}
        onOpenChange={setEwbModalOpen}
        initialDocument={savedDoc}
      />
    </>
  );
}
