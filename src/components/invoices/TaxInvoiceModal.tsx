import { useRef, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { STORE_METADATA } from "@/config/brand";
import { useOrganization } from "@/hooks/useOrganization";
import type { BusinessDocument } from "@/types/documents";
import { numberToIndianRupees } from "@/utils/numberToWords";
import { downloadInvoicePdf, shareInvoiceOnWhatsApp } from "@/utils/whatsappPdfShare";
import { downloadEwayBillJson } from "@/utils/gstExport";
import { getTransModeLabel } from "@/utils/ewayBillValidation";
import { EwayBillEditorModal } from "@/components/eway/EwayBillEditorModal";
import { useSendInvoice } from "@/hooks/useSendInvoice";
import { formatINR } from "@/lib/utils";
import Logo from "@/assets/logo.svg";
import CredSmartLogo from "@/assets/credsmart-logo.jpg";
import { toast } from "sonner";
import { Download, Mail, MessageCircle, Printer, ShieldCheck, Truck } from "lucide-react";

interface TaxInvoiceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  document: BusinessDocument | null;
}

export function TaxInvoiceModal({ open, onOpenChange, document: doc }: TaxInvoiceModalProps) {
  const printRef = useRef<HTMLDivElement>(null);
  const { org } = useOrganization();
  const { sendEmailInvoice, sending } = useSendInvoice();
  const [ewbModalOpen, setEwbModalOpen] = useState(false);

  if (!doc) return null;

  const supplierName = org?.name || STORE_METADATA.name;
  const supplierLegal = org?.legal_name || org?.name || STORE_METADATA.legalName;
  const supplierGstin = org?.gstin || STORE_METADATA.gstNumber;
  const supplierAddress = org?.address || STORE_METADATA.address;
  const supplierPhone = org?.phone || STORE_METADATA.phone;
  const supplierEmail = org?.email || STORE_METADATA.email;
  const supplierPlace =
    org?.state_code && org?.state ? `${org.state_code}-${org.state}` : STORE_METADATA.placeOfSupply;

  const amountWords = numberToIndianRupees(doc.grandTotal);
  const docLabel =
    doc.docType === "purchase_invoice"
      ? "Purchase Invoice"
      : doc.docType === "quotation"
      ? "Quotation / Estimate"
      : doc.docType === "delivery_challan"
      ? "Delivery Challan"
      : doc.docType === "proforma_invoice"
      ? "Proforma Invoice"
      : "Sales Invoice";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="print-invoice-dialog max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-border bg-muted/40 print:hidden">
          <div className="pr-8">
            <h2 className="text-sm font-black">{docLabel} #{doc.documentNumber}</h2>
            <p className="text-[11px] text-muted-foreground truncate">
              Original for Recipient • {supplierLegal}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:pr-6">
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
                  toast.error(err instanceof Error ? err.message : "Failed to export e-Way Bill JSON");
                }
              }}
            >
              <Download className="w-3.5 h-3.5" />
              EWB JSON
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={() => shareInvoiceOnWhatsApp(doc)}>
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

        <div className="overflow-y-auto p-3 sm:p-6 bg-white text-slate-900 print:overflow-visible print:p-0" ref={printRef}>
          <div className="border border-slate-300 rounded-xl overflow-hidden print:rounded-none">
            {/* Branded Dark Header */}
            <div className="bg-slate-900 text-white p-5 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-4 border-b-4 border-primary">
              <div className="flex items-center gap-3">
                <div className="bg-white rounded-lg p-1.5 w-16 h-11 flex items-center justify-center">
                  <img src={org?.logo_url || Logo} alt={supplierName} className="w-full h-full object-contain" />
                </div>
                <div>
                  <h1 className="text-xl font-black tracking-tight">{supplierName}</h1>
                  <p className="text-xs text-slate-300">{supplierLegal}</p>
                  <p className="text-[10px] text-orange-400 font-bold tracking-wider">
                    {STORE_METADATA.motto}
                  </p>
                </div>
              </div>
              <div className="sm:text-right print:text-right">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px] font-bold uppercase">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {docLabel}
                </span>
                <p className="text-sm font-mono font-bold mt-1">{doc.documentNumber}</p>
                <p className="text-xs text-slate-300">Date: {doc.docDate}</p>
              </div>
            </div>

            {/* Supplier & Buyer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 border-b border-slate-300 text-xs">
              <div className="p-4 border-b sm:border-b-0 print:border-b-0 sm:border-r print:border-r border-slate-300 space-y-1">
                <p className="text-[10px] font-bold uppercase text-slate-500">Supplier Details</p>
                <p className="font-bold text-sm">
                  {supplierLegal} ({supplierName})
                </p>
                <p className="text-slate-600">{supplierAddress}</p>
                <p>
                  GSTIN: <strong className="font-mono">{supplierGstin}</strong> | State:{" "}
                  {supplierPlace}
                </p>
                <p>
                  Phone: {supplierPhone} | {supplierEmail}
                </p>
              </div>
              <div className="p-4 space-y-1">
                <p className="text-[10px] font-bold uppercase text-slate-500">
                  {doc.billingAddress &&
                  doc.partyAddress &&
                  doc.billingAddress.trim() !== doc.partyAddress.trim()
                    ? "Bill To"
                    : "Bill & Ship To"}
                </p>
                <p className="font-bold text-sm">{doc.partyName}</p>
                {(doc.partyAddress || doc.billingAddress) && (
                  <p className="text-slate-600">{doc.partyAddress || doc.billingAddress}</p>
                )}
                {doc.billingAddress &&
                  doc.partyAddress &&
                  doc.billingAddress.trim() !== doc.partyAddress.trim() && (
                    <div className="pt-1.5 mt-1.5 border-t border-slate-200 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Ship To</p>
                      <p className="font-semibold text-slate-900">{doc.partyName}</p>
                      <p className="text-slate-600">
                        {doc.billingAddress}
                        {doc.billingPincode && !doc.billingAddress.includes(doc.billingPincode)
                          ? ` - ${doc.billingPincode}`
                          : ""}
                      </p>
                    </div>
                  )}
                <p>
                  GSTIN:{" "}
                  <strong className="font-mono">
                    {doc.partyGstin || "Unregistered / Commercial"}
                  </strong>
                </p>
                <p>
                  Place of Supply: <strong>{doc.placeOfSupply || STORE_METADATA.placeOfSupply}</strong>
                </p>
                {(doc.transportDetails?.vehicleNumber ||
                  doc.transportDetails?.ewayBillNo ||
                  doc.transportDetails?.lrNumber ||
                  doc.transportDetails?.transMode) && (
                  <p className="break-words">
                    {doc.transportDetails?.transMode && (
                      <>
                        Mode: <strong>{getTransModeLabel(doc.transportDetails.transMode)}</strong>
                      </>
                    )}
                    {doc.transportDetails?.transMode &&
                      (doc.transportDetails?.vehicleNumber ||
                        doc.transportDetails?.lrNumber ||
                        doc.transportDetails?.ewayBillNo) &&
                      " | "}
                    {doc.transportDetails?.vehicleNumber && (
                      <>
                        Vehicle No.:{" "}
                        <strong className="font-mono">{doc.transportDetails.vehicleNumber}</strong>
                      </>
                    )}
                    {doc.transportDetails?.vehicleNumber &&
                      (doc.transportDetails?.lrNumber || doc.transportDetails?.ewayBillNo) &&
                      " | "}
                    {doc.transportDetails?.lrNumber && (
                      <>
                        Transport Doc:{" "}
                        <strong className="font-mono">{doc.transportDetails.lrNumber}</strong>
                      </>
                    )}
                    {doc.transportDetails?.lrNumber && doc.transportDetails?.ewayBillNo && " | "}
                    {doc.transportDetails?.ewayBillNo && (
                      <>
                        e-Way Bill:{" "}
                        <strong className="font-mono">{doc.transportDetails.ewayBillNo}</strong>
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>

            {/* Line Items */}
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full min-w-[540px] print:min-w-0 text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                    <th className="p-2.5 text-center">#</th>
                    <th className="p-2.5 text-left">Description</th>
                    <th className="p-2.5 text-center">HSN</th>
                    <th className="p-2.5 text-right">Qty</th>
                    <th className="p-2.5 text-right">Rate</th>
                    <th className="p-2.5 text-right">Taxable</th>
                    <th className="p-2.5 text-right">GST</th>
                    <th className="p-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {doc.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="p-2.5 text-center">{idx + 1}</td>
                      <td className="p-2.5 font-semibold">
                        <div>{it.productName}</div>
                        {(it.steps && it.stepRate) || it.discountPercent > 0 ? (
                          <div className="text-[10px] font-normal text-slate-500">
                            {it.steps && it.stepRate
                              ? `${it.steps} Steps × ${formatINR(it.stepRate)}/step`
                              : ""}
                            {it.steps && it.stepRate && it.discountPercent > 0 ? " • " : ""}
                            {it.discountPercent > 0 ? `${it.discountPercent}% Volume Tier Off` : ""}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-2.5 text-center font-mono">{it.hsn || "76169990"}</td>
                      <td className="p-2.5 text-right font-mono">
                        {it.quantity} {it.unit}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatINR(it.rate)}</td>
                      <td className="p-2.5 text-right font-mono">{formatINR(it.taxableAmount)}</td>
                      <td className="p-2.5 text-right font-mono">
                        {it.taxRate}% ({formatINR(it.cgstAmount + it.sgstAmount + it.igstAmount)})
                      </td>
                      <td className="p-2.5 text-right font-bold font-mono">
                        {formatINR(it.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals & Words */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 border-t border-slate-300 bg-slate-50 text-xs">
              <div className="p-4 border-b sm:border-b-0 print:border-b-0 sm:border-r print:border-r border-slate-300 space-y-2">
                <p className="text-[10px] font-bold uppercase text-slate-500">Amount in Words</p>
                <p className="font-bold text-slate-900">{amountWords}</p>
                {doc.notes && (
                  <p className="text-slate-600 pt-1">
                    <strong>Notes:</strong> {doc.notes}
                  </p>
                )}
              </div>
              <div className="p-4 space-y-1.5 font-mono">
                <div className="flex justify-between">
                  <span>Taxable Value</span>
                  <span>{formatINR(doc.taxableTotal)}</span>
                </div>
                {doc.igstTotal > 0 ? (
                  <div className="flex justify-between">
                    <span>IGST</span>
                    <span>{formatINR(doc.igstTotal)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span>CGST</span>
                      <span>{formatINR(doc.cgstTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST</span>
                      <span>{formatINR(doc.sgstTotal)}</span>
                    </div>
                  </>
                )}
                {doc.roundOff !== 0 && (
                  <div className="flex justify-between">
                    <span>Round Off</span>
                    <span>{formatINR(doc.roundOff)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black border-t border-slate-300 pt-2 text-slate-900">
                  <span>Grand Total</span>
                  <span>{formatINR(doc.grandTotal)}</span>
                </div>
              </div>
            </div>
            {/* Powered By CREDSMART Footer */}
            <div className="px-4 py-2.5 border-t border-slate-300 bg-white flex items-center justify-center">
              <div className="inline-flex flex-wrap items-center justify-center gap-2.5 text-xs text-slate-600">
                <span className="font-medium">Powered By CREDSMART</span>
                <img
                  src={CredSmartLogo}
                  alt="CREDSMART"
                  className="h-9 w-auto object-contain shrink-0"
                />
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
      <EwayBillEditorModal
        open={ewbModalOpen}
        onOpenChange={setEwbModalOpen}
        initialDocument={doc}
      />
    </Dialog>
  );
}
