import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { STORE_METADATA } from "@/config/brand";
import { useOrganization, type OrgData } from "@/hooks/useOrganization";
import {
  useBankAccounts,
  useInvoiceDesignSettings,
  useInvoiceSignature,
} from "@/hooks/useStoreSettings";
import type { BusinessDocument } from "@/types/documents";
import type { PartyRecord } from "@/services/partiesService";
import { isInterStateSupply } from "@/utils/invoiceCalculations";
import { downloadInvoicePdf, shareInvoiceOnWhatsApp } from "@/utils/whatsappPdfShare";
import { downloadEwayBillJson } from "@/utils/gstExport";
import { buildUpiPaymentUri, generateUpiQrDataUrl } from "@/utils/upiQr";
import { getEditRouteForDocument } from "@/utils/documentRoutes";
import { EwayBillEditorModal } from "@/components/eway/EwayBillEditorModal";
import {
  SalesInvoicePreview,
  type PreviewAdditionalCharge,
  type PreviewInvoiceLine,
} from "@/components/invoices/SalesInvoicePreview";
import {
  CustomizeInvoiceModal,
  type CustomizePreviewData,
} from "@/components/invoices/CustomizeInvoiceModal";
import { useSendInvoice } from "@/hooks/useSendInvoice";
import { toast } from "sonner";
import { Download, Mail, MessageCircle, Paintbrush, Pencil, Printer, Truck } from "lucide-react";

interface TaxInvoiceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  document: BusinessDocument | null;
  onEdit?: (doc: BusinessDocument) => void;
}

