import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  productsService,
  PRODUCT_ITEM_KIND_LABELS,
  resolveProductItemKind,
  type ProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { inwardRequestsService } from "@/services/inwardRequestsService";
import { CreateNewItemModal } from "@/components/items/CreateNewItemModal";
import type {
  InwardRequestDestination,
  InwardRequestRecord,
  InwardRequestSourceType,
} from "@/types/inwardRequests";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { PackageCheck, Plus, Search, Trash2, Warehouse } from "lucide-react";

interface DraftInwardLine {
  id: string;
  productId?: string;
  stockflowItemId?: string | null;
  productName: string;
  sku: string;
  hsn: string;
  unit: string;
  itemKind: ProductItemKind;
  requestedQty: number;
  unitPrice: number;
  gstRate: number;
  trackInStockflow: boolean;
}

interface CreateInwardRequestModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  userId?: string;
  isPrimarySeller?: boolean;
  defaultSourceType?: InwardRequestSourceType;
  onCreated?: (req: InwardRequestRecord) => void;
}

export function CreateInwardRequestModal({
  open,
  onOpenChange,
  orgId,
  userId,
  isPrimarySeller = false,
  defaultSourceType = "manual_inward",
  onCreated,
}: CreateInwardRequestModalProps) {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRecord[]>([]);
  const [sourceType, setSourceType] = useState<InwardRequestSourceType>(defaultSourceType);
  const [destination, setDestination] = useState<InwardRequestDestination>(
    isPrimarySeller ? "stockflow_warehouse" : "biller_local"
  );
  const [supplierId, setSupplierId] = useState<string>("none");
  const [referenceNo, setReferenceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [lines, setLines] = useState<DraftInwardLine[]>([]);
  const [createItemOpen, setCreateItemOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !orgId) return;
    setSourceType(defaultSourceType);
    setDestination(
      defaultSourceType === "non_ladder_inward"
        ? "biller_local"
        : isPrimarySeller
        ? "stockflow_warehouse"
        : "biller_local"
    );
    setSupplierId("none");
    setReferenceNo("");
    setNotes("");
    setSearch("");
    setKindFilter(defaultSourceType === "non_ladder_inward" ? "general" : "all");
    setLines([]);

    productsService.list(orgId).then(setProducts).catch(() => {});
    partiesService.listSuppliers(orgId).then(setSuppliers).catch(() => {});
  }, [open, orgId, defaultSourceType, isPrimarySeller]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => resolveProductItemKind(p) !== "service")
      .filter((p) => {
        const kind = resolveProductItemKind(p);
        if (kindFilter === "components") return kind === "component" || kind === "raw_material";
        if (kindFilter === "general") return kind === "general";
        if (kindFilter === "ladders") return kind === "finished" || kind === "assembly";
        return true;
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.sku || "").toLowerCase().includes(q) ||
          (p.hsn_code || "").toLowerCase().includes(q) ||
          (p.category || "").toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [products, search, kindFilter]);

  const addProductLine = (p: ProductRecord) => {
    const kind = resolveProductItemKind(p);
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === p.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === p.id ? { ...l, requestedQty: l.requestedQty + 1 } : l
        );
      }
      return [
        ...prev,
        {
          id: `draft-inw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: p.id,
          stockflowItemId: p.stockflow_item_id || null,
          productName: p.name,
          sku: p.sku || "",
          hsn: p.hsn_code || "",
          unit: p.unit || "PCS",
          itemKind: kind,
          requestedQty: 1,
          unitPrice: Number(p.purchase_price || p.selling_price || 0),
          gstRate: Number(p.gst_rate ?? 18),
          trackInStockflow: Boolean(p.track_in_stockflow || p.stockflow_item_id || destination === "stockflow_warehouse"),
        },
      ];
    });
  };

  const updateLine = (id: string, patch: Partial<DraftInwardLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const removeLine = (id: string) => {
    setLines((prev) => prev.filter((l) => l.id !== id));
  };

  const handleSubmit = async () => {
    if (!orgId) return;
    if (lines.length === 0) {
      toast.error("Please add at least one item to inward.");
      return;
    }
    const validLines = lines.filter((l) => Number(l.requestedQty) > 0);
    if (validLines.length === 0) {
      toast.error("Requested quantities must be greater than zero.");
      return;
    }

    const selectedSupplier = suppliers.find((s) => s.id === supplierId);
    setSaving(true);
    try {
      const created = await inwardRequestsService.createRequest(
        orgId,
        {
          sourceType,
          destination,
          documentNumber: referenceNo.trim(),
          supplierId: selectedSupplier?.id || null,
          supplierName: selectedSupplier?.name || "",
          notes: notes.trim(),
          items: validLines.map((l) => ({
            ...l,
            damagedQty: 0,
            trackInStockflow: destination === "stockflow_warehouse",
          })),
        },
        userId
      );
      toast.success(`Inward Request #${created.request_number} submitted for verification`);
      onCreated?.(created);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create inward request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[90dvh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border shrink-0">
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-primary" />
              New Inventory Inward Request
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
            {/* Top Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Request Type</Label>
                <Select
                  value={sourceType}
                  onValueChange={(v) => setSourceType(v as InwardRequestSourceType)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual_inward">Component / Warehouse Inward</SelectItem>
                    <SelectItem value="non_ladder_inward">Non-Ladder / General Item</SelectItem>
                    <SelectItem value="purchase_invoice">Against Purchase Bill</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Target Stock Destination</Label>
                <Select
                  value={destination}
                  onValueChange={(v) => setDestination(v as InwardRequestDestination)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {isPrimarySeller && (
                      <SelectItem value="stockflow_warehouse">
                        StockFlow Warehouse + Biller
                      </SelectItem>
                    )}
                    <SelectItem value="biller_local">Biller Local Stock Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Supplier (Optional)</Label>
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Select supplier" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Internal / No Supplier</SelectItem>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Challan / Bill Ref #</Label>
                <Input
                  className="h-9 text-xs"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g. PI-2026-014 / LR-991"
                />
              </div>
            </div>

            {destination === "stockflow_warehouse" && (
              <div className="p-2.5 rounded-xl bg-primary/5 border border-primary/20 flex items-center gap-2 text-[11px] text-foreground">
                <Warehouse className="w-4 h-4 text-primary shrink-0" />
                <span>
                  On approval, quantities post atomically via StockFlow&apos;s{" "}
                  <code className="font-mono font-semibold">post_stock_transaction</code> ledger
                  and sync back to Biller (new components/non-ladder items are auto-registered in
                  StockFlow).
                </span>
              </div>
            )}

            {/* Catalog Picker */}
            <div className="border border-border rounded-xl overflow-hidden">
              <div className="p-2.5 bg-muted/40 border-b border-border flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    className="h-8 pl-8 text-xs"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search components, raw materials, non-ladder items, or ladders..."
                  />
                </div>
                <Select value={kindFilter} onValueChange={setKindFilter}>
                  <SelectTrigger className="h-8 w-44 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Physical Items</SelectItem>
                    <SelectItem value="components">Components &amp; Raw Materials</SelectItem>
                    <SelectItem value="general">Non-Ladder / General</SelectItem>
                    <SelectItem value="ladders">Finished Ladders</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={() => setCreateItemOpen(true)}
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Item
                </Button>
              </div>

              <div className="max-h-44 overflow-y-auto divide-y divide-border">
                {filteredProducts.length === 0 ? (
                  <p className="p-4 text-center text-muted-foreground">
                    No matching items found. Click &quot;+ New Item&quot; to add a non-ladder item or
                    component.
                  </p>
                ) : (
                  filteredProducts.map((p) => {
                    const kind = resolveProductItemKind(p);
                    return (
                      <div
                        key={p.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-muted/20"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold truncate">{p.name}</span>
                            <Badge variant="outline" className="text-[10px]">
                              {PRODUCT_ITEM_KIND_LABELS[kind]}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            {p.sku || "No SKU"} • Stock: {p.stock_quantity} {p.unit} • Buy:{" "}
                            {formatINR(p.purchase_price)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs shrink-0"
                          onClick={() => addProductLine(p)}
                        >
                          <Plus className="w-3 h-3" />
                          Add
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Inward Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold">
                  Items in Request ({lines.length})
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  Total Requested Qty:{" "}
                  <strong>
                    {lines.reduce((s, l) => s + Number(l.requestedQty || 0), 0)}
                  </strong>
                </span>
              </div>

              {lines.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-border text-center text-muted-foreground">
                  Select items above or create a new item to request inward stock.
                </div>
              ) : (
                <div className="border border-border rounded-xl overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/40 border-b border-border text-[11px] text-muted-foreground uppercase">
                      <tr>
                        <th className="px-3 py-2 text-left">Item</th>
                        <th className="px-3 py-2 text-left">Type</th>
                        <th className="px-3 py-2 text-right w-28">Qty</th>
                        <th className="px-3 py-2 text-right w-28">Cost / Unit</th>
                        <th className="px-3 py-2 text-right w-14">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {lines.map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 font-medium">
                            <div>{l.productName}</div>
                            <div className="text-[10px] font-mono text-muted-foreground">
                              {l.sku || "No SKU"} • {l.unit}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant="outline" className="text-[10px]">
                              {PRODUCT_ITEM_KIND_LABELS[l.itemKind]}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Input
                              type="number"
                              min={1}
                              className="h-7 w-24 text-right font-mono ml-auto"
                              value={l.requestedQty}
                              onChange={(e) =>
                                updateLine(l.id, {
                                  requestedQty: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Input
                              type="number"
                              min={0}
                              className="h-7 w-24 text-right font-mono ml-auto"
                              value={l.unitPrice}
                              onChange={(e) =>
                                updateLine(l.id, {
                                  unitPrice: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive"
                              onClick={() => removeLine(l.id)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Remarks / QC Notes</Label>
              <Input
                className="h-9 text-xs"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Batch details, transporter name, or reason for inward..."
              />
            </div>
          </div>

          <DialogFooter className="px-5 py-3 border-t border-border shrink-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={saving || lines.length === 0} onClick={handleSubmit}>
              {saving ? "Submitting..." : "Submit Inward Request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CreateNewItemModal
        open={createItemOpen}
        onOpenChange={setCreateItemOpen}
        orgId={orgId}
        defaultItemKind={sourceType === "non_ladder_inward" ? "general" : "component"}
        onCreated={(created) => {
          setProducts((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          addProductLine(created);
        }}
      />
    </>
  );
}
