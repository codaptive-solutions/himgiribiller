import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  PRODUCT_ITEM_KIND_LABELS,
  isComponentOrRawKind,
  isLadderItemKind,
  isTankItemKind,
  resolveProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import { CreateNewItemModal } from "@/components/items/CreateNewItemModal";
import type { PartyCustomFieldDef } from "@/hooks/useStoreSettings";
import {
  isTankProductOrLine,
  resolveProductUnitPrice,
  resolveStepsCount,
  resolveTankLitres,
} from "@/utils/stepPricing";
import { cn, formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Minus, Plus, ScanBarcode, Search } from "lucide-react";

export interface SelectedBillItem {
  product: ProductRecord;
  quantity: number;
  unitPrice: number;
  steps?: number | null;
  litres?: number | null;
  pricingMode?: "manual" | "step_rate" | "litre_rate" | "party_price";
}

interface AddItemsToBillModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialMode?: "browse" | "scan";
  priceMode?: "sales" | "purchase" | "quotation" | "delivery_challan" | "proforma_invoice";
  orgId?: string | null;
  products: ProductRecord[];
  onProductCreated?: (product: ProductRecord) => void;
  showPurchasePrice?: boolean;
  restrictOutOfStock?: boolean;
  customerStepRate?: number;
  customerLitreRate?: number;
  isHimgiriStore?: boolean;
  isStepRateEnabled?: boolean;
  isLitreRateEnabled?: boolean;
  usePartyCustomInventory?: boolean;
  partyProductPrices?: Record<string, number>;
  itemCustomFields?: PartyCustomFieldDef[];
  onOpenItemSettings?: () => void;
  onAddToBill: (items: SelectedBillItem[]) => void;
}

type ItemKindFilter =
  | "recommended"
  | "components"
  | "general"
  | "ladders"
  | "tanks"
  | "services"
  | "all";

