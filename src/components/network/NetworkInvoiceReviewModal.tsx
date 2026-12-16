import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { NetworkInvoice } from "@/types/networkInvoicing";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Package,
  Receipt,
  Sparkles,
  User,
  XCircle,
} from "lucide-react";
import { formatINR } from "@/lib/utils";

interface NetworkInvoiceReviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: NetworkInvoice | null;
  onApprove?: (invoiceId: string) => Promise<boolean>;
  onReject?: (invoiceId: string, reason?: string) => Promise<boolean>;
  isApproving?: boolean;
  isRejecting?: boolean;
}

export function NetworkInvoiceReviewModal({
  open,
  onOpenChange,
  invoice,
  onApprove,
  onReject,
  isApproving = false,
  isRejecting = false,
}: NetworkInvoiceReviewModalProps) {
  const [rejectPromptOpen, setRejectPromptOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  if (!invoice) return null;

  const isPending = invoice.status === "pending";
  const isApproved = invoice.status === "approved";
  const isRejected = invoice.status === "rejected";

  const handleApprove = async () => {
    if (!onApprove) return;
    const ok = await onApprove(invoice.id);
    if (ok) onOpenChange(false);
  };

  const handleConfirmReject = async () => {
    if (!onReject) return;
    const ok = await onReject(invoice.id, rejectReason || "Declined by recipient");
    if (ok) {
      setRejectPromptOpen(false);
      setRejectReason("");
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92dvh] overflow-y-auto p-0 gap-0">
        <DialogHeader className="p-4 sm:p-6 border-b border-border bg-gradient-to-r from-primary/10 via-primary/5 to-transparent">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-xl bg-primary/15 text-primary">
                <Receipt className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <DialogTitle className="text-lg font-black">
                    B2B Invoice #{invoice.invoiceNumber}
                  </DialogTitle>
                  {isPending && (
                    <Badge className="bg-amber-500/15 text-amber-700 border-amber-500/30">
                      <Sparkles className="w-3 h-3 mr-1" />
                      Pending Auto-Inward
                    </Badge>
                  )}
                  {isApproved && (
                    <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Inwarded ({invoice.purchaseInvoiceNumber})
                    </Badge>
                  )}
                  {isRejected && (
                    <Badge variant="destructive">
                      <XCircle className="w-3 h-3 mr-1" />
                      Rejected
                    </Badge>
                  )}
                </div>
                <DialogDescription className="mt-1">
                  Issued by <strong className="text-foreground">{invoice.senderOrgName}</strong>
                </DialogDescription>
              </div>
            </div>

            <div className="text-left sm:text-right pr-6">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Grand Total
              </p>
              <p className="text-2xl font-black text-primary font-mono">
                {formatINR(invoice.grandTotal)}
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-muted-foreground">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                <span>Seller / Supplier</span>
              </div>
              <p className="text-sm font-bold">{invoice.senderOrgName}</p>
              {invoice.senderOrgGstin && (
                <p className="text-xs text-muted-foreground font-mono">
                  GSTIN: {invoice.senderOrgGstin}
                </p>
              )}
              {invoice.senderOrgPhone && (
                <p className="text-xs text-muted-foreground">Phone: {invoice.senderOrgPhone}</p>
              )}
              {invoice.senderOrgAddress && (
                <p className="text-xs text-muted-foreground">{invoice.senderOrgAddress}</p>
              )}
            </div>

            <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-muted-foreground">
                <User className="w-3.5 h-3.5 text-emerald-600" />
                <span>Recipient / Buyer</span>
              </div>
              <p className="text-sm font-bold">{invoice.recipientOrgName}</p>
              {invoice.recipientGstin && (
                <p className="text-xs text-muted-foreground font-mono">
                  GSTIN: {invoice.recipientGstin}
                </p>
              )}
              {invoice.recipientPhone && (
                <p className="text-xs text-muted-foreground">Phone: {invoice.recipientPhone}</p>
              )}
              {invoice.recipientAddress && (
                <p className="text-xs text-muted-foreground">{invoice.recipientAddress}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-xl bg-muted/30 border border-border text-xs">
            <div>
              <span className="text-[11px] text-muted-foreground block">Invoice Date</span>
              <span className="font-bold">{invoice.docDate}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Due Date</span>
              <span className="font-bold">{invoice.dueDate || invoice.docDate}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Payment Mode</span>
              <span className="font-bold">{invoice.paymentMethod || "Credit"}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">GST Tax Total</span>
              <span className="font-bold font-mono">{formatINR(invoice.taxTotal)}</span>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
              <Package className="w-4 h-4 text-primary" />
              <span>Line Items ({invoice.items.length})</span>
            </h3>
            <div className="rounded-xl border border-border overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/60 text-[11px] uppercase text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2">HSN</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">GST %</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {invoice.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td className="px-3 py-2 text-muted-foreground">{idx + 1}</td>
                      <td className="px-3 py-2 font-semibold">{it.productName}</td>
                      <td className="px-3 py-2 font-mono">{it.hsn || "76169990"}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {it.quantity} {it.unit}
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{formatINR(it.rate)}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.taxRate}%</td>
                      <td className="px-3 py-2 text-right font-bold font-mono">
                        {formatINR(it.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {rejectPromptOpen && (
            <div className="p-4 rounded-xl border border-destructive/40 bg-destructive/5 space-y-3">
              <p className="text-xs font-bold text-destructive">Rejection Reason (Optional)</p>
              <Input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter reason for rejection"
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setRejectPromptOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmReject}
                  disabled={isRejecting}
                >
                  {isRejecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Reject
                </Button>
              </div>
            </div>
          )}

          {isPending && !rejectPromptOpen && (
            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2 border-t border-border">
              {onReject && (
                <Button
                  variant="outline"
                  onClick={() => setRejectPromptOpen(true)}
                  disabled={isApproving || isRejecting}
                >
                  <XCircle className="w-4 h-4 text-destructive" />
                  Reject Bill
                </Button>
              )}
              {onApprove && (
                <Button onClick={handleApprove} disabled={isApproving || isRejecting}>
                  {isApproving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  Approve &amp; Auto-Inward to Purchases
                </Button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
