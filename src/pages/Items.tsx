import { useEffect, useMemo, useState } from "react";
import { useOrganization } from "@/hooks/useOrganization";
import { useStockflowInventorySync } from "@/hooks/useStockflowInventorySync";
import { productsService, type ProductRecord } from "@/services/productsService";
import {
  DEFAULT_INVOICE_QUICK_SETTINGS,
  useInvoiceQuickSettings,
  useUpdateInvoiceQuickSettings,
  type InvoiceQuickSettingsValue,
} from "@/hooks/useStoreSettings";
import { CreateNewItemModal } from "@/components/items/CreateNewItemModal";
import { ItemSettingsModal } from "@/components/items/ItemSettingsModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { PackagePlus, Pencil, Radio, RefreshCw, Sparkles, Trash2 } from "lucide-react";

export default function Items() {
  const { orgId } = useOrganization();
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
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [itemSettingsOpen, setItemSettingsOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<ProductRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState(false);

  const load = () => {
    if (!orgId) return;
    productsService.list(orgId).then(setProducts).catch(() => {});
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_stock_updated", load);
    return () => window.removeEventListener("himgiri_stock_updated", load);
  }, [orgId]);

  const existingCategories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );

  const openCreateModal = () => {
    setEditingProduct(null);
    setItemModalOpen(true);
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
            <h1 className="text-xl font-black">Himgiri Ladder Catalog &amp; Stock</h1>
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
            Manage Iron &amp; Aluminium step ladder SKUs, HSN codes, GST rates &amp; live Stockflow factory stock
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
          {products.length === 0 && (
            <Button variant="outline" size="sm" onClick={handleSeed}>
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              Load Himgiri Starters
            </Button>
          )}
          <Button size="sm" onClick={openCreateModal}>
            <PackagePlus className="w-3.5 h-3.5" />
            Add Item
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Catalog ({products.length} Items)</CardTitle>
        </CardHeader>
        <CardContent>
          {/* Mobile Card List */}
          <div className="space-y-2.5 sm:hidden">
            {products.map((p) => (
              <div
                key={p.id}
                className="p-3 rounded-xl border border-border bg-muted/20 text-xs space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="font-bold text-sm truncate">{p.name}</p>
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
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2.5 font-bold">
                      <div className="flex items-center gap-2">
                        <span>{p.name}</span>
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
    </div>
  );
}
