import { useEffect, useState } from "react";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatINR } from "@/lib/utils";
import { Droplets, Layers } from "lucide-react";
import { toast } from "sonner";

/**
 * Renders customer pricing badges (ladder step rate for all stores, tank litre rate strictly for Himgiri).
 */
export function CustomerRateBadges({
  party,
  isPrimarySeller,
}: {
  party: PartyRecord;
  isPrimarySeller: boolean;
}) {
  if (party.party_type !== "customer") return null;
  const hasStepRate = Number(party.step_rate || 0) > 0;
  const hasLitreRate = isPrimarySeller && Number(party.litre_rate || 0) > 0;
  if (!hasStepRate && !hasLitreRate) return null;

  return (
    <>
      {hasStepRate && (
        <Badge variant="secondary" className="font-mono text-[10px] gap-1">
          <Layers className="w-3 h-3 text-primary" />
          {formatINR(Number(party.step_rate))}/step
          {party.step_rate_source === "mart_sync" ? " • Mart" : " • Custom"}
        </Badge>
      )}
      {hasLitreRate && (
        <Badge variant="secondary" className="font-mono text-[10px] gap-1">
          <Droplets className="w-3 h-3 text-primary" />
          {formatINR(Number(party.litre_rate))}/L
          {party.litre_rate_source === "mart_sync" ? " • Mart" : " • Custom"}
        </Badge>
      )}
    </>
  );
}

/**
 * Renders side-by-side Set/Edit Step Rate and (Himgiri-only) Set/Edit Litre Rate buttons for a customer.
 */
export function CustomerRateActionButtons({
  party,
  isPrimarySeller,
  onEditStepRate,
  onEditLitreRate,
}: {
  party: PartyRecord;
  isPrimarySeller: boolean;
  onEditStepRate: (party: PartyRecord) => void;
  onEditLitreRate: (party: PartyRecord) => void;
}) {
  if (party.party_type !== "customer") return null;

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="h-8 text-xs gap-1.5"
        onClick={() => onEditStepRate(party)}
      >
        <Layers className="w-3.5 h-3.5 text-primary" />
        {Number(party.step_rate || 0) > 0 ? "Edit Step Rate" : "Set Step Rate"}
      </Button>
      {isPrimarySeller && (
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs gap-1.5 border-sky-500/40 hover:bg-sky-500/10"
          onClick={() => onEditLitreRate(party)}
        >
          <Droplets className="w-3.5 h-3.5 text-primary" />
          {Number(party.litre_rate || 0) > 0 ? "Edit Litre Rate" : "Set Litre Rate"}
        </Button>
      )}
    </>
  );
}

/**
 * Shared dialogs for updating a customer's per-step ladder rate and (Himgiri-only) per-litre tank rate.
 */
export function CustomerRateDialogs({
  orgId,
  isPrimarySeller,
  stepParty,
  litreParty,
  onCloseStep,
  onCloseLitre,
  onSaved,
}: {
  orgId: string | null;
  isPrimarySeller: boolean;
  stepParty: PartyRecord | null;
  litreParty: PartyRecord | null;
  onCloseStep: () => void;
  onCloseLitre: () => void;
  onSaved: () => void;
}) {
  const [editStepRate, setEditStepRate] = useState("");
  const [savingStepRate, setSavingStepRate] = useState(false);
  const [editLitreRate, setEditLitreRate] = useState("");
  const [savingLitreRate, setSavingLitreRate] = useState(false);

  useEffect(() => {
    if (stepParty) {
      setEditStepRate(
        stepParty.step_rate && stepParty.step_rate > 0 ? String(stepParty.step_rate) : ""
      );
    }
  }, [stepParty]);

  useEffect(() => {
    if (litreParty) {
      setEditLitreRate(
        litreParty.litre_rate && litreParty.litre_rate > 0 ? String(litreParty.litre_rate) : ""
      );
    }
  }, [litreParty]);

  const handleSaveStepRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !stepParty) return;
    setSavingStepRate(true);
    try {
      await partiesService.updateCustomer(orgId, stepParty.id, {
        step_rate: Number(editStepRate || 0),
        step_rate_source: "manual",
      });
      toast.success(`Updated step rate for ${stepParty.name}`);
      onCloseStep();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update step rate");
    } finally {
      setSavingStepRate(false);
    }
  };

  const handleSaveLitreRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !litreParty || !isPrimarySeller) return;
    setSavingLitreRate(true);
    try {
      await partiesService.updateCustomer(orgId, litreParty.id, {
        litre_rate: Number(editLitreRate || 0),
        litre_rate_source: "manual",
      });
      toast.success(`Updated tank per-litre rate for ${litreParty.name}`);
      onCloseLitre();
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update tank per-litre rate");
    } finally {
      setSavingLitreRate(false);
    }
  };

  return (
    <>
      <Dialog open={Boolean(stepParty)} onOpenChange={(v) => !v && onCloseStep()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Per-Step Rate — {stepParty?.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveStepRate} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label>Negotiated Price Per Step (₹)</Label>
              <Input
                type="number"
                min="0"
                step="1"
                value={editStepRate}
                onChange={(e) => setEditStepRate(e.target.value)}
                placeholder="e.g. 500"
              />
              <p className="text-[11px] text-muted-foreground">
                Used automatically on Sales Invoices &amp; Quotations (Ladder Steps × ₹/Step).
              </p>
            </div>
            {Number(editStepRate || 0) > 0 && (
              <div className="p-3 rounded-xl bg-muted/40 border border-border grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div>4-Step: {formatINR(4 * Number(editStepRate))}</div>
                <div>5-Step: {formatINR(5 * Number(editStepRate))}</div>
                <div>6-Step: {formatINR(6 * Number(editStepRate))}</div>
                <div>7-Step: {formatINR(7 * Number(editStepRate))}</div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCloseStep}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingStepRate}>
                {savingStepRate ? "Saving..." : "Save Step Rate"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {isPrimarySeller && (
        <Dialog open={Boolean(litreParty)} onOpenChange={(v) => !v && onCloseLitre()}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Per-Litre Rate (Tanks) — {litreParty?.name}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveLitreRate} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <Label>Negotiated Price Per Litre (₹)</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editLitreRate}
                  onChange={(e) => setEditLitreRate(e.target.value)}
                  placeholder="e.g. 4.50"
                />
                <p className="text-[11px] text-muted-foreground">
                  Used automatically on Himgiri Sales Invoices &amp; Quotations (Tank Litres × ₹/Litre).
                </p>
              </div>
              {Number(editLitreRate || 0) > 0 && (
                <div className="p-3 rounded-xl bg-muted/40 border border-border grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div>500L Tank: {formatINR(500 * Number(editLitreRate))}</div>
                  <div>750L Tank: {formatINR(750 * Number(editLitreRate))}</div>
                  <div>1000L Tank: {formatINR(1000 * Number(editLitreRate))}</div>
                  <div>2000L Tank: {formatINR(2000 * Number(editLitreRate))}</div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onCloseLitre}>
                  Cancel
                </Button>
                <Button type="submit" disabled={savingLitreRate}>
                  {savingLitreRate ? "Saving..." : "Save Litre Rate"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
