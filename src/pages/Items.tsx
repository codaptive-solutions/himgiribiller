import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { resolveStorePricingFeatures } from "@/config/brand";
import { useOrganization } from "@/hooks/useOrganization";
import { useAuth } from "@/contexts/AuthContext";
import { useStockflowInventorySync } from "@/hooks/useStockflowInventorySync";
import {
  productsService,
  PRODUCT_ITEM_KIND_LABELS,
  resolveProductItemKind,
  isLadderItemKind,
  isTankItemKind,
  isComponentOrRawKind,
  type ProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import { isTankProductOrLine, resolveTankLitres } from "@/utils/stepPricing";
import {
  DEFAULT_INVOICE_QUICK_SETTINGS,
  useInvoiceQuickSettings,
  useUpdateInvoiceQuickSettings,
  type InvoiceQuickSettingsValue,
} from "@/hooks/useStoreSettings";
import { CreateNewItemModal } from "@/components/items/CreateNewItemModal";
import { ItemSettingsModal } from "@/components/items/ItemSettingsModal";
import { CreateInwardRequestModal } from "@/components/inward/CreateInwardRequestModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowUpDown, ClipboardPlus, Droplets, PackagePlus, Pencil, Radio, RefreshCw, Sparkles, Trash2 } from "lucide-react";

export default function Items() {
  const { org, orgId, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isLitreRateEnabled: litreRateEnabled } = resolveStorePricingFeatures({
    org,
    isPrimarySeller,
    isStepRateEnabled,
    isLitreRateEnabled,
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    syncing: syncingStockflow,
    lastSyncedAt,
    isRealtimeConnected,
    canSyncStockflow,
    syncNow,
  } = useStockflowInventorySync({ enableAutoPoll: false });
  const { data: quickSettingsData } = useInvoiceQuickSettings(orgId);
  const updateQuickSettings = useUpdateInvoiceQuickSettings(orgId);
  const quickSettings = quickSettingsData || DEFAULT_INVOICE_QUICK_SETTINGS;

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [kindTab, setKindTab] = useState<"all" | "ladders" | "tanks" | "components" | "general" | "services">("all");
  const [inwardModalOpen, setInwardModalOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [createItemKind, setCreateItemKind] = useState<ProductItemKind>("general");
  const [seedingTanks, setSeedingTanks] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [itemSettingsOpen, setItemSettingsOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<ProductRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const load = () => {
    if (!orgId) return;
    productsService.list(orgId).then(setProducts).catch(() => {});
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_stock_updated", load);
    return () => window.removeEventListener("himgiri_stock_updated", load);
  }, [orgId]);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setEditingProduct(null);
      setItemModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const existingCategories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );

  const visibleProducts = useMemo(() => {
    return products.filter((p) => {
      const k = resolveProductItemKind(p);
      if (kindTab === "ladders") return isLadderItemKind(k);
      if (kindTab === "tanks") {
        return (
          isTankItemKind(k) ||
          isTankProductOrLine({
            productName: p.name,
            category: p.category,
            itemKind: k,
            litres: p.litres,
          })
        );
      }
      if (kindTab === "components") return isComponentOrRawKind(k);
      if (kindTab === "general") return k === "general";
      if (kindTab === "services") return k === "service";
      return true;
    });
  }, [products, kindTab]);

  const openCreateModal = (explicitKind?: ProductItemKind) => {
    const inferredKind: ProductItemKind =
      explicitKind ||
      (kindTab === "tanks" && litreRateEnabled
        ? "tank"
        : kindTab === "ladders"
        ? "finished"
        : kindTab === "components"
        ? "component"
        : kindTab === "services"
        ? "service"
        : "general");
    setCreateItemKind(inferredKind);
    setEditingProduct(null);
    setItemModalOpen(true);
  };

  const handleSeedStarterTanks = async () => {
    if (!orgId || !litreRateEnabled) return;
    setSeedingTanks(true);
    try {
      const existingLitres = new Set(
        products
          .filter((p) =>
            isTankProductOrLine({
              productName: p.name,
              category: p.category,
              itemKind: resolveProductItemKind(p),
              litres: p.litres,
            })
          )
          .map((p) =>
            resolveTankLitres(p.name, p.litres, undefined, p.category, resolveProductItemKind(p))
          )
          .filter((v): v is number => Boolean(v && v > 0))
      );
      const standardSizes = [500, 750, 1000, 1500, 2000];
      let createdCount = 0;
      for (const litres of standardSizes) {
        if (existingLitres.has(litres)) continue;
        await productsService.create(orgId, {
          name: `Himgiri ${litres}L Water Tank`,
          sku: `HT-${litres}L`,
          hsn_code: "39251000",
          category: "Water Tanks",
          item_kind: "tank",
          track_in_stockflow: false,
          litres,
          unit: "PCS",
          selling_price: 0,
          gst_rate: 18,
          stock_quantity: 0,
        });
        createdCount += 1;
      }
      if (createdCount === 0) {
        toast.info("All standard tank sizes (500L–2000L) are already in your catalog.");
      } else {
        toast.success(`Added ${createdCount} standard Water Tank SKU${createdCount === 1 ? "" : "s"}`);
        setKindTab("tanks");
        load();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add standard tanks");
    } finally {
      setSeedingTanks(false);
    }
  };

  const openEditModal = (product: ProductRecord) => {
    setEditingProduct(product);
    setItemModalOpen(true);
  };

  const handleSaveQuickSettings = async (next: InvoiceQuickSettingsValue) => {
    try {
      await updateQuickSettings.mutateAsync(next);
      toast.success("Item settings saved");
      setItemSettingsOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!orgId || !itemToDelete) return;
    setDeletingItem(true);
    try {
      await productsService.delete(orgId, itemToDelete.id);
      toast.success(`Deleted "${itemToDelete.name}"`);
      setItemToDelete(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete item");
    } finally {
      setDeletingItem(false);
    }
  };

  const handleSeed = async () => {
    if (!orgId) return;
    const count = await productsService.seedHimgiriCatalog(orgId);
    toast.success(`Seeded ${count} Himgiri Ladder SKUs`);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-black">Catalog &amp; Inventory Stock</h1>
            {canSyncStockflow && (
              <Badge
                variant={isRealtimeConnected ? "default" : "outline"}
                className="text-[10px] gap-1 font-semibold"
              >
                <Radio className={`w-3 h-3 ${isRealtimeConnected ? "animate-pulse" : ""}`} />
                {isRealtimeConnected ? "Stockflow Live Sync" : "Stockflow Auto-Sync"}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Manage Ladders, Components &amp; Raw Materials, Non-Ladder General Items, and Services
            {lastSyncedAt
              ? ` • Synced ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
              : "."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canSyncStockflow && (
            <Button
              variant="outline"
              size="sm"
              disabled={syncingStockflow}
              onClick={() => syncNow(false)}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingStockflow ? "animate-spin" : ""}`} />
              {syncingStockflow ? "Syncing..." : "Sync Stockflow"}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setBulkModalOpen(true)}>
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Bulk Import / Export
          </Button>
          <Button variant="outline" size="sm" onClick={() => setInwardModalOpen(true)}>
            <ClipboardPlus className="w-3.5 h-3.5 text-primary" />
            Inward Request
          </Button>
          {products.length === 0 && (
            <Button variant="outline" size="sm" onClick={handleSeed}>
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              Load Himgiri Starters
            </Button>
          )}
          {litreRateEnabled && (
            <Button
              variant="outline"
              size="sm"
              className="border-sky-500/40 hover:bg-sky-500/10"
              onClick={() => openCreateModal("tank")}
            >
              <Droplets className="w-3.5 h-3.5 text-primary" />
              Add Water Tank
            </Button>
          )}
          <Button size="sm" onClick={() => openCreateModal()}>
            <PackagePlus className="w-3.5 h-3.5" />
            Add Item
          </Button>
        </div>
      </div>

      <Tabs value={kindTab} onValueChange={(v) => setKindTab(v as typeof kindTab)}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="all">All ({products.length})</TabsTrigger>
          <TabsTrigger value="ladders">
            Ladders ({products.filter((p) => isLadderItemKind(resolveProductItemKind(p))).length})
          </TabsTrigger>
          {litreRateEnabled && (
            <TabsTrigger value="tanks">
              Tanks (
              {
                products.filter((p) =>
                  isTankProductOrLine({
                    productName: p.name,
                    category: p.category,
                    itemKind: resolveProductItemKind(p),
                    litres: p.litres,
                  })
                ).length
              }
              )
            </TabsTrigger>
          )}
          <TabsTrigger value="components">
            Components &amp; Raw ({products.filter((p) => isComponentOrRawKind(resolveProductItemKind(p))).length})
          </TabsTrigger>
          <TabsTrigger value="general">
            Non-Ladder ({products.filter((p) => resolveProductItemKind(p) === "general").length})
          </TabsTrigger>
          <TabsTrigger value="services">
            Services ({products.filter((p) => resolveProductItemKind(p) === "service").length})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Catalog ({visibleProducts.length} Items)</CardTitle>
        </CardHeader>
        <CardContent>
          {litreRateEnabled && kindTab === "tanks" && visibleProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-sky-500/40 bg-sky-500/5 p-6 text-center space-y-3 my-2">
              <div className="w-10 h-10 mx-auto rounded-xl bg-background border border-border flex items-center justify-center text-primary">
                <Droplets className="w-5 h-5" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <p className="text-sm font-bold text-foreground">No Water Tanks Added Yet</p>
                <p className="text-xs text-muted-foreground">
                  Add standard tank capacities (500L, 750L, 1000L, 1500L, 2000L) in one click or create a custom tank size.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  size="sm"
                  disabled={seedingTanks}
                  onClick={handleSeedStarterTanks}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {seedingTanks ? "Adding Tanks..." : "Load Standard Tank Sizes"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openCreateModal("tank")}
                >
                  <Droplets className="w-3.5 h-3.5 text-primary" />
                  Add Water Tank
                </Button>
              </div>
            </div>
          ) : null}

          {/* Mobile Card List */}
          <div className="space-y-2.5 sm:hidden">
            {visibleProducts.map((p) => (
              <div
                key={p.id}
                className="p-3 rounded-xl border border-border bg-muted/20 text-xs space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <p className="font-bold text-sm truncate">{p.name}</p>
                      <Badge variant="secondary" className="text-[9px] shrink-0">
                        {PRODUCT_ITEM_KIND_LABELS[resolveProductItemKind(p)]}
                      </Badge>
                      {litreRateEnabled &&
                        (() => {
                          const tankL = isTankProductOrLine({
                            productName: p.name,
                            category: p.category,
                            itemKind: resolveProductItemKind(p),
                            litres: p.litres,
                          })
                            ? resolveTankLitres(p.name, p.litres, undefined, p.category, resolveProductItemKind(p))
                            : null;
                          return tankL ? (
                            <Badge variant="outline" className="text-[9px] font-mono shrink-0">
                              {tankL} L
                            </Badge>
                          ) : null;
                        })()}
                      {p.stockflow_item_id && (
                        <Badge variant="outline" className="text-[9px] shrink-0">
                          Stockflow
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground truncate">
                      {p.sku ? `${p.sku} • ` : ""}HSN {p.hsn_code} • {p.gst_rate}% GST
                      {Number(p.stockflow_reserved_stock || 0) > 0
                        ? ` • Reserved ${p.stockflow_reserved_stock}`
                        : ""}
                    </p>
                  </div>
                  <span className="font-mono font-black text-primary shrink-0">
                    {p.stock_quantity} {p.unit}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-border/60 font-mono text-[11px]">
                  <span className="text-muted-foreground">Buy: {formatINR(p.purchase_price)}</span>
                  <div className="flex items-center gap-2">
                    {p.selling_price > 0 ? (
                      <span className="font-bold">Sell: {formatINR(p.selling_price)}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="text-primary font-semibold underline underline-offset-2"
                      >
                        Set Price
                      </button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label={`Edit ${p.name}`}
                      onClick={() => openEditModal(p)}
                    >
                      <Pencil className="w-3 h-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-destructive hover:text-destructive hover:bg-destructive/10"
                      aria-label={`Delete ${p.name}`}
                      onClick={() => setItemToDelete(p)}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">HSN</th>
                  <th className="px-3 py-2.5 text-right">Purchase</th>
                  <th className="px-3 py-2.5 text-right">Selling</th>
                  <th className="px-3 py-2.5 text-right">GST %</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleProducts.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2.5 font-bold">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{p.name}</span>
                        <Badge variant="secondary" className="text-[10px] font-medium">
                          {PRODUCT_ITEM_KIND_LABELS[resolveProductItemKind(p)]}
                        </Badge>
                        {litreRateEnabled &&
                          (() => {
                            const tankL = isTankProductOrLine({
                              productName: p.name,
                              category: p.category,
                              itemKind: resolveProductItemKind(p),
                              litres: p.litres,
                            })
                              ? resolveTankLitres(p.name, p.litres, undefined, p.category, resolveProductItemKind(p))
                              : null;
                            return tankL ? (
                              <Badge variant="outline" className="text-[10px] font-mono font-medium">
                                {tankL} L
                              </Badge>
                            ) : null;
                          })()}
                        {p.stockflow_item_id && (
                          <Badge variant="outline" className="text-[10px] font-medium">
                            Stockflow
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-muted-foreground">{p.sku}</td>
                    <td className="px-3 py-2.5 font-mono">{p.hsn_code}</td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {p.purchase_price > 0 ? (
                        formatINR(p.purchase_price)
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="text-muted-foreground hover:text-primary underline-offset-2 hover:underline"
                        >
                          {formatINR(0)}
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {p.selling_price > 0 ? (
                        formatINR(p.selling_price)
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          className="text-primary font-semibold hover:underline underline-offset-2"
                        >
                          Set Price
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{p.gst_rate}%</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      <div>{p.stock_quantity} {p.unit}</div>
                      {Number(p.stockflow_reserved_stock || 0) > 0 && (
                        <div className="text-[10px] font-normal text-muted-foreground">
                          Reserved: {p.stockflow_reserved_stock}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => openEditModal(p)}
                        >
                          <Pencil className="w-3 h-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                          aria-label={`Delete ${p.name}`}
                          onClick={() => setItemToDelete(p)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <CreateNewItemModal
        open={itemModalOpen}
        onOpenChange={(next) => {
          setItemModalOpen(next);
          if (!next) setEditingProduct(null);
        }}
        orgId={orgId}
        itemToEdit={editingProduct}
        defaultItemKind={createItemKind}
        existingCategories={existingCategories}
        customFieldDefs={quickSettings.itemTableDetails.itemCustomFields || []}
        onOpenItemSettings={() => setItemSettingsOpen(true)}
        onCreated={() => {
          load();
        }}
      />

      <ItemSettingsModal
        open={itemSettingsOpen}
        onOpenChange={setItemSettingsOpen}
        initialTab="custom_field"
        settings={quickSettings}
        onSave={handleSaveQuickSettings}
        saving={updateQuickSettings.isPending}
      />

      <DeleteConfirmDialog
        open={Boolean(itemToDelete)}
        onOpenChange={(v) => !v && setItemToDelete(null)}
        title="Delete Item?"
        description={`Are you sure you want to delete "${itemToDelete?.name || ""}" from the catalog? Existing invoices will retain their snapshot, and this action cannot be undone.`}
        deleting={deletingItem}
        onConfirm={handleConfirmDeleteItem}
      />

      <CreateInwardRequestModal
        open={inwardModalOpen}
        onOpenChange={setInwardModalOpen}
        orgId={orgId}
        userId={user?.id}
        isPrimarySeller={isPrimarySeller}
        defaultSourceType={kindTab === "general" ? "non_ladder_inward" : "manual_inward"}
        onCreated={() => load()}
      />

      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType="products"
        allowedEntities={["products", "inward_requests"]}
        onImportComplete={() => load()}
      />
    </div>
  );
}
