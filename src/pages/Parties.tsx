import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { resolveStorePricingFeatures } from "@/config/brand";
import { useOrganization } from "@/hooks/useOrganization";
import { partiesService, type PartyRecord, type PartyType } from "@/services/partiesService";
import {
  DEFAULT_INVOICE_QUICK_SETTINGS,
  useInvoiceQuickSettings,
  useUpdateInvoiceQuickSettings,
  type InvoiceQuickSettingsValue,
} from "@/hooks/useStoreSettings";
import { CreateNewPartyModal } from "@/components/parties/CreateNewPartyModal";
import {
  CustomerRateActionButtons,
  CustomerRateBadges,
  CustomerRateDialogs,
  toggleCustomerCustomInventory,
} from "@/components/parties/CustomerRateControls";
import { PartySettingsModal } from "@/components/parties/PartySettingsModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { ArrowUpDown, BookOpen, Pencil, RefreshCw, Trash2, UserPlus } from "lucide-react";

export default function Parties() {
  const { org, orgId, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isStepRateEnabled: stepRateEnabled, isLitreRateEnabled: litreRateEnabled } =
    resolveStorePricingFeatures({
      org,
      isPrimarySeller,
      isStepRateEnabled,
      isLitreRateEnabled,
    });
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
  const [litreRateEditParty, setLitreRateEditParty] = useState<PartyRecord | null>(null);
  const [customInvParty, setCustomInvParty] = useState<PartyRecord | null>(null);
  const [togglingPartyId, setTogglingPartyId] = useState<string | null>(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const handleToggleCustomInventory = async (party: PartyRecord) => {
    setTogglingPartyId(party.id);
    try {
      const updated = await toggleCustomerCustomInventory(orgId, party);
      if (updated) {
        setCustomers((prev) => prev.map((c) => (c.id === party.id ? updated : c)));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update custom inventory toggle");
    } finally {
      setTogglingPartyId(null);
    }
  };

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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">
            {stepRateEnabled && litreRateEnabled
              ? "Parties, Partner Step & Litre Rates & Udhar Khata"
              : stepRateEnabled
              ? "Parties, Partner Step Rates & Udhar Khata"
              : litreRateEnabled
              ? "Parties, Partner Litre Rates & Udhar Khata"
              : "Parties & Udhar Khata"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {stepRateEnabled && litreRateEnabled
              ? "Manage B2B buyers, per-user ₹/step & tank ₹/litre pricing, suppliers, GSTINs, and Khata statements."
              : stepRateEnabled
              ? "Manage B2B buyers, per-user ₹/step pricing, suppliers, GSTINs, and Khata statements."
              : litreRateEnabled
              ? "Manage B2B buyers, tank ₹/litre pricing, suppliers, GSTINs, and Khata statements."
              : "Manage B2B buyers, party-wise custom inventory pricing, suppliers, GSTINs, and Khata statements."}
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
                    <CustomerRateBadges
                      party={p}
                      isPrimarySeller={isPrimarySeller}
                      isStepRateEnabled={stepRateEnabled}
                      isLitreRateEnabled={litreRateEnabled}
                    />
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
                  <CustomerRateActionButtons
                    party={p}
                    isPrimarySeller={isPrimarySeller}
                    isStepRateEnabled={stepRateEnabled}
                    isLitreRateEnabled={litreRateEnabled}
                    togglingCustomInventory={togglingPartyId === p.id}
                    onEditStepRate={setRateEditParty}
                    onEditLitreRate={setLitreRateEditParty}
                    onToggleCustomInventory={handleToggleCustomInventory}
                    onManageCustomInventory={setCustomInvParty}
                  />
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
        onSaved={() => load()}
      />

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
