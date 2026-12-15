import { useEffect, useMemo, useState } from "react";
import { Building2, QrCode } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useBankAccounts, type BankAccountRecord } from "@/hooks/useStoreSettings";
import { buildUpiPaymentUri, generateUpiQrDataUrl } from "@/utils/upiQr";
import { cn, formatINR } from "@/lib/utils";

interface SelectPaymentQrModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  orgName?: string | null;
  invoiceNo?: string;
  totalAmount: number;
  selectedQrAccountId?: string | null;
  fallbackBankAccountId?: string | null;
  onSaveQrAccount: (account: BankAccountRecord) => void;
  onOpenAddBankAccount?: () => void;
}

export function SelectPaymentQrModal({
  open,
  onOpenChange,
  orgId,
  orgName,
  invoiceNo,
  totalAmount,
  selectedQrAccountId,
  fallbackBankAccountId,
  onSaveQrAccount,
  onOpenAddBankAccount,
}: SelectPaymentQrModalProps) {
  const { data: rawBankAccounts } = useBankAccounts(orgId);
  const bankAccounts = useMemo(
    () => (Array.isArray(rawBankAccounts) ? rawBankAccounts : []),
    [rawBankAccounts]
  );
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const preferred =
      bankAccounts.find((a) => a.id === selectedQrAccountId) ||
      bankAccounts.find((a) => a.id === fallbackBankAccountId) ||
      bankAccounts.find((a) => Boolean(a.upiId?.trim())) ||
      bankAccounts[0] ||
      null;
    setHighlightedId(preferred?.id || null);
  }, [open, bankAccounts, selectedQrAccountId, fallbackBankAccountId]);

  const activeAccount = useMemo(
    () => bankAccounts.find((a) => a.id === highlightedId) || null,
    [bankAccounts, highlightedId]
  );

  const upiPayload = useMemo(
    () =>
      buildUpiPaymentUri(activeAccount, totalAmount, {
        payeeName: orgName || undefined,
        invoiceNo,
      }),
    [activeAccount, totalAmount, orgName, invoiceNo]
  );

  useEffect(() => {
    let cancelled = false;
    if (!open || !upiPayload.uri) {
      setQrDataUrl(null);
      return;
    }

    generateUpiQrDataUrl(upiPayload.uri, 168)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [open, upiPayload.uri]);

  const canSave = Boolean(activeAccount && upiPayload.uri);

  const handleConfirm = () => {
    if (!activeAccount || !upiPayload.uri) return;
    onSaveQrAccount(activeAccount);
    onOpenChange(false);
  };

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" && bankAccounts.length > 0) {
        e.preventDefault();
        const idx = bankAccounts.findIndex((a) => a.id === highlightedId);
        const nextIdx = idx < 0 ? 0 : (idx + 1) % bankAccounts.length;
        setHighlightedId(bankAccounts[nextIdx].id);
      } else if (e.key === "ArrowUp" && bankAccounts.length > 0) {
        e.preventDefault();
        const idx = bankAccounts.findIndex((a) => a.id === highlightedId);
        const prevIdx = idx <= 0 ? bankAccounts.length - 1 : idx - 1;
        setHighlightedId(bankAccounts[prevIdx].id);
      } else if (e.key === "F7") {
        e.preventDefault();
        if (canSave) {
          handleConfirm();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, bankAccounts, highlightedId, canSave]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border/70 shrink-0">
          <DialogTitle className="text-lg font-semibold text-foreground">
            Select Payment QR Code
          </DialogTitle>
        </DialogHeader>

        <div className="px-6 py-5 min-h-[160px] flex-1 min-h-0 overflow-y-auto flex flex-col justify-center">
          {bankAccounts.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-muted-foreground">No bank accounts found</p>
              {onOpenAddBankAccount && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenAddBankAccount();
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  + Add Bank Account
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 items-start">
              <div className="sm:col-span-3 space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {bankAccounts.map((acc) => {
                  const isActive = acc.id === highlightedId;
                  const payload = buildUpiPaymentUri(acc, totalAmount, {
                    payeeName: orgName || undefined,
                    invoiceNo,
                  });
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setHighlightedId(acc.id)}
                      className={cn(
                        "w-full text-left rounded-md border px-3 py-2.5 transition-colors",
                        isActive
                          ? "border-primary bg-primary/5"
                          : "border-border hover:bg-muted/40"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-primary shrink-0" />
                        <span className="text-sm font-medium text-foreground truncate">
                          {acc.accountName}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 truncate">
                        {payload.vpa
                          ? `UPI: ${payload.vpa}`
                          : "Missing UPI ID or Bank A/c + IFSC"}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="sm:col-span-2 rounded-md border border-border bg-muted/20 p-3 flex flex-col items-center text-center">
                {qrDataUrl && upiPayload.vpa ? (
                  <>
                    <img
                      src={qrDataUrl}
                      alt="UPI Payment QR"
                      className="w-36 h-36 rounded bg-white p-1.5 border border-border/60"
                    />
                    <p className="text-xs font-semibold text-foreground mt-2">
                      {formatINR(totalAmount)}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate max-w-full">
                      {upiPayload.vpa}
                    </p>
                  </>
                ) : (
                  <div className="py-6 space-y-2">
                    <QrCode className="w-8 h-8 text-muted-foreground/60 mx-auto" />
                    <p className="text-[11px] text-muted-foreground">
                      Add a UPI ID or Account No. &amp; IFSC to auto-generate QR
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-border/70 flex flex-wrap items-center justify-between gap-3 bg-background shrink-0">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>Keyboard Shortcuts :</span>
            <span className="inline-flex items-center gap-1.5 text-foreground">
              Select Payment QR Code
              <kbd className="px-1.5 py-0.5 text-[11px] font-medium bg-muted border border-border rounded">
                F7
              </kbd>
            </span>
            <span className="inline-flex items-center gap-1.5 text-foreground">
              Move between accounts
              <kbd className="px-1.5 py-0.5 text-[11px] font-medium bg-muted border border-border rounded">
                ↑
              </kbd>
              <kbd className="px-1.5 py-0.5 text-[11px] font-medium bg-muted border border-border rounded">
                ↓
              </kbd>
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel [ESC]
            </Button>
            <Button type="button" size="sm" disabled={!canSave} onClick={handleConfirm}>
              Save [F7]
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
