import { useEffect, useState } from "react";
import { useOrganization } from "@/hooks/useOrganization";
import { useStockflowInventorySync } from "@/hooks/useStockflowInventorySync";
import { productsService, type ProductRecord } from "@/services/productsService";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { PackagePlus, Radio, RefreshCw, Sparkles } from "lucide-react";

export default function Items() {
  const { orgId } = useOrganization();
  const {
    syncing: syncingStockflow,
    lastSyncedAt,
    isRealtimeConnected,
    canSyncStockflow,
    syncNow,
  } = useStockflowInventorySync({ enableAutoPoll: false });
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [hsn, setHsn] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [stockQty, setStockQty] = useState("");

  const load = () => {
    if (!orgId) return;
    productsService.list(orgId).then(setProducts).catch(() => {});
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_stock_updated", load);
    return () => window.removeEventListener("himgiri_stock_updated", load);
  }, [orgId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !name.trim()) return;
    await productsService.create(orgId, {
      name,
      sku,
      hsn_code: hsn || undefined,
      selling_price: Number(sellingPrice || 0),
      purchase_price: Number(purchasePrice || 0),
      stock_quantity: Number(stockQty || 0),
    });
    toast.success("Ladder SKU added to catalog");
    setOpen(false);
    setName("");
    setSku("");
    setHsn("");
    setSellingPrice("");
    setPurchasePrice("");
    setStockQty("");
    load();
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
          <Button size="sm" onClick={() => setOpen(true)}>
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
                  <span className="font-bold">Sell: {formatINR(p.selling_price)}</span>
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
                    <td className="px-3 py-2.5 text-right font-mono">{formatINR(p.purchase_price)}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">{formatINR(p.selling_price)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{p.gst_rate}%</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      <div>{p.stock_quantity} {p.unit}</div>
                      {Number(p.stockflow_reserved_stock || 0) > 0 && (
                        <div className="text-[10px] font-normal text-muted-foreground">
                          Reserved: {p.stockflow_reserved_stock}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Catalog Item</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAdd} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Item Name *</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>SKU</Label>
                <Input value={sku} onChange={(e) => setSku(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>HSN Code</Label>
                <Input value={hsn} onChange={(e) => setHsn(e.target.value)} placeholder="HSN code" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Purchase (₹)</Label>
                <Input type="number" value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} placeholder="0.00" />
              </div>
              <div className="space-y-1">
                <Label>Selling (₹)</Label>
                <Input type="number" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} placeholder="0.00" />
              </div>
              <div className="space-y-1">
                <Label>Opening Stock</Label>
                <Input type="number" value={stockQty} onChange={(e) => setStockQty(e.target.value)} placeholder="0" />
              </div>
            </div>
            <Button type="submit" className="w-full">Save Item</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