export function TaxInvoiceModal({
  open,
  onOpenChange,
  document: doc,
  onEdit,
}: TaxInvoiceModalProps) {
  const navigate = useNavigate();
  const printRef = useRef<HTMLDivElement>(null);
  const { org } = useOrganization();
  const { data: rawBankAccounts } = useBankAccounts(org?.id);
  const bankAccounts = useMemo(
    () => (Array.isArray(rawBankAccounts) ? rawBankAccounts : []),
    [rawBankAccounts]
  );
  const { data: savedSignature } = useInvoiceSignature(org?.id);
  const { data: invoiceDesign } = useInvoiceDesignSettings(org?.id);
  const { sendEmailInvoice, sending } = useSendInvoice();
  const [ewbModalOpen, setEwbModalOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);

  const primaryBankAccount = useMemo(
    () => bankAccounts.find((b) => b.upiId || b.accountNumber) || bankAccounts[0] || null,
    [bankAccounts]
  );

  const qrAccount = useMemo(() => {
    if (primaryBankAccount?.upiId) return primaryBankAccount;
    if (org?.upi_id) {
      return {
        id: "org-upi",
        accountName: org.legal_name || org.name || STORE_METADATA.legalName,
        openingBalance: "0",
        asOfDate: "",
        hasBankDetails: false,
        upiId: org.upi_id,
      };
    }
    return null;
  }, [primaryBankAccount, org]);

  const qrPayload = useMemo(
    () =>
      buildUpiPaymentUri(qrAccount, doc?.grandTotal || 0, {
        payeeName: org?.legal_name || org?.name || STORE_METADATA.legalName,
        invoiceNo: doc?.documentNumber,
      }),
    [qrAccount, doc?.grandTotal, doc?.documentNumber, org?.legal_name, org?.name]
  );

  useEffect(() => {
    let cancelled = false;
    if (!open || !qrPayload.uri) {
      setQrCodeDataUrl(null);
      return;
    }
    generateUpiQrDataUrl(qrPayload.uri, 128)
      .then((url) => {
        if (!cancelled) setQrCodeDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrCodeDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, qrPayload.uri]);

  if (!doc) return null;

  const supplierName = org?.name || STORE_METADATA.name;
  const supplierLegal = org?.legal_name || org?.name || STORE_METADATA.legalName;
  const supplierGstin = org?.gstin || STORE_METADATA.gstNumber;
  const supplierAddress = org?.address || STORE_METADATA.address;
  const supplierPlace =
    org?.state_code && org?.state ? `${org.state_code}-${org.state}` : STORE_METADATA.placeOfSupply;

  const effectiveOrg: OrgData = org || {
    id: doc.organizationId || "default",
    name: supplierName,
    legal_name: supplierLegal,
    address: supplierAddress,
    phone: STORE_METADATA.rawPhone,
    email: STORE_METADATA.email,
    gstin: supplierGstin,
    pan: supplierGstin.slice(2, 12),
    state: STORE_METADATA.stateName,
    state_code: STORE_METADATA.stateCode,
    pincode: STORE_METADATA.addressDetails.pincode,
    invoice_prefix: "INV",
    logo_url: "",
    tax_rate: STORE_METADATA.defaultGstRate,
    business_type: "Wholesale Hardware & Ladders",
  };

  const docLabel =
    doc.docType === "purchase_invoice"
      ? "Purchase Invoice"
      : doc.docType === "quotation"
      ? "Quotation / Estimate"
      : doc.docType === "delivery_challan"
      ? "Delivery Challan"
      : doc.docType === "proforma_invoice"
      ? "Proforma Invoice"
      : "Tax Invoice";

  const previewMode =
    doc.docType === "purchase_invoice"
      ? "purchase"
      : doc.docType === "quotation"
      ? "quotation"
      : doc.docType === "delivery_challan"
      ? "delivery_challan"
      : doc.docType === "proforma_invoice"
      ? "proforma_invoice"
      : "sales";

  const previewParty: PartyRecord = {
    id: doc.partyId || "doc-party",
    org_id: doc.organizationId,
    party_type: doc.partyType || "customer",
    name: doc.partyName,
    phone: doc.partyPhone || "",
    email: doc.partyEmail || "",
    address: doc.partyAddress || "",
    city: "",
    state: "",
    state_code: "",
    pincode:
      !doc.billingAddress || doc.billingAddress.trim() === (doc.partyAddress || "").trim()
        ? doc.billingPincode || ""
        : "",
    gstin: doc.partyGstin || "",
    pan:
      doc.partyGstin && doc.partyGstin.trim().length >= 12
        ? doc.partyGstin.trim().slice(2, 12)
        : "",
    opening_balance: 0,
    balance_type: "receivable",
    is_active: true,
  };

  const previewLines: PreviewInvoiceLine[] = doc.items.map((it, idx) => ({
    id: it.id || `doc-item-${idx}`,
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

  const itemsTaxableSum = doc.items.reduce((sum, it) => sum + Number(it.taxableAmount || 0), 0);
  const extraChargeBase = Number((doc.taxableTotal - itemsTaxableSum).toFixed(2));
  const extraCharges: PreviewAdditionalCharge[] =
    extraChargeBase > 0.05
      ? [
          {
            id: "doc-extra-charges",
            name: "Additional Charges",
            amount: String(extraChargeBase),
            taxRate: "0",
          },
        ]
      : [];

  const isInterState =
    doc.igstTotal > 0 ||
    (doc.cgstTotal === 0 &&
      doc.sgstTotal === 0 &&
      isInterStateSupply(
        effectiveOrg.gstin || effectiveOrg.state_code,
        doc.partyGstin || doc.placeOfSupply
      ));

  const itemsTaxSum = doc.items.reduce(
    (sum, it) =>
      sum + Number(it.cgstAmount || 0) + Number(it.sgstAmount || 0) + Number(it.igstAmount || 0),
    0
  );
  const extraChargeTax = Math.max(0, Number((doc.taxTotal - itemsTaxSum).toFixed(2)));

  const previewProps: CustomizePreviewData = {
    mode: previewMode,
    org: effectiveOrg,
    invoiceNumber: doc.documentNumber,
    originalInvoiceNumber: doc.originalInvoiceNumber,
    invoiceDate: doc.docDate,
    dueDate: doc.dueDate,
    showDueDate: Boolean(doc.dueDate),
    poNumber: doc.referenceNumber,
    ewayBillNumber: doc.transportDetails?.ewayBillNo,
    vehicleNumber: doc.transportDetails?.vehicleNumber,
    lrNumber: doc.transportDetails?.lrNumber,
    transMode: doc.transportDetails?.transMode,
    placeOfSupply: doc.placeOfSupply || supplierPlace,
    party: previewParty,
    shippingAddress: {
      name: doc.partyName,
      address: doc.billingAddress || doc.partyAddress || "",
      pincode: doc.billingPincode || "",
      phone: doc.partyPhone || "",
    },
    lines: previewLines,
    subtotal: doc.subtotal,
    taxableTotal: doc.taxableTotal,
    cgstTotal: doc.cgstTotal,
    sgstTotal: doc.sgstTotal,
    igstTotal: doc.igstTotal,
    taxTotal: doc.taxTotal,
    isInterState,
    additionalCharges: extraCharges,
    additionalChargesBase: extraChargeBase > 0.05 ? extraChargeBase : 0,
    additionalChargesTax: extraChargeTax,
    discountAmount: doc.discountTotal,
    roundOff: doc.roundOff,
    grandTotal: doc.grandTotal,
    amountReceived: doc.paidAmount,
    balanceAmount: doc.balanceDue,
    showNotes: Boolean(doc.notes?.trim()),
    notes: doc.notes || "",
    showTerms: true,
    terms:
      doc.terms?.trim() ||
      "1. Goods once sold will not be taken back or exchanged\n2. All disputes are subject to jurisdiction only",
    bankAccount: primaryBankAccount,
    qrCodeDataUrl,
    qrVpa: qrPayload.vpa,
    signatureDataUrl: savedSignature?.dataUrl || null,
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="print-invoice-dialog max-w-4xl max-h-[92dvh] flex flex-col p-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-border bg-muted/40 print:hidden">
          <div className="pr-8">
            <h2 className="text-sm font-black">
              {docLabel} #{doc.documentNumber}
            </h2>
            <p className="text-[11px] text-muted-foreground truncate">
              Original for Recipient • {supplierLegal}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:pr-6">
            {(onEdit || getEditRouteForDocument(doc)) && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-2.5 text-xs"
                onClick={() => {
                  onOpenChange(false);
                  if (onEdit) {
                    onEdit(doc);
                  } else {
                    const editRoute = getEditRouteForDocument(doc);
                    if (editRoute) navigate(editRoute);
                  }
                }}
              >
                <Pencil className="w-3.5 h-3.5 text-primary" />
                Edit
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => setCustomizeOpen(true)}
            >
              <Paintbrush className="w-3.5 h-3.5 text-primary" />
              Customize
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => downloadInvoicePdf(doc, printRef.current)}
            >
              <Download className="w-3.5 h-3.5" />
              PDF
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => setEwbModalOpen(true)}
            >
              <Truck className="w-3.5 h-3.5 text-primary" />
              e-Way Bill
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => {
                try {
                  const count = downloadEwayBillJson(
                    {
                      gstin: supplierGstin,
                      name: supplierName,
                      legalName: supplierLegal,
                      address: supplierAddress,
                      stateCode: org?.state_code || STORE_METADATA.stateCode,
                      pincode: org?.pincode,
                    },
                    [doc]
                  );
                  if (count > 0) {
                    toast.success(
                      "e-Way Bill JSON downloaded. Upload at ewaybillgst.gov.in → e-Waybill → Generate Bulk."
                    );
                  } else {
                    toast.info("This document type cannot be exported as an e-Way Bill.");
                  }
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : "Failed to export e-Way Bill JSON"
                  );
                }
              }}
            >
              <Download className="w-3.5 h-3.5" />
              EWB JSON
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => shareInvoiceOnWhatsApp(doc)}
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              WhatsApp
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              disabled={sending}
              onClick={() => sendEmailInvoice(doc)}
            >
              <Mail className="w-3.5 h-3.5 text-primary" />
              {sending ? "Sending..." : "Email"}
            </Button>
            <Button size="sm" className="h-8 px-2.5 text-xs" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" />
              Print A4
            </Button>
          </div>
        </div>

        <div
          className="overflow-y-auto p-3 sm:p-5 bg-muted/20 print:bg-white print:overflow-visible print:p-0"
          ref={printRef}
        >
          <SalesInvoicePreview {...previewProps} design={invoiceDesign} />
        </div>
      </DialogContent>
    </Dialog>

    <CustomizeInvoiceModal
      open={customizeOpen}
      onOpenChange={setCustomizeOpen}
      orgId={org?.id}
      org={effectiveOrg}
      previewData={previewProps}
    />

    <EwayBillEditorModal
      open={ewbModalOpen}
      onOpenChange={setEwbModalOpen}
      initialDocument={doc}
    />
    </>
  );
}
