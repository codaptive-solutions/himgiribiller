import { useMemo, useState } from "react";
import type { ProductRecord } from "@/services/productsService";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { formatINR } from "@/lib/utils";
import { Package, Search } from "lucide-react";

interface PartyProductPricesEditorProps {
  partyName?: string;
  customInventoryEnabled: boolean;
  onToggleCustomInventory: (next: boolean) => void;
  products: ProductRecord[];
  loadingProducts?: boolean;
  priceDrafts: Record<string, string>;
  onChangePriceDraft: (productId: string, nextValue: string) => void;
  togglingDisabled?: boolean;
}

/**
 * Shared Custom Inventory toggle + searchable per-product custom price table for a party.
 */
export function PartyProductPricesEditor({
  partyName,
  customInventoryEnabled,
  onToggleCustomInventory,
  products,
  loadingProducts = false,
  priceDrafts,
  onChangePriceDraft,
  togglingDisabled = false,
}: PartyProductPricesEditorProps) {
  const [search, setSearch] = useState("");
  const [onlyCustomPriced, setOnlyCustomPriced] = useState(false);

  const customPricedCount = useMemo(
    () =>
      Object.values(priceDrafts).filter((v) => v.trim() !== "" && Number(v) >= 0).length,
    [priceDrafts]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (onlyCustomPriced) {
        const draft = priceDrafts[p.id];
        if (!draft || draft.trim() === "") return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
  }, [products, search, onlyCustomPriced, priceDrafts]);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border p-4 flex items-center justify-between gap-4 bg-muted/20">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Package className="w-4 h-4 text-primary" />
            <p className="text-xs font-bold text-foreground">Custom Inventory</p>
            <Badge
              variant={customInventoryEnabled ? "default" : "secondary"}
              className="text-[10px] px-1.5 py-0"
            >
              {customInventoryEnabled ? "ON" : "OFF"}
            </Badge>
            {customInventoryEnabled && customPricedCount > 0 && (
              <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                {customPricedCount} custom price{customPricedCount === 1 ? "" : "s"}
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {customInventoryEnabled
              ? `Custom product prices are active${partyName ? ` for ${partyName}` : ""} and appear in each item's Party Wise Prices tab.`
              : "Toggle Custom Inventory ON to manage party-wise custom sales prices per product."}
          </p>
        </div>

        <Switch
          aria-label="Toggle Custom Inventory"
          disabled={togglingDisabled}
          checked={customInventoryEnabled}
          onCheckedChange={onToggleCustomInventory}
        />
      </div>

      {customInventoryEnabled ? (
        <div className="rounded-xl border border-border overflow-hidden">
          <div className="p-3 border-b border-border bg-muted/10 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, SKU, or category..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setOnlyCustomPriced((prev) => !prev)}
              className={`h-8 px-2.5 rounded-md border text-[11px] font-medium transition-colors ${
                onlyCustomPriced
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              Custom Priced ({customPricedCount})
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-border/60">
            {loadingProducts ? (
              <p className="p-6 text-center text-xs text-muted-foreground">
                Loading inventory items...
              </p>
            ) : filteredProducts.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">
                {products.length === 0
                  ? "No products in inventory yet."
                  : "No matching products found."}
              </p>
            ) : (
              filteredProducts.map((prod) => {
                const val = priceDrafts[prod.id] ?? "";
                const hasCustom = val.trim() !== "";
                return (
                  <div
                    key={prod.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-muted/20"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-foreground truncate">{prod.name}</p>
                        {hasCustom && (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-primary/40 text-primary">
                            Custom
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[
                          prod.category || "",
                          prod.sku ? `SKU: ${prod.sku}` : "",
                          `Default: ${formatINR(Number(prod.selling_price || 0))}`,
                        ]
                          .filter(Boolean)
                          .join(" • ")}
                      </p>
                    </div>

                    <div className="flex items-center shrink-0">
                      <span className="h-8 px-2 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-[11px] text-muted-foreground">
                        ₹
                      </span>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Custom price for ${prod.name}`}
                        value={val}
                        onChange={(e) => onChangePriceDraft(prod.id, e.target.value)}
                        placeholder={String(Number(prod.selling_price || 0))}
                        className="h-8 w-28 rounded-l-none text-xs font-mono text-right"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
          Custom Inventory is currently OFF for this party. Turn on the toggle above to set
          custom product prices here or from any product&apos;s Party Wise Prices tab.
        </div>
      )}
    </div>
  );
}
