import { useRef, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { EwayBillRecord } from "@/types/ewayBill";
import { downloadEwayRecordsJson } from "@/services/ewayBillService";
import { getTransModeLabel, usesRoadVehicleNo } from "@/utils/ewayBillValidation";
import { captureElementToA4PdfBlob, triggerBlobDownload } from "@/utils/whatsappPdfShare";
import { formatINR } from "@/lib/utils";
import { STORE_METADATA } from "@/config/brand";
import { toast } from "sonner";
import { Download, FileJson, Printer, Share2, Truck } from "lucide-react";

interface EwayBillSlipModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ewayBill: EwayBillRecord | null;
}

export function EwayBillSlipModal({ open, onOpenChange, ewayBill }: EwayBillSlipModalProps) {
  const slipRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  if (!ewayBill) return null;

  const handleDownloadPdf = async () => {
    if (!slipRef.current) return;
    setDownloading(true);
    try {
      const blob = await captureElementToA4PdfBlob(slipRef.current);
      triggerBlobDownload(blob, `EWB_${ewayBill.ewayBillNo}.pdf`);
      toast.success("Form GST EWB-01 PDF downloaded");
    } catch {
      toast.error("Failed to generate EWB PDF");
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = () => {
    const msg =
      `e-Way Bill (${STORE_METADATA.name})\n` +
      `EBN: ${ewayBill.ewayBillNo}\n` +
      `Doc: ${ewayBill.docNo} (${ewayBill.docDate})\n` +
      `To: ${ewayBill.toTrdName}\n` +
      `Vehicle: ${ewayBill.vehicleNo || "Pending Part-B"}\n` +
      `Value: ${formatINR(ewayBill.totInvValue)}\n` +
      `Valid Upto: ${new Date(ewayBill.validUpto).toLocaleString("en-IN")}`;

    if (navigator.share) {
      navigator.share({ title: `e-Way Bill ${ewayBill.ewayBillNo}`, text: msg }).catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(msg);
      toast.success("e-Way Bill summary copied");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="print-invoice-dialog max-w-4xl max-h-[92dvh] flex flex-col p-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 sm:px-5 py-3 border-b border-border bg-muted/40 print:hidden">
          <div className="pr-8">
            <h2 className="text-sm font-black flex items-center gap-2">
              <Truck className="w-4 h-4 text-primary" />
              Form GST EWB-01 • {ewayBill.ewayBillNo}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {ewayBill.isPortalVerified ? "Portal EBN Recorded" : "Draft / Export JSON to ewaybillgst.gov.in"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:pr-6">
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              disabled={downloading}
              onClick={handleDownloadPdf}
            >
              <Download className="w-3.5 h-3.5" />
              {downloading ? "PDF..." : "PDF"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => {
                try {
                  downloadEwayRecordsJson([ewayBill]);
                  toast.success("NIC EWB JSON downloaded for ewaybillgst.gov.in");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to export NIC EWB JSON");
                }
              }}
            >
              <FileJson className="w-3.5 h-3.5 text-primary" />
              NIC JSON
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2.5 text-xs" onClick={handleShare}>
              <Share2 className="w-3.5 h-3.5 text-emerald-600" />
              Share
            </Button>
            <Button size="sm" className="h-8 px-2.5 text-xs" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" />
              Print A4
            </Button>
          </div>
        </div>

        <div className="overflow-y-auto p-3 sm:p-6 bg-white text-slate-900 print:overflow-visible print:p-0" ref={slipRef}>
          <div className="border border-slate-300 rounded-xl overflow-hidden print:rounded-none text-xs">
            <div className="bg-slate-900 text-white p-4 sm:p-5 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-3 border-b-4 border-primary">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-orange-400 font-bold">
                  Form GST EWB-01 • {ewayBill.fromTrdName}
                </p>
                <h1 className="text-lg font-black font-mono mt-0.5 break-all">{ewayBill.ewayBillNo}</h1>
                <p className="text-[11px] text-slate-300">
                  Doc #{ewayBill.docNo} ({ewayBill.docType}) • Dated {ewayBill.docDate}
                </p>
              </div>
              <div className="sm:text-right print:text-right space-y-1">
                <Badge className="uppercase bg-white/15 text-white border-white/20">
                  {ewayBill.status.replace(/_/g, " ")}
                </Badge>
                <p className="text-[11px] text-slate-300">
                  Valid Upto: {new Date(ewayBill.validUpto).toLocaleString("en-IN")}
                </p>
              </div>
            </div>

            {/* Part-A */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 border-b border-slate-300">
              <div className="p-4 border-b sm:border-b-0 print:border-b-0 sm:border-r print:border-r border-slate-300 space-y-1">
                <p className="text-[10px] font-bold uppercase text-slate-500">Part-A • Consignor (From)</p>
                <p className="font-bold text-sm">{ewayBill.fromTrdName}</p>
                <p className="font-mono">GSTIN: {ewayBill.fromGstin}</p>
                <p className="text-slate-600">{ewayBill.fromAddr1}</p>
                <p>
                  {ewayBill.fromPlace} • PIN: <strong className="font-mono">{ewayBill.fromPincode}</strong> • State:{" "}
                  {ewayBill.fromStateCode}
                </p>
              </div>
              <div className="p-4 space-y-1">
                <p className="text-[10px] font-bold uppercase text-slate-500">Part-A • Consignee (To)</p>
                <p className="font-bold text-sm">{ewayBill.toTrdName}</p>
                <p className="font-mono">GSTIN: {ewayBill.toGstin}</p>
                <p className="text-slate-600">{ewayBill.toAddr1}</p>
                <p>
                  {ewayBill.toPlace} • PIN: <strong className="font-mono">{ewayBill.toPincode}</strong> • State:{" "}
                  {ewayBill.toStateCode}
                </p>
              </div>
            </div>

            {/* Goods Table */}
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full min-w-[520px] print:min-w-0 border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                    <th className="p-2.5 text-left">Item Description</th>
                    <th className="p-2.5 text-center">HSN</th>
                    <th className="p-2.5 text-right">Qty</th>
                    <th className="p-2.5 text-right">Taxable</th>
                    <th className="p-2.5 text-right">GST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {ewayBill.itemList.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="p-2.5 font-semibold">{it.productName}</td>
                      <td className="p-2.5 text-center font-mono">{it.hsnCode}</td>
                      <td className="p-2.5 text-right font-mono">
                        {it.quantity} {it.qtyUnit}
                      </td>
                      <td className="p-2.5 text-right font-mono">{formatINR(it.taxableAmount)}</td>
                      <td className="p-2.5 text-right font-mono">
                        {formatINR(it.cgstAmount + it.sgstAmount + it.igstAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Part-B & Value */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 border-t border-slate-300 bg-slate-50">
              <div className="p-4 border-b sm:border-b-0 print:border-b-0 sm:border-r print:border-r border-slate-300 space-y-1">
                <p className="text-[10px] font-bold uppercase text-slate-500">Part-B • Transport Details</p>
                <p>
                  Mode: <strong>{getTransModeLabel(ewayBill.transMode)}</strong> • Distance:{" "}
                  <strong>{ewayBill.transDistance} km</strong>
                </p>
                {(ewayBill.vehicleNo || usesRoadVehicleNo(ewayBill.transMode)) && (
                  <p>
                    Vehicle No.:{" "}
                    <strong className="font-mono">{ewayBill.vehicleNo || "Pending Part-B"}</strong>
                  </p>
                )}
                {ewayBill.transporterName && (
                  <p>
                    Transporter: {ewayBill.transporterName}{" "}
                    {ewayBill.transporterId ? `(${ewayBill.transporterId})` : ""}
                  </p>
                )}
                {ewayBill.transDocNo && (
                  <p>
                    Transport Doc No.: <strong className="font-mono">{ewayBill.transDocNo}</strong>
                    {ewayBill.transDocDate ? ` (${ewayBill.transDocDate})` : ""}
                  </p>
                )}
              </div>
              <div className="p-4 space-y-1 font-mono">
                <div className="flex justify-between">
                  <span>Taxable Value</span>
                  <span>{formatINR(ewayBill.totalValue)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Total GST (CGST+SGST+IGST)</span>
                  <span>{formatINR(ewayBill.cgstValue + ewayBill.sgstValue + ewayBill.igstValue)}</span>
                </div>
                <div className="flex justify-between text-sm font-black border-t border-slate-300 pt-1.5">
                  <span>Total Consignment Value</span>
                  <span>{formatINR(ewayBill.totInvValue)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
