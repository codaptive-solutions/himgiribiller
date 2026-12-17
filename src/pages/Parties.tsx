import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { partiesService, type PartyRecord, type PartyType } from "@/services/partiesService";
import {
  DEFAULT_INVOICE_QUICK_SETTINGS,
  useInvoiceQuickSettings,
  useUpdateInvoiceQuickSettings,
  type InvoiceQuickSettingsValue,
} from "@/hooks/useStoreSettings";
import { CreateNewPartyModal } from "@/components/parties/CreateNewPartyModal";
import { PartySettingsModal } from "@/components/parties/PartySettingsModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowUpDown, BookOpen, Droplets, Layers, Pencil, RefreshCw, Trash2, UserPlus } from "lucide-react";

export default function Parties() {
  const { org, orgId, isPrimarySeller } = useOrganization();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: quickSettingsData } = useInvoiceQuickSettings(orgId);
  const updateQuickSettings = useUpdateInvoiceQuickSettings(orgId);
  const quickSettings = quickSettingsData || DEFAULT_INVOICE_QUICK_SETTINGS;

  const [tab, setTab] = useState<PartyType>("customer");
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRecord[]>([]);
  const [createPartyOpen, setCreatePartyOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<PartyRecord | null>(null);
  const [partySettingsOpen, setPartySettingsOpen] = useState(false);
  const [partyToDelete, setPartyToDelete] = useState<PartyRecord | null>(null);
  const [deletingParty, setDeletingParty] = useState(false);
  const [syncingRates, setSyncingRates] = useState(false);

  const [rateEditParty, setRateEditParty] = useState<PartyRecord | null>(null);
  const [editStepRate, setEditStepRate] = useState("");
  const [savingRate, setSavingRate] = useState(false);
  const [litreRateEditParty, setLitreRateEditParty] = useState<PartyRecord | null>(null);
  const [editLitreRate, setEditLitreRate] = useState("");
  const [savingLitreRate, setSavingLitreRate] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const load = () => {
    if (!orgId) return;
    partiesService.listCustomers(orgId).then(setCustomers).catch(() => {});
    partiesService.listSuppliers(orgId).then(setSuppliers).catch(() => {});
  };

  useEffect(() => {
    load();
  }, [orgId]);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setEditingParty(null);
      setCreatePartyOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const list = tab === "customer" ? customers : suppliers;

  const handleSaveQuickSettings = async (next: InvoiceQuickSettingsValue) => {
    try {
      await updateQuickSettings.mutateAsync(next);
      toast.success("Party settings saved");
      setPartySettingsOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    }
  };

  const handleConfirmDeleteParty = async () => {
    if (!orgId || !partyToDelete) return;
    setDeletingParty(true);
    try {
      await partiesService.deleteParty(orgId, partyToDelete.party_type, partyToDelete.id);
      toast.success(`Deleted ${partyToDelete.party_type} "${partyToDelete.name}"`);
      setPartyToDelete(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete party");
    } finally {
      setDeletingParty(false);
    }
  };

  const handleSyncMartRates = async () => {
    setSyncingRates(true);
    try {
      const res = await partiesService.syncPartnerRatesFromMart(false);
      toast.success(
        `Synced ${res.syncedCount} Mart partner rates (${res.createdCount} new, ${res.updatedCount} updated)`
      );
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sync Mart partner rates");
    } finally {
      setSyncingRates(false);
    }
  };

  const openEditRateModal = (party: PartyRecord) => {
    setRateEditParty(party);
    setEditStepRate(party.step_rate && party.step_rate > 0 ? String(party.step_rate) : "");
  };

  const handleSaveEditedRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !rateEditParty) return;
    setSavingRate(true);
    try {
      await partiesService.updateCustomer(orgId, rateEditParty.id, {
        step_rate: Number(editStepRate || 0),
        step_rate_source: "manual",
      });
      toast.success(`Updated step rate for ${rateEditParty.name}`);
      setRateEditParty(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update step rate");
    } finally {
      setSavingRate(false);
    }
  };

  const openEditLitreRateModal = (party: PartyRecord) => {
    setLitreRateEditParty(party);
    setEditLitreRate(party.litre_rate && party.litre_rate > 0 ? String(party.litre_rate) : "");
  };

  const handleSaveEditedLitreRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !litreRateEditParty || !isPrimarySeller) return;
    setSavingLitreRate(true);
    try {
      await partiesService.updateCustomer(orgId, litreRateEditParty.id, {
        litre_rate: Number(editLitreRate || 0),
        litre_rate_source: "manual",
      });
      toast.success(`Updated tank per-litre rate for ${litreRateEditParty.name}`);
      setLitreRateEditParty(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update tank per-litre rate");
    } finally {
      setSavingLitreRate(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">Parties, Partner Step Rates &amp; Udhar Khata</h1>
          <p className="text-xs text-muted-foreground">
            Manage B2B buyers, per-user ₹/step pricing, suppliers, GSTINs, and Khata statements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isPrimarySeller && tab === "customer" && (
            <Button
              size="sm"
              variant="outline"
              disabled={syncingRates}
              onClick={handleSyncMartRates}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingRates ? "animate-spin" : ""}`} />
              {syncingRates ? "Syncing Rates..." : "Sync Mart Partner Rates"}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setBulkModalOpen(true)}
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Bulk Import / Export
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingParty(null);
              setCreatePartyOpen(true);
            }}
          >
            <UserPlus className="w-3.5 h-3.5" />
            Create New Party
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as PartyType)}>
        <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex h-auto p-1">
          <TabsTrigger value="customer">Customers ({customers.length})</TabsTrigger>
          <TabsTrigger value="supplier">Suppliers ({suppliers.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm capitalize">{tab} Directory</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {list.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">No parties added yet.</p>
          ) : (
            list.map((p) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-sm truncate">{p.name}</p>
                    {p.party_type === "customer" && Number(p.step_rate || 0) > 0 && (
                      <Badge variant="secondary" className="font-mono text-[10px] gap-1">
                        <Layers className="w-3 h-3 text-primary" />
                        {formatINR(Number(p.step_rate))}/step
                        {p.step_rate_source === "mart_sync" ? " • Mart" : " • Custom"}
                      </Badge>
                    )}
                    {isPrimarySeller && p.party_type === "customer" && Number(p.litre_rate || 0) > 0 && (
                      <Badge variant="secondary" className="font-mono text-[10px] gap-1">
                        <Droplets className="w-3 h-3 text-primary" />
                        {formatINR(Number(p.litre_rate))}/L
                        {p.litre_rate_source === "mart_sync" ? " • Mart" : " • Custom"}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground truncate">
                    {p.phone || "No phone"} • GSTIN: {p.gstin || "Unregistered"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs"
                    onClick={() => {
                      setEditingParty(p);
                      setCreatePartyOpen(true);
                    }}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </Button>
                  {p.party_type === "customer" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs"
                      onClick={() => openEditRateModal(p)}
                    >
                      <Pencil className="w-3.5 h-3.5 text-primary" />
                      {Number(p.step_rate || 0) > 0 ? "Edit Step Rate" : "Set Step Rate"}
                    </Button>
                  )}
                  {isPrimarySeller && p.party_type === "customer" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs"
                      onClick={() => openEditLitreRateModal(p)}
                    >
                      <Droplets className="w-3.5 h-3.5 text-primary" />
                      {Number(p.litre_rate || 0) > 0 ? "Edit Litre Rate" : "Set Litre Rate"}
                    </Button>
                  )}
                  <Button asChild size="sm" variant="outline" className="w-full sm:w-auto shrink-0">
                    <Link to={`/parties/${p.party_type}/${p.id}`}>
                      <BookOpen className="w-3.5 h-3.5 text-primary" />
                      Khata Ledger
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                    aria-label={`Delete ${p.name}`}
                    onClick={() => setPartyToDelete(p)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <CreateNewPartyModal
        open={createPartyOpen}
        onOpenChange={(next) => {
          setCreatePartyOpen(next);
          if (!next) setEditingParty(null);
        }}
        orgId={orgId}
        defaultPartyType={tab}
        partyToEdit={editingParty}
        customFieldDefs={quickSettings.partyDetails.customFields}
        onOpenPartySettings={() => setPartySettingsOpen(true)}
        onCreated={() => {
          load();
        }}
      />

      <PartySettingsModal
        open={partySettingsOpen}
        onOpenChange={setPartySettingsOpen}
        initialTab="custom_fields"
        businessName={org?.name || "Himgiri Biller"}
        settings={quickSettings}
        onSave={handleSaveQuickSettings}
        saving={updateQuickSettings.isPending}
      />

      <DeleteConfirmDialog
        open={Boolean(partyToDelete)}
        onOpenChange={(v) => !v && setPartyToDelete(null)}
        title={`Delete ${partyToDelete?.party_type === "supplier" ? "Supplier" : "Customer"}?`}
        description={`Are you sure you want to delete "${partyToDelete?.name || ""}"? Existing invoices will retain their snapshot, and this action cannot be undone.`}
        deleting={deletingParty}
        onConfirm={handleConfirmDeleteParty}
      />

      <Dialog open={Boolean(rateEditParty)} onOpenChange={(v) => !v && setRateEditParty(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Per-Step Rate — {rateEditParty?.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEditedRate} className="space-y-4 text-xs">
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
              <Button type="button" variant="outline" onClick={() => setRateEditParty(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingRate}>
                {savingRate ? "Saving..." : "Save Step Rate"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {isPrimarySeller && (
        <Dialog open={Boolean(litreRateEditParty)} onOpenChange={(v) => !v && setLitreRateEditParty(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Per-Litre Rate (Tanks) — {litreRateEditParty?.name}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveEditedLitreRate} className="space-y-4 text-xs">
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
                <Button type="button" variant="outline" onClick={() => setLitreRateEditParty(null)}>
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

      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType="parties"
        allowedEntities={["parties", "party_balances", "khata_transactions"]}
        defaultPartyType={tab}
        onImportComplete={() => load()}
      />
    </div>
  );
}
