import { useEffect, useState } from "react";
import { Building2, Calendar as CalendarIcon, Check } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useBankAccounts, useSaveBankAccounts, type BankAccountRecord } from "@/hooks/useStoreSettings";
import { toast } from "sonner";

interface AddBankAccountModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  selectedAccountId?: string | null;
  onSelectAccount: (account: BankAccountRecord) => void;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function AddBankAccountModal({
  open,
  onOpenChange,
  orgId,
  selectedAccountId,
  onSelectAccount,
}: AddBankAccountModalProps) {
  const { data: rawSavedAccounts } = useBankAccounts(orgId);
  const savedAccounts = Array.isArray(rawSavedAccounts) ? rawSavedAccounts : [];
  const saveAccounts = useSaveBankAccounts(orgId);

  const [accountName, setAccountName] = useState("");
  const [accountNameTouched, setAccountNameTouched] = useState(false);
  const [openingBalance, setOpeningBalance] = useState("");
  const [asOfDate, setAsOfDate] = useState(getTodayIso);
  const [addBankDetails, setAddBankDetails] = useState(false);

  const [accountNumber, setAccountNumber] = useState("");
  const [reAccountNumber, setReAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [bankName, setBankName] = useState("");
  const [branchName, setBranchName] = useState("");
  const [upiId, setUpiId] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (open) {
      setAccountName("");
      setAccountNameTouched(false);
      setOpeningBalance("");
      setAsOfDate(getTodayIso());
      setAddBankDetails(false);
      setAccountNumber("");
      setReAccountNumber("");
      setAccountHolderName("");
      setIfscCode("");
      setBankName("");
      setBranchName("");
      setUpiId("");
      setSubmitted(false);
    }
  }, [open]);

  const trimmedName = accountName.trim();
  const showNameError = (accountNameTouched || submitted) && !trimmedName;
  const accountMismatch =
    addBankDetails &&
    accountNumber.trim().length > 0 &&
    reAccountNumber.trim().length > 0 &&
    accountNumber.trim() !== reAccountNumber.trim();

  const missingAcNumber = submitted && addBankDetails && !accountNumber.trim();
  const missingReAcNumber = submitted && addBankDetails && !reAccountNumber.trim();
  const missingHolder = submitted && addBankDetails && !accountHolderName.trim();
  const missingIfsc = submitted && addBankDetails && !ifscCode.trim();
  const missingBankName = submitted && addBankDetails && !bankName.trim();
  const missingBranchName = submitted && addBankDetails && !branchName.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setAccountNameTouched(true);

    if (!trimmedName) {
      return;
    }

    if (addBankDetails) {
      if (
        !accountNumber.trim() ||
        !reAccountNumber.trim() ||
        !accountHolderName.trim() ||
        !ifscCode.trim() ||
        !bankName.trim() ||
        !branchName.trim()
      ) {
        toast.error("Please fill all required bank details");
        return;
      }
      if (accountNumber.trim() !== reAccountNumber.trim()) {
        toast.error("Bank Account Numbers do not match");
        return;
      }
    }

    const newRecord: BankAccountRecord = {
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `bank-${Date.now()}`,
      accountName: trimmedName,
      openingBalance: openingBalance.trim(),
      asOfDate,
      hasBankDetails: addBankDetails,
      ...(addBankDetails
        ? {
            accountNumber: accountNumber.trim(),
            accountHolderName: accountHolderName.trim(),
            ifscCode: ifscCode.trim().toUpperCase(),
            bankName: bankName.trim(),
            branchName: branchName.trim(),
            upiId: upiId.trim(),
          }
        : {}),
    };

    try {
      const updated = [newRecord, ...savedAccounts];
      await saveAccounts.mutateAsync(updated);
      onSelectAccount(newRecord);
      toast.success("Bank account added");
      onOpenChange(false);
    } catch (err) {
      console.error(err);
      toast.error("Failed to save bank account");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border/70 shrink-0">
          <DialogTitle className="text-lg font-semibold text-foreground">
            Add Bank Account
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="px-6 py-5 space-y-5 flex-1 min-h-0 overflow-y-auto">
            {savedAccounts.length > 0 && (
              <div className="space-y-2 pb-3 border-b border-border/60">
                <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Saved Bank Accounts
                </Label>
                <div className="grid grid-cols-1 gap-2 max-h-32 overflow-y-auto">
                  {savedAccounts.map((acc) => {
                    const isSelected = acc.id === selectedAccountId;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          onSelectAccount(acc);
                          onOpenChange(false);
                        }}
                        className={`flex items-center justify-between px-3 py-2 rounded-md border text-left text-sm transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/5 text-primary"
                            : "border-border hover:bg-muted/40"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Building2 className="w-4 h-4 shrink-0 text-primary" />
                          <div className="truncate">
                            <span className="font-medium text-foreground">{acc.accountName}</span>
                            {acc.accountNumber && (
                              <span className="text-xs text-muted-foreground ml-2">
                                A/c •••• {acc.accountNumber.slice(-4)}
                              </span>
                            )}
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-primary shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="bank-account-name" className="text-sm font-medium text-muted-foreground">
                Account Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="bank-account-name"
                value={accountName}
                onChange={(e) => {
                  setAccountName(e.target.value);
                  if (!accountNameTouched) setAccountNameTouched(true);
                }}
                onBlur={() => setAccountNameTouched(true)}
                placeholder="ex: Personal Account"
                className={
                  showNameError
                    ? "border-destructive focus-visible:ring-destructive"
                    : ""
                }
                autoFocus
              />
              {showNameError && (
                <p className="text-xs font-medium text-destructive">Account Name is required</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="bank-opening-balance" className="text-sm font-medium text-muted-foreground">
                  Opening Balance
                </Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">
                    ₹
                  </span>
                  <Input
                    id="bank-opening-balance"
                    type="number"
                    min="0"
                    step="0.01"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    placeholder="ex: ₹10,000"
                    className="pl-7"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bank-as-of-date" className="text-sm font-medium text-muted-foreground">
                  As of Date
                </Label>
                <div className="relative">
                  <CalendarIcon className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    id="bank-as-of-date"
                    type="date"
                    value={asOfDate}
                    onChange={(e) => setAsOfDate(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-border/70 space-y-4">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="add-bank-details-switch"
                  className="text-sm font-semibold text-foreground cursor-pointer"
                >
                  Add Bank Details
                </Label>
                <Switch
                  id="add-bank-details-switch"
                  checked={addBankDetails}
                  onCheckedChange={setAddBankDetails}
                />
              </div>

              {addBankDetails && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1.5">
                    <Label htmlFor="bank-ac-number" className="text-xs font-medium text-muted-foreground">
                      Bank Account Number <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="bank-ac-number"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="ex: 123456789157950"
                      className={missingAcNumber ? "border-destructive focus-visible:ring-destructive" : ""}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bank-re-ac-number" className="text-xs font-medium text-muted-foreground">
                      Re-Enter Bank Account Number <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="bank-re-ac-number"
                      value={reAccountNumber}
                      onChange={(e) => setReAccountNumber(e.target.value)}
                      placeholder="ex: 123456789157950"
                      className={
                        missingReAcNumber || accountMismatch
                          ? "border-destructive focus-visible:ring-destructive"
                          : ""
                      }
                    />
                    {accountMismatch && (
                      <p className="text-xs text-destructive">Account numbers do not match</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bank-holder-name" className="text-xs font-medium text-muted-foreground">
                      Account Holders Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="bank-holder-name"
                      value={accountHolderName}
                      onChange={(e) => setAccountHolderName(e.target.value)}
                      placeholder="ex: Elisa wolf"
                      className={missingHolder ? "border-destructive focus-visible:ring-destructive" : ""}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bank-ifsc" className="text-xs font-medium text-muted-foreground">
                      IFSC Code <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="bank-ifsc"
                      value={ifscCode}
                      onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                      placeholder="ex: HDFC000075"
                      className={missingIfsc ? "border-destructive focus-visible:ring-destructive" : ""}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bank-name" className="text-xs font-medium text-muted-foreground">
                      Bank Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="bank-name"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="ex: HDFC"
                      className={missingBankName ? "border-destructive focus-visible:ring-destructive" : ""}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bank-branch-name" className="text-xs font-medium text-muted-foreground">
                      Branch Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="bank-branch-name"
                      value={branchName}
                      onChange={(e) => setBranchName(e.target.value)}
                      placeholder="ex: Old Madras"
                      className={missingBranchName ? "border-destructive focus-visible:ring-destructive" : ""}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bank-upi-id" className="text-xs font-medium text-muted-foreground">
                      UPI ID
                    </Label>
                    <Input
                      id="bank-upi-id"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="ex: elisa@okhdfc"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="px-6 py-4 border-t border-border/70 flex flex-row justify-end gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveAccounts.isPending}>
              {saveAccounts.isPending ? "Saving..." : "Submit"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