export function AddItemsToBillModal({
  open,
  onOpenChange,
  initialMode = "browse",
  priceMode = "sales",
  orgId,
  products,
  onProductCreated,
  showPurchasePrice = true,
  restrictOutOfStock = false,
  customerStepRate = 0,
  customerLitreRate = 0,
  isHimgiriStore = false,
  isStepRateEnabled = true,
  isLitreRateEnabled,
  usePartyCustomInventory = false,
  partyProductPrices = {},
  itemCustomFields = [],
  onOpenItemSettings,
  onAddToBill,
}: AddItemsToBillModalProps) {
  const allowStepRate = isStepRateEnabled !== false;
  const allowLitreRate = Boolean(isLitreRateEnabled ?? isHimgiriStore);
  const [search, setSearch] = useState("");
  const [scanMode, setScanMode] = useState(initialMode === "scan");
  const [kindFilter, setKindFilter] = useState<ItemKindFilter>("recommended");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [createItemOpen, setCreateItemOpen] = useState(false);

  useEffect(() => {
    if (open) {
      setSearch("");
      setScanMode(initialMode === "scan");
      setKindFilter("recommended");
      setCategoryFilter("all");
      setShowSelectedOnly(false);
      setQuantities({});
      setHighlightedIdx(0);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [open, initialMode]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category?.trim()) set.add(p.category.trim());
    });
    return Array.from(set).sort();
  }, [products]);

  const getEffectiveUnitPrice = (p: ProductRecord) => {
    const itemKind = resolveProductItemKind(p);
    if (priceMode === "purchase") {
      return {
        rate: Number(p.purchase_price || p.selling_price || 0),
        pricingMode: "manual" as const,
      };
    }
    const resolved = resolveProductUnitPrice({
      productId: p.id,
      productName: p.name,
      category: p.category,
      itemKind,
      steps: p.steps,
      litres: p.litres,
      fallbackRate: p.selling_price,
      customerStepRate: allowStepRate && isLadderItemKind(itemKind) ? customerStepRate : 0,
      customerLitreRate: allowLitreRate ? customerLitreRate : 0,
      isHimgiriStore: allowLitreRate,
      isStepRateEnabled: allowStepRate,
      isLitreRateEnabled: allowLitreRate,
      isPurchase: false,
      usePartyCustomPrices: usePartyCustomInventory,
      partyProductPrices,
    });
    return {
      rate: resolved.rate,
      pricingMode: resolved.pricingMode,
    };
  };

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (scanMode && !q && !showSelectedOnly) {
      return products.filter((p) => (quantities[p.id] || 0) > 0);
    }
    return products.filter((p) => {
      if (showSelectedOnly && (quantities[p.id] || 0) <= 0) return false;

      const kind = resolveProductItemKind(p);
      if (kindFilter === "recommended") {
        if (priceMode === "purchase") {
          // Purchase bills default to Components, Raw Materials & Non-Ladder General items
          if (isLadderItemKind(kind) || isTankItemKind(kind) || kind === "service") return false;
        } else {
          // Sales / Quotation / Challan / Proforma default to Finished Ladders, Tanks, General items & Services
          if (isComponentOrRawKind(kind)) return false;
        }
      } else if (kindFilter === "components") {
        if (!isComponentOrRawKind(kind)) return false;
      } else if (kindFilter === "general") {
        if (kind !== "general") return false;
      } else if (kindFilter === "ladders") {
        if (!isLadderItemKind(kind)) return false;
      } else if (kindFilter === "tanks") {
        if (
          !isTankItemKind(kind) &&
          !isTankProductOrLine({
            productName: p.name,
            category: p.category,
            itemKind: kind,
            litres: p.litres,
          })
        ) {
          return false;
        }
      } else if (kindFilter === "services") {
        if (kind !== "service") return false;
      }

      if (categoryFilter !== "all" && (p.category || "") !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.barcode || "").toLowerCase().includes(q) ||
        (p.hsn_code || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
  }, [products, search, scanMode, kindFilter, priceMode, categoryFilter, showSelectedOnly, quantities]);

  useEffect(() => {
    if (highlightedIdx >= visibleProducts.length) {
      setHighlightedIdx(Math.max(0, visibleProducts.length - 1));
    }
  }, [visibleProducts.length, highlightedIdx]);

  const setItemQty = (product: ProductRecord, nextQty: number) => {
    const safeQty = Math.max(0, Math.floor(nextQty) || 0);
    if (restrictOutOfStock && safeQty > Number(product.stock_quantity || 0)) {
      toast.error(
        `Insufficient stock for ${product.name} (Available: ${product.stock_quantity || 0})`
      );
      return;
    }
    setQuantities((prev) => {
      const copy = { ...prev };
      if (safeQty <= 0) delete copy[product.id];
      else copy[product.id] = safeQty;
      return copy;
    });
  };

  const selectedEntries = useMemo(() => {
    return products
      .filter((p) => (quantities[p.id] || 0) > 0)
      .map((p) => {
        const qty = quantities[p.id] || 0;
        const resolved = getEffectiveUnitPrice(p);
        const itemKind = resolveProductItemKind(p);
        const isTank = isTankProductOrLine({
          productName: p.name,
          category: p.category,
          itemKind,
          litres: p.litres,
        });
        const steps = isTank ? null : resolveStepsCount(p.name, p.steps);
        const litres =
          allowLitreRate && isTank
            ? resolveTankLitres(p.name, p.litres, undefined, p.category, itemKind)
            : null;
        return {
          product: p,
          quantity: qty,
          unitPrice: resolved.rate,
          steps,
          litres,
          pricingMode: resolved.pricingMode,
        };
      });
  }, [products, quantities, customerStepRate, customerLitreRate, allowStepRate, allowLitreRate]);

  const selectedCount = selectedEntries.length;
  const totalSelectedQty = selectedEntries.reduce((sum, e) => sum + e.quantity, 0);
  const totalSelectedAmount = selectedEntries.reduce(
    (sum, e) => sum + e.quantity * e.unitPrice,
    0
  );

  const handleSubmit = () => {
    if (selectedEntries.length === 0) return;
    onAddToBill(selectedEntries);
    onOpenChange(false);
  };

  // Modal keyboard shortcuts: Up/Down, Enter (increment qty), F7 (Add to Bill)
  useEffect(() => {
    if (!open || createItemOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        if (visibleProducts.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => Math.min(visibleProducts.length - 1, prev + 1));
      } else if (e.key === "ArrowUp") {
        if (visibleProducts.length === 0) return;
        e.preventDefault();
        setHighlightedIdx((prev) => Math.max(0, prev - 1));
      } else if (e.key === "Enter") {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === "BUTTON") return;

        // If scanning in barcode mode, match exact barcode/SKU first and reset search
        if (scanMode && target === searchInputRef.current && search.trim()) {
          const code = search.trim().toLowerCase();
          const exact = products.find(
            (p) =>
              (p.barcode || "").toLowerCase() === code ||
              (p.sku || "").toLowerCase() === code
          );
          const match = exact || (visibleProducts.length === 1 ? visibleProducts[0] : undefined);
          if (match) {
            e.preventDefault();
            setItemQty(match, (quantities[match.id] || 0) + 1);
            setSearch("");
            toast.success(`Scanned: ${match.name}`);
            return;
          }
        }

        const active = visibleProducts[highlightedIdx];
        if (!active) return;
        e.preventDefault();
        setItemQty(active, (quantities[active.id] || 0) + 1);
      } else if (e.key === "F7") {
        e.preventDefault();
        if (selectedEntries.length > 0) {
          onAddToBill(selectedEntries);
          onOpenChange(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    open,
    createItemOpen,
    visibleProducts,
    highlightedIdx,
    quantities,
    selectedEntries,
    onAddToBill,
    onOpenChange,
  ]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
            <DialogTitle className="text-base font-bold">Add Items to Bill</DialogTitle>
          </DialogHeader>

          {/* Search & Filters Row */}
          <div className="px-5 py-3 border-b border-border space-y-2 shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  ref={searchInputRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by Item/ Serial no./ HSN code/ SKU/ Custom Field / Category"
                  className="h-9 pl-9 pr-9 text-xs border-primary/50 focus-visible:ring-primary/30"
                />
                <button
                  type="button"
                  title={scanMode ? "Barcode Scan Mode Active" : "Switch to Barcode Scan Mode"}
                  onClick={() => {
                    setScanMode((prev) => !prev);
                    searchInputRef.current?.focus();
                  }}
                  className={cn(
                    "absolute right-2.5 top-1/2 -translate-y-1/2 transition-colors",
                    scanMode
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <ScanBarcode className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="h-9 flex-1 sm:w-40 min-w-[140px] text-xs">
                    <SelectValue placeholder="Select Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Select Category</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Button
                  type="button"
                  size="sm"
                  className="h-9 text-xs px-4 shrink-0"
                  onClick={() => setCreateItemOpen(true)}
                >
                  Create New Item
                </Button>
              </div>
            </div>

            {/* Item Type Quick Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(
                [
                  {
                    id: "recommended",
                    label:
                      priceMode === "purchase"
                        ? "Purchase Items (Components & General)"
                        : "Billable Items (Ladders, General & Services)",
                  },
                  { id: "components", label: "Components & Raw" },
                  { id: "general", label: "Non-Ladder / General" },
                  { id: "ladders", label: "Finished Ladders" },
                  ...(allowLitreRate ? [{ id: "tanks" as const, label: "Tanks" }] : []),
                  { id: "services", label: "Services" },
                  { id: "all", label: "All Items" },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setKindFilter(pill.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-full border font-medium transition-colors",
                    kindFilter === pill.id
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/40"
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* Items Table */}
          <div className="px-3 sm:px-5 pt-3 flex-1 min-h-0 flex flex-col">
            <div className="rounded-lg border border-border overflow-hidden flex-1 min-h-0 flex flex-col">
              <div className="flex-1 min-h-[140px] max-h-[300px] overflow-auto">
                <table className="w-full min-w-[540px] text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-muted border-b border-border text-[11px] font-semibold text-foreground">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Item Name</th>
                      <th className="px-3 py-2.5 text-left">Item Code</th>
                      <th className="px-3 py-2.5 text-right">Stock</th>
                      <th className="px-3 py-2.5 text-right">Sales Price</th>
                      {showPurchasePrice && (
                        <th className="px-3 py-2.5 text-right">Purchase Price</th>
                      )}
                      <th className="px-3 py-2.5 text-right w-32">Quantity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {visibleProducts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={showPurchasePrice ? 6 : 5}
                          className="px-4 py-16 text-center text-xs text-muted-foreground"
                        >
                          {scanMode && !search.trim()
                            ? "Scan items to add them to your invoice"
                            : "No items found"}
                        </td>
                      </tr>
                    ) : (
                      visibleProducts.map((p, idx) => {
                        const qty = quantities[p.id] || 0;
                        const resolved = getEffectiveUnitPrice(p);
                        const isHighlighted = idx === highlightedIdx;
                        const outOfStock =
                          restrictOutOfStock && Number(p.stock_quantity || 0) <= 0;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => setHighlightedIdx(idx)}
                            className={cn(
                              "transition-colors cursor-pointer",
                              isHighlighted ? "bg-primary/5" : "hover:bg-muted/30"
                            )}
                          >
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">{p.name}</span>
                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                  {PRODUCT_ITEM_KIND_LABELS[resolveProductItemKind(p)]}
                                </Badge>
                                {resolved.pricingMode === "party_price" && (
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-primary/40 text-primary">
                                    Party Price
                                  </Badge>
                                )}
                                {resolved.pricingMode === "step_rate" && (
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                    Step Rate
                                  </Badge>
                                )}
                                {resolved.pricingMode === "litre_rate" && (
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-primary/40 text-primary">
                                    Litre Rate
                                  </Badge>
                                )}
                              </div>
                              {(p.category || p.hsn_code) && (
                                <p className="text-[10px] text-muted-foreground">
                                  {[p.category, p.hsn_code ? `HSN: ${p.hsn_code}` : ""]
                                    .filter(Boolean)
                                    .join(" • ")}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                              {p.sku || p.barcode || "-"}
                            </td>
                            <td
                              className={cn(
                                "px-3 py-2.5 text-right font-mono",
                                Number(p.stock_quantity || 0) <= 0
                                  ? "text-destructive font-semibold"
                                  : "text-foreground"
                              )}
                            >
                              {p.stock_quantity ?? 0} {p.unit || "PCS"}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-medium">
                              {formatINR(resolved.rate)}
                            </td>
                            {showPurchasePrice && (
                              <td className="px-3 py-2.5 text-right font-mono text-muted-foreground">
                                {formatINR(p.purchase_price || 0)}
                              </td>
                            )}
                            <td
                              className="px-3 py-2 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {qty === 0 ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={outOfStock}
                                  onClick={() => setItemQty(p, 1)}
                                  className="h-7 px-3 text-xs text-primary border-primary/40 hover:bg-primary/5"
                                >
                                  <Plus className="w-3 h-3" />
                                  {outOfStock ? "No Stock" : "Add"}
                                </Button>
                              ) : (
                                <div className="inline-flex items-center rounded-md border border-primary/40 bg-background">
                                  <button
                                    type="button"
                                    onClick={() => setItemQty(p, qty - 1)}
                                    className="h-7 w-7 flex items-center justify-center text-primary hover:bg-primary/5"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={qty}
                                    onChange={(e) => setItemQty(p, Number(e.target.value))}
                                    className="w-10 h-7 text-center text-xs font-mono bg-transparent focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setItemQty(p, qty + 1)}
                                    className="h-7 w-7 flex items-center justify-center text-primary hover:bg-primary/5"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Selected Summary Strip */}
              <div className="px-3 py-2 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                {scanMode ? (
                  <span className="text-muted-foreground font-medium">
                    {selectedCount} Item(s) Selected
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowSelectedOnly((prev) => !prev)}
                    className="text-primary font-semibold hover:underline"
                  >
                    {showSelectedOnly
                      ? `Show All Items (${products.length})`
                      : `Show ${selectedCount} Item(s) Selected`}
                  </button>
                )}
                <div className="flex items-center gap-4 sm:gap-12 font-mono font-semibold ml-auto">
                  <span>{formatINR(totalSelectedAmount)}</span>
                  <span className="w-16 text-right">{totalSelectedQty}</span>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="px-5 py-3 mt-2 border-t border-border bg-muted/10 flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>Keyboard Shortcuts :</span>
              <span>Change Quantity</span>
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-background text-foreground font-mono text-[10px]">
                Enter
              </kbd>
              <span className="ml-1">Move between items</span>
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-background text-foreground inline-flex items-center">
                <ArrowUp className="w-3 h-3" />
              </kbd>
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-background text-foreground inline-flex items-center">
                <ArrowDown className="w-3 h-3" />
              </kbd>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel [ESC]
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={selectedCount === 0}
                onClick={handleSubmit}
              >
                Add to Bill [F7]
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Full Create New Item Modal */}
      <CreateNewItemModal
        open={createItemOpen}
        onOpenChange={setCreateItemOpen}
        orgId={orgId}
        defaultItemKind={priceMode === "purchase" ? "component" : "general"}
        existingCategories={categories}
        customFieldDefs={itemCustomFields}
        onOpenItemSettings={onOpenItemSettings}
        onCreated={(created) => {
          onProductCreated?.(created);
          setQuantities((prev) => ({ ...prev, [created.id]: 1 }));
        }}
      />
    </>
  );
}
