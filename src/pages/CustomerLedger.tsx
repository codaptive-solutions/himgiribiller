import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { resolveStorePricingFeatures } from "@/config/brand";
import { useOrganization } from "@/hooks/useOrganization";
import { useAuth } from "@/contexts/AuthContext";
import {
  partiesService,
  type CreditTransactionRecord,
  type PartyRecord,
  type PartyType,
} from "@/services/partiesService";
import { reconcilePartyLedger } from "@/utils/ledgerReconciliation";
import { downloadBulkExport } from "@/utils/bulkImportExport";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import {
  CustomerRateActionButtons,
  CustomerRateBadges,
  CustomerRateDialogs,
  toggleCustomerCustomInventory,
} from "@/components/parties/CustomerRateControls";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowLeft, ArrowUpDown, Download, FileText, PlusCircle } from "lucide-react";

export default function CustomerLedger() {
  const { partyType = "customer", partyId = "" } = useParams<{
    partyType: PartyType;
    partyId: string;
  }>();
  const { org, orgId, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isStepRateEnabled: stepRateEnabled, isLitreRateEnabled: litreRateEnabled } =
    resolveStorePricingFeatures({
      org,
      isPrimarySeller,
      isStepRateEnabled,
      isLitreRateEnabled,
    });
  const { user } = useAuth();
  const [party, setParty] = useState<PartyRecord | null>(null);
  const [txns, setTxns] = useState<CreditTransactionRecord[]>([]);
  const [amount, setAmount] = useState(0);
  const [mode, setMode] = useState("");
  const [note, setNote] = useState("");
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [rateEditParty, setRateEditParty] = useState<PartyRecord | null>(null);
  const [litreRateEditParty, setLitreRateEditParty] = useState<PartyRecord | null>(null);
  const [customInvParty, setCustomInvParty] = useState<PartyRecord | null>(null);
  const [togglingCustomInv, setTogglingCustomInv] = useState(false);

  const handleToggleCustomInventory = async (target: PartyRecord) => {
    setTogglingCustomInv(true);
    try {
      const updated = await toggleCustomerCustomInventory(orgId, target);
      if (updated) setParty(updated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update custom inventory toggle");
    } finally {
      setTogglingCustomInv(false);
    }
  };

  const load = async () => {
    if (!orgId || !partyId) return;
    const list =
      partyType === "supplier"
        ? await partiesService.listSuppliers(orgId)
        : await partiesService.listCustomers(orgId);
    setParty(list.find((p) => p.id === partyId) || null);
    const rows = await partiesService.listTransactions(orgId, partyType as PartyType, partyId);
    setTxns(rows);
  };

  useEffect(() => {
    load();
  }, [orgId, partyId, partyType]);

  const reconciled = useMemo(() => {
    if (!party) return { rows: [], closingBalance: 0 };
    return reconcilePartyLedger(
      party.opening_balance,
      party.balance_type,
      txns.map((t) => ({
        id: t.id,
        date: t.created_at.split("T")[0],
        kind: t.type === "payment" ? "payment" : "invoice",
        reference: t.reference_type || t.type,
        description: t.description || t.payment_mode,
        debit: t.type === "debit" ? Number(t.amount) : 0,
        credit: t.type === "credit" || t.type === "payment" ? Number(t.amount) : 0,
      }))
    );
  }, [party, txns]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !partyId || amount <= 0) return;
    await partiesService.recordTransaction(
      orgId,
      {
        party_type: partyType as PartyType,
        party_id: partyId,
        type: "payment",
        amount,
        payment_mode: mode || "Cash",
        description: note || `Payment received (${mode || "Cash"})`,
        reference_id: "",
        reference_type: "khata_payment",
      },
      user?.id
    );
    toast.success("Khata payment recorded");
    setAmount(0);
    setNote("");
    load();
  };

  const handleExportPartyStatement = (format: "xlsx" | "pdf" = "xlsx") => {
    if (!party) return;
    const safeName = party.name.replace(/[^A-Za-z0-9_-]+/g, "_");
    const res = downloadBulkExport(
      "khata_transactions",
      format,
      {
        customers: party.party_type === "customer" ? [party] : [],
        suppliers: party.party_type === "supplier" ? [party] : [],
        transactions: txns,
      },
      {
        filename: `Khata_${safeName}_${new Date().toISOString().slice(0, 10)}.${format}`,
      }
    );
    toast.success(`Exported ${res.filename}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="icon">
            <Link to="/parties">
              <ArrowLeft className="w-4 h-4" />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black">{party?.name || "Khata Statement"}</h1>
              {party && (
                <CustomerRateBadges
                  party={party}
                  isPrimarySeller={isPrimarySeller}
                  isStepRateEnabled={stepRateEnabled}
                  isLitreRateEnabled={litreRateEnabled}
                />
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {party?.gstin ? `GSTIN: ${party.gstin} • ` : ""}
              Closing Balance:{" "}
              <strong className="font-mono text-primary">
                {formatINR(reconciled.closingBalance)}
              </strong>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {party && (
            <CustomerRateActionButtons
              party={party}
              isPrimarySeller={isPrimarySeller}
              isStepRateEnabled={stepRateEnabled}
              isLitreRateEnabled={litreRateEnabled}
              togglingCustomInventory={togglingCustomInv}
              onEditStepRate={setRateEditParty}
              onEditLitreRate={setLitreRateEditParty}
              onToggleCustomInventory={handleToggleCustomInventory}
              onManageCustomInventory={setCustomInvParty}
            />
          )}
          <Button variant="outline" size="sm" onClick={() => handleExportPartyStatement("xlsx")} disabled={!party}>
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExportPartyStatement("pdf")} disabled={!party}>
            <FileText className="w-3.5 h-3.5 text-primary" />
            Export PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => setBulkModalOpen(true)}>
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Bulk Import / Export
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Record Udhar Khata Payment</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs">
            <div className="space-y-1">
              <Label>Amount (₹)</Label>
              <Input type="number" min={1} required value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} />
            </div>
            <div className="space-y-1">
              <Label>Mode</Label>
              <Input value={mode} onChange={(e) => setMode(e.target.value)} placeholder="Cash / UPI / Bank" />
            </div>
            <div className="space-y-1">
              <Label>Note / UTR</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Payment reference or note" />
            </div>
            <Button type="submit">
              <PlusCircle className="w-4 h-4" />
              Record Entry
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Ledger Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2 sm:hidden">
            {reconciled.rows.map((r) => (
              <div key={r.id} className="p-3 rounded-xl border border-border bg-muted/20 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">{r.date}</span>
                  <span className="font-mono font-bold">Bal: {formatINR(r.runningBalance)}</span>
                </div>
                <p className="font-medium">{r.description}</p>
                <div className="flex items-center justify-between text-[11px] font-mono pt-1 border-t border-border/60">
                  <span>Dr: {r.debit ? formatINR(r.debit) : "—"}</span>
                  <span className="text-emerald-600">Cr: {r.credit ? formatINR(r.credit) : "—"}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2 text-right">Debit</th>
                  <th className="px-3 py-2 text-right">Credit / Paid</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {reconciled.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono">{r.date}</td>
                    <td className="px-3 py-2">{r.description}</td>
                    <td className="px-3 py-2 text-right font-mono">{r.debit ? formatINR(r.debit) : "—"}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-600">{r.credit ? formatINR(r.credit) : "—"}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold">{formatINR(r.runningBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <CustomerRateDialogs
        orgId={orgId}
        isPrimarySeller={isPrimarySeller}
        isStepRateEnabled={stepRateEnabled}
        isLitreRateEnabled={litreRateEnabled}
        stepParty={rateEditParty}
        litreParty={litreRateEditParty}
        customInventoryParty={customInvParty}
        onCloseStep={() => setRateEditParty(null)}
        onCloseLitre={() => setLitreRateEditParty(null)}
        onCloseCustomInventory={() => setCustomInvParty(null)}
        onSaved={() => {
          load();
        }}
      />

      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType="khata_transactions"
        allowedEntities={["khata_transactions", "party_balances"]}
        defaultPartyType={partyType as PartyType}
        onImportComplete={() => load()}
      />
    </div>
  );
}
