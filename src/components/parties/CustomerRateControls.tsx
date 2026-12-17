import { useEffect, useState } from "react";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { productsService, type ProductRecord } from "@/services/productsService";
import { partyPricesService } from "@/services/partyPricesService";
import { PartyProductPricesEditor } from "@/components/parties/PartyProductPricesEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatINR } from "@/lib/utils";
import { Droplets, Layers, Package, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";

/**
 * Toggles custom_inventory_enabled for a customer and returns the updated record.
 */
export async function toggleCustomerCustomInventory(
  orgId: string | null | undefined,
  party: PartyRecord
): Promise<PartyRecord | null> {
  if (!orgId || party.party_type !== "customer") return null;
  const nextVal = !Boolean(party.custom_inventory_enabled);
  const updated = await partiesService.updateCustomer(orgId, party.id, {
    custom_inventory_enabled: nextVal,
  });
  toast.success(
    nextVal
      ? `Custom Inventory enabled for ${party.name}`
      : `Custom Inventory disabled for ${party.name}`
  );
  return updated;
}

/**
 * Renders customer pricing badges (ladder step rate, Himgiri tank litre rate, custom inventory).
 */
export function CustomerRateBadges({
  party,
  isPrimarySeller = false,
  isStepRateEnabled = true,
  isLitreRateEnabled,
}: {
  party: PartyRecord;
  isPrimarySeller?: boolean;
  isStepRateEnabled?: boolean;
  isLitreRateEnabled?: boolean;
}) {
  if (party.party_type !== "customer") return null;
  const allowStepRate = isStepRateEnabled !== false;
  const allowLitreRate = Boolean(isLitreRateEnabled ?? isPrimarySeller);
  const hasStepRate = allowStepRate && Number(party.step_rate || 0) > 0;
  const hasLitreRate = allowLitreRate && Number(party.litre_rate || 0) > 0;
  const hasCustomInventory = Boolean(party.custom_inventory_enabled);
  if (!hasStepRate && !hasLitreRate && !hasCustomInventory) return null;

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
      {hasCustomInventory && (
        <Badge variant="secondary" className="font-mono text-[10px] gap-1">
          <Package className="w-3 h-3 text-primary" />
          Custom Inventory
        </Badge>
      )}
    </>
  );
}

/**
 * Renders side-by-side Set/Edit Step Rate, (Himgiri-only) Set/Edit Litre Rate, and Custom Inventory controls for a customer.
 */
