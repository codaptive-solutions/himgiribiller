import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BULK_ENTITY_CATALOG,
  downloadBulkExport,
  type BulkEntityType,
  type BulkWorkspaceDataset,
} from "@/utils/bulkImportExport";
import { BulkImportExportPanel } from "@/components/bulk/BulkImportExportPanel";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowUpDown, DatabaseBackup, FileSpreadsheet, FileText } from "lucide-react";

type CategoryFilter = "all" | "masters" | "transactions" | "balances" | "operations";

export default function BulkImportExport() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialEntityParam = searchParams.get("entity") as BulkEntityType | null;
  const validInitialEntity =
    initialEntityParam && BULK_ENTITY_CATALOG.some((e) => e.id === initialEntityParam)
      ? initialEntityParam
      : "products";

  const [selectedEntity, setSelectedEntity] = useState<BulkEntityType>(validInitialEntity);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [dataset, setDataset] = useState<BulkWorkspaceDataset>({});

  const visibleEntities = useMemo(() => {
    if (categoryFilter === "all") return BULK_ENTITY_CATALOG;
    return BULK_ENTITY_CATALOG.filter((e) => e.category === categoryFilter);
  }, [categoryFilter]);

  const entityCounts = useMemo<Record<BulkEntityType, number>>(() => {
    const docs = dataset.documents || [];
    const salesCount = docs.filter((d) => d.docType === "sales_invoice").length;
    const purchaseCount = docs.filter((d) => d.docType === "purchase_invoice").length;
    const otherCount = docs.length - salesCount - purchaseCount;
    const partyCount = (dataset.customers?.length || 0) + (dataset.suppliers?.length || 0);
    return {
      products: dataset.products?.length || 0,
      sales_invoices: salesCount,
      purchase_invoices: purchaseCount,
      parties: partyCount,
      party_balances: partyCount,
      khata_transactions: dataset.transactions?.length || 0,
      other_documents: otherCount,
      inward_requests: dataset.inwardRequests?.length || 0,
      eway_bills: dataset.ewayBills?.length || 0,
      full_backup:
        (dataset.products?.length || 0) +
        partyCount +
        docs.length +
        (dataset.transactions?.length || 0),
    };
  }, [dataset]);

  const handleSelectEntity = (id: BulkEntityType) => {
    setSelectedEntity(id);
    setSearchParams(id === "products" ? {} : { entity: id }, { replace: true });
  };

  const handleQuickFullBackup = (format: "xlsx" | "pdf" = "xlsx") => {
    try {
      const res = downloadBulkExport("full_backup", format, dataset);
      toast.success(`Downloaded ${res.filename} (${res.recordCount} total record(s))`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create full backup");
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <ArrowUpDown className="w-5 h-5 text-primary" />
            Bulk Import &amp; Export Center
          </h1>
          <p className="text-xs text-muted-foreground">
            Import or export Products, Sales &amp; Purchase Invoices, Parties, Balances, Khata entries &amp; Vouchers in Excel or PDF.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button size="sm" variant="outline" onClick={() => handleQuickFullBackup("pdf")}>
            <FileText className="w-4 h-4 text-primary" />
            Full Backup (.pdf)
          </Button>
          <Button size="sm" onClick={() => handleQuickFullBackup("xlsx")}>
            <DatabaseBackup className="w-4 h-4" />
            Full Backup (.xlsx)
          </Button>
        </div>
      </div>

      {/* Category Filter */}
      <Tabs value={categoryFilter} onValueChange={(v) => setCategoryFilter(v as CategoryFilter)}>
        <TabsList className="w-full justify-start overflow-x-auto no-scrollbar h-auto flex-nowrap sm:flex-wrap">
          <TabsTrigger value="all" className="shrink-0">
            All Modules ({BULK_ENTITY_CATALOG.length})
          </TabsTrigger>
          <TabsTrigger value="masters" className="shrink-0">
            Products &amp; Parties
          </TabsTrigger>
          <TabsTrigger value="transactions" className="shrink-0">
            Sales &amp; Purchases
          </TabsTrigger>
          <TabsTrigger value="balances" className="shrink-0">
            Balances &amp; Khata
          </TabsTrigger>
          <TabsTrigger value="operations" className="shrink-0">
            Backup &amp; Ops
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Module Selector Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {visibleEntities.map((item) => {
          const selected = item.id === selectedEntity;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectEntity(item.id)}
              className={cn(
                "text-left p-3 rounded-xl border transition-all space-y-1.5 bg-card",
                selected
                  ? "border-primary bg-primary/5 ring-1 ring-primary/40 shadow-elevation-1"
                  : "border-border hover:bg-muted/40"
              )}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-black truncate">{item.shortTitle}</span>
                <Badge
                  variant={selected ? "default" : "outline"}
                  className="text-[10px] font-mono shrink-0"
                >
                  {entityCounts[item.id]}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
                {item.description}
              </p>
              <div className="flex flex-wrap gap-1 pt-0.5">
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                  Export
                </span>
                {item.supportsImport && (
                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                    Import
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Workspace Card */}
      <Card>
        <CardContent className="p-4 sm:p-6">
          <BulkImportExportPanel
            entityType={selectedEntity}
            onDatasetLoaded={setDataset}
          />
        </CardContent>
      </Card>

      {/* Helpful Formats Note */}
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground px-1">
        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0 text-primary" />
        <span>
          Supports Excel (<code>.xlsx</code>, <code>.xls</code>), PDF (<code>.pdf</code>), CSV (<code>.csv</code>), and JSON (<code>.json</code>). Multi-line invoices automatically group rows sharing the same Document No.
        </span>
      </div>
    </div>
  );
}