export function CustomerRateActionButtons({
  party,
  isPrimarySeller = false,
  isStepRateEnabled = true,
  isLitreRateEnabled,
  togglingCustomInventory = false,
  onEditStepRate,
  onEditLitreRate,
  onToggleCustomInventory,
  onManageCustomInventory,
}: {
  party: PartyRecord;
  isPrimarySeller?: boolean;
  isStepRateEnabled?: boolean;
  isLitreRateEnabled?: boolean;
  togglingCustomInventory?: boolean;
  onEditStepRate: (party: PartyRecord) => void;
  onEditLitreRate: (party: PartyRecord) => void;
  onToggleCustomInventory?: (party: PartyRecord) => void;
  onManageCustomInventory?: (party: PartyRecord) => void;
}) {
  if (party.party_type !== "customer") return null;
  const allowStepRate = isStepRateEnabled !== false;
  const allowLitreRate = Boolean(isLitreRateEnabled ?? isPrimarySeller);
  const customEnabled = Boolean(party.custom_inventory_enabled);

  return (
    <>
      {allowStepRate && (
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs gap-1.5"
          onClick={() => onEditStepRate(party)}
        >
          <Layers className="w-3.5 h-3.5 text-primary" />
          {Number(party.step_rate || 0) > 0 ? "Edit Step Rate" : "Set Step Rate"}
        </Button>
      )}
      {allowLitreRate && (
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
      {onToggleCustomInventory && (
        <Button
          size="sm"
          variant={customEnabled ? "secondary" : "outline"}
          aria-pressed={customEnabled}
          disabled={togglingCustomInventory}
          className="h-8 text-xs gap-1.5"
          onClick={() => onToggleCustomInventory(party)}
        >
          <Package className="w-3.5 h-3.5 text-primary" />
          <span>Custom Inventory</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
              customEnabled
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {customEnabled ? "ON" : "OFF"}
          </span>
        </Button>
      )}
      {customEnabled && onManageCustomInventory && (
        <Button
          size="sm"
          variant="outline"
          className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
          onClick={() => onManageCustomInventory(party)}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Product Prices
        </Button>
      )}
    </>
  );
}

/**
 * Shared dialogs for updating a customer's per-step rate, tank per-litre rate, and per-product custom inventory prices.
 */
export function CustomerRateDialogs({
  orgId,
  isPrimarySeller = false,
  isStepRateEnabled = true,
  isLitreRateEnabled,
  stepParty,
  litreParty,
  customInventoryParty = null,
  onCloseStep,
  onCloseLitre,
  onCloseCustomInventory,
  onSaved,
}: {
  orgId: string | null;
  isPrimarySeller?: boolean;
  isStepRateEnabled?: boolean;
  isLitreRateEnabled?: boolean;
  stepParty: PartyRecord | null;
  litreParty: PartyRecord | null;
  customInventoryParty?: PartyRecord | null;
  onCloseStep: () => void;
  onCloseLitre: () => void;
  onCloseCustomInventory?: () => void;
  onSaved: () => void;
}) {
  const allowStepRate = isStepRateEnabled !== false;
  const allowLitreRate = Boolean(isLitreRateEnabled ?? isPrimarySeller);
  const [editStepRate, setEditStepRate] = useState("");
  const [savingStepRate, setSavingStepRate] = useState(false);
  const [editLitreRate, setEditLitreRate] = useState("");
  const [savingLitreRate, setSavingLitreRate] = useState(false);

  const [ciEnabled, setCiEnabled] = useState(false);
  const [ciProducts, setCiProducts] = useState<ProductRecord[]>([]);
  const [ciLoading, setCiLoading] = useState(false);
  const [ciDrafts, setCiDrafts] = useState<Record<string, string>>({});
  const [ciInitialDrafts, setCiInitialDrafts] = useState<Record<string, string>>({});
  const [savingCustomInv, setSavingCustomInv] = useState(false);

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

  useEffect(() => {
    if (!customInventoryParty || !orgId) return;
    let cancelled = false;
    setCiEnabled(Boolean(customInventoryParty.custom_inventory_enabled));
    setCiLoading(true);
    Promise.all([
      productsService.list(orgId),
      partyPricesService.listForParty(orgId, customInventoryParty.id),
    ])
      .then(([prods, prices]) => {
        if (cancelled) return;
        setCiProducts(prods);
        const map: Record<string, string> = {};
        for (const p of prices) {
          map[p.product_id] = String(p.custom_price);
        }
        setCiDrafts(map);
        setCiInitialDrafts(map);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : "Failed to load inventory prices");
        }
      })
      .finally(() => {
        if (!cancelled) setCiLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [customInventoryParty, orgId]);

  const handleSaveStepRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !stepParty || !allowStepRate) return;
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
    if (!orgId || !litreParty || !allowLitreRate) return;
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

  const handleSaveCustomInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !customInventoryParty) return;
    setSavingCustomInv(true);
    try {
      await partiesService.updateCustomer(orgId, customInventoryParty.id, {
        custom_inventory_enabled: ciEnabled,
      });

      const allIds = new Set([...Object.keys(ciInitialDrafts), ...Object.keys(ciDrafts)]);
      const changed: Array<{ product_id: string; custom_price: number | null }> = [];
      for (const productId of allIds) {
        const prevRaw = (ciInitialDrafts[productId] || "").trim();
        const nextRaw = (ciDrafts[productId] || "").trim();
        if (prevRaw === nextRaw) continue;
        if (nextRaw === "") {
          changed.push({ product_id: productId, custom_price: null });
        } else {
          const parsed = Number(nextRaw);
          if (Number.isFinite(parsed) && parsed >= 0) {
            changed.push({ product_id: productId, custom_price: parsed });
          }
        }
      }
      if (changed.length > 0) {
        await partyPricesService.savePricesForParty(orgId, customInventoryParty.id, changed);
      }

      toast.success(`Saved custom inventory pricing for ${customInventoryParty.name}`);
      onCloseCustomInventory?.();
      onSaved();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save custom inventory prices"
      );
    } finally {
      setSavingCustomInv(false);
    }
  };

  return (
    <>
      {allowStepRate && (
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
      )}

      {allowLitreRate && (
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
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-muted-foreground">Quick ₹/L:</span>
                  {[3.5, 4, 4.5, 5, 5.5, 6].map((presetRate) => (
                    <button
                      key={presetRate}
                      type="button"
                      onClick={() => setEditLitreRate(String(presetRate))}
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono transition-colors ${
                        Number(editLitreRate) === presetRate
                          ? "border-primary bg-primary/10 text-primary font-bold"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      ₹{presetRate}
                    </button>
                  ))}
                  {Number(editLitreRate || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditLitreRate("")}
                      className="px-2 py-0.5 rounded border border-border text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>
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

      {onCloseCustomInventory && (
        <Dialog
          open={Boolean(customInventoryParty)}
          onOpenChange={(v) => !v && onCloseCustomInventory()}
        >
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>
                Custom Inventory Prices — {customInventoryParty?.name}
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveCustomInventory} className="space-y-4 text-xs">
              <PartyProductPricesEditor
                partyName={customInventoryParty?.name}
                customInventoryEnabled={ciEnabled}
                onToggleCustomInventory={setCiEnabled}
                products={ciProducts}
                loadingProducts={ciLoading}
                priceDrafts={ciDrafts}
                onChangePriceDraft={(productId, val) =>
                  setCiDrafts((prev) => ({ ...prev, [productId]: val }))
                }
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onCloseCustomInventory}>
                  Cancel
                </Button>
                <Button type="submit" disabled={savingCustomInv}>
                  {savingCustomInv ? "Saving..." : "Save Custom Prices"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
