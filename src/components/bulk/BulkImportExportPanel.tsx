import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOrganization } from "@/hooks/useOrganization";
import { resolveStorePricingFeatures } from "@/config/brand";
import { useAuth } from "@/contexts/AuthContext";
import {
  BULK_ENTITY_CATALOG,
  buildBulkExportData,
  downloadBulkExport,
  downloadBulkTemplate,
  downloadImportErrorsCsv,
  parseBulkImportFile,
  readBrowserFileForBulkImport,
  type BulkDuplicateMode,
  type BulkEntityType,
  type BulkFileFormat,
  type BulkImportParseResult,
  type BulkRawFileInput,
  type BulkWorkspaceDataset,
} from "@/utils/bulkImportExport";
import {
  bulkOperationsService,
  type BulkImportProgress,
  type BulkImportSummary,
} from "@/services/bulkOperationsService";
import type { PartyType } from "@/services/partiesService";
import {
  PRODUCT_ITEM_KIND_LABELS,
  type ProductItemKind,
} from "@/services/productsService";
import type { DocumentType } from "@/types/documents";
import {
  computePeriodPresetDates,
  type PeriodPresetId,
} from "@/components/reports/GstExportModal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn, formatINR } from "@/lib/utils";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileUp,
  Info,
  Loader2,
  RefreshCw,
  Table2,
  Upload,
  XCircle,
} from "lucide-react";

const FORMAT_META: Record<
  BulkFileFormat,
  { label: string; icon: typeof FileSpreadsheet; variant?: "default" | "outline" }
> = {
  xlsx: { label: "Excel (.xlsx)", icon: FileSpreadsheet, variant: "default" },
  pdf: { label: "PDF (.pdf)", icon: FileText, variant: "outline" },
  csv: { label: "CSV (.csv)", icon: Table2, variant: "outline" },
  json: { label: "JSON (.json)", icon: FileCode2, variant: "outline" },
};

const OTHER_DOC_TYPE_OPTIONS: Array<{ value: DocumentType; label: string }> = [
  { value: "quotation", label: "Quotation" },
  { value: "proforma_invoice", label: "Proforma Invoice" },
  { value: "delivery_challan", label: "Delivery Challan" },
  { value: "sales_return", label: "Sales Return" },
  { value: "credit_note", label: "Credit Note" },
  { value: "purchase_return", label: "Purchase Return" },
  { value: "debit_note", label: "Debit Note" },
  { value: "payment_in", label: "Payment In" },
  { value: "payment_out", label: "Payment Out" },
];

export interface BulkImportExportPanelProps {
  entityType: BulkEntityType;
  initialTab?: "export" | "import";
  defaultPartyType?: PartyType;
  defaultOtherDocType?: DocumentType;
  onImportComplete?: (summary: BulkImportSummary) => void;
  onDatasetLoaded?: (dataset: BulkWorkspaceDataset) => void;
  compact?: boolean;
}

export function BulkImportExportPanel({
  entityType,
  initialTab = "export",
  defaultPartyType = "customer",
  defaultOtherDocType = "quotation",
  onImportComplete,
  onDatasetLoaded,
  compact = false,
}: BulkImportExportPanelProps) {
  const { org, orgId, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isStepRateEnabled: stepRateEnabled, isLitreRateEnabled: litreRateEnabled } =
    resolveStorePricingFeatures({
      org,
      isPrimarySeller,
      isStepRateEnabled,
      isLitreRateEnabled,
    });
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const entityDef = useMemo(
    () => BULK_ENTITY_CATALOG.find((e) => e.id === entityType) || BULK_ENTITY_CATALOG[0],
    [entityType]
  );

  const [modeTab, setModeTab] = useState<"export" | "import">(
    entityDef.supportsImport ? initialTab : "export"
  );
  const [dataset, setDataset] = useState<BulkWorkspaceDataset>({});
  const [loadingData, setLoadingData] = useState(false);

  // Export filters
  const [periodPreset, setPeriodPreset] = useState<PeriodPresetId>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [partyFilter, setPartyFilter] = useState<"all" | PartyType>("all");
  const [productKindFilter, setProductKindFilter] = useState<"all" | ProductItemKind>("all");

  // Import state & options
  const [selectedFileName, setSelectedFileName] = useState("");
  const [importDefaultPartyType, setImportDefaultPartyType] = useState<PartyType>(defaultPartyType);
  const [importDefaultDocType, setImportDefaultDocType] = useState<DocumentType>(defaultOtherDocType);
  const [rawImportFile, setRawImportFile] = useState<BulkRawFileInput | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [duplicateMode, setDuplicateMode] = useState<BulkDuplicateMode>("upsert");
  const [autoCreateParties, setAutoCreateParties] = useState(true);
  const [autoCreateProducts, setAutoCreateProducts] = useState(true);
  const [adjustStockOnDocs, setAdjustStockOnDocs] = useState(false);
  const [recordKhataOnDocs, setRecordKhataOnDocs] = useState(true);
  const [skipInvalidRows, setSkipInvalidRows] = useState(true);
  const [skipDuplicateKhata, setSkipDuplicateKhata] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<BulkImportProgress | null>(null);
  const [importSummary, setImportSummary] = useState<BulkImportSummary | null>(null);

  const onDatasetLoadedRef = useRef(onDatasetLoaded);
  onDatasetLoadedRef.current = onDatasetLoaded;
  const orgMetaRef = useRef({
    name: org?.name,
    gstin: org?.gstin,
    state_code: org?.state_code,
  });
  orgMetaRef.current = {
    name: org?.name,
    gstin: org?.gstin,
    state_code: org?.state_code,
  };

  const refreshDataset = useCallback(async () => {
    if (!orgId) return;
    setLoadingData(true);
    try {
      const next = await bulkOperationsService.loadWorkspaceDataset(orgId, orgMetaRef.current);
      setDataset(next);
      onDatasetLoadedRef.current?.(next);
    } finally {
      setLoadingData(false);
    }
  }, [orgId]);

  useEffect(() => {
    void refreshDataset();
  }, [refreshDataset]);

  useEffect(() => {
    setModeTab(entityDef.supportsImport ? initialTab : "export");
    setRawImportFile(null);
    setSelectedFileName("");
    setImportSummary(null);
    setProgress(null);
    setDuplicateMode(
      entityType === "sales_invoices" ||
        entityType === "purchase_invoices" ||
        entityType === "other_documents"
        ? "skip"
        : "upsert"
    );
  }, [entityType, entityDef.supportsImport, initialTab]);

  useEffect(() => {
    setImportDefaultPartyType(defaultPartyType);
  }, [defaultPartyType]);

  useEffect(() => {
    setImportDefaultDocType(defaultOtherDocType);
  }, [defaultOtherDocType]);

  const supportsDateFilter = [
    "sales_invoices",
    "purchase_invoices",
    "other_documents",
    "khata_transactions",
    "inward_requests",
    "eway_bills",
    "full_backup",
  ].includes(entityType);

  const supportsPartyFilter = ["parties", "party_balances", "khata_transactions"].includes(
    entityType
  );
  const supportsProductFilter = entityType === "products";

  const handlePreset = (preset: PeriodPresetId) => {
    setPeriodPreset(preset);
    if (preset !== "custom") {
      const r = computePeriodPresetDates(preset);
      setFromDate(r.fromDate);
      setToDate(r.toDate);
    }
  };

  const exportPackage = useMemo(
    () =>
      buildBulkExportData(entityType, dataset, {
        fromDate: supportsDateFilter ? fromDate : undefined,
        toDate: supportsDateFilter ? toDate : undefined,
        partyTypeFilter: supportsPartyFilter ? partyFilter : undefined,
        productKindFilter: supportsProductFilter ? productKindFilter : undefined,
        isHimgiri: litreRateEnabled,
        enableStepRate: stepRateEnabled,
        enableLitreRate: litreRateEnabled,
      }),
    [
      entityType,
      dataset,
      supportsDateFilter,
      fromDate,
      toDate,
      supportsPartyFilter,
      partyFilter,
      supportsProductFilter,
      productKindFilter,
      stepRateEnabled,
      litreRateEnabled,
    ]
  );

  const handleExport = (format: BulkFileFormat) => {
    try {
      const res = downloadBulkExport(entityType, format, dataset, {
        fromDate: supportsDateFilter ? fromDate : undefined,
        toDate: supportsDateFilter ? toDate : undefined,
        partyTypeFilter: supportsPartyFilter ? partyFilter : undefined,
        productKindFilter: supportsProductFilter ? productKindFilter : undefined,
        isHimgiri: litreRateEnabled,
        enableStepRate: stepRateEnabled,
        enableLitreRate: litreRateEnabled,
      });
      toast.success(`Exported ${res.filename} (${res.recordCount} record(s))`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export data");
    }
  };

  const handleDownloadTemplate = (format: "xlsx" | "csv") => {
    try {
      const filename = downloadBulkTemplate(entityType, format);
      toast.success(`Downloaded template ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate template");
    }
  };

  const parsedResult: BulkImportParseResult | null = useMemo(() => {
    if (!rawImportFile) return null;
    try {
      return parseBulkImportFile(entityType, rawImportFile, {
        defaultPartyType: importDefaultPartyType,
        defaultDocType:
          entityType === "other_documents"
            ? importDefaultDocType
            : entityType === "purchase_invoices"
            ? "purchase_invoice"
            : "sales_invoice",
        sellerGstin: org?.gstin,
        sellerStateCode: org?.state_code,
        isHimgiri: litreRateEnabled,
        enableStepRate: stepRateEnabled,
        enableLitreRate: litreRateEnabled,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to parse uploaded file");
      return null;
    }
  }, [rawImportFile, entityType, importDefaultPartyType, importDefaultDocType, org?.gstin, org?.state_code, stepRateEnabled, litreRateEnabled]);

  const previewSummary = useMemo(() => {
    if (!parsedResult) return null;
    return bulkOperationsService.previewBulkImport(parsedResult, dataset, {
      duplicateMode,
      autoCreateMissingParties: autoCreateParties,
      skipDuplicateKhataEntries: skipDuplicateKhata,
    });
  }, [parsedResult, dataset, duplicateMode, autoCreateParties, skipDuplicateKhata]);

  const combinedIssues = useMemo(() => {
    if (!parsedResult) return [];
    return [...parsedResult.issues, ...(previewSummary?.previewIssues || [])];
  }, [parsedResult, previewSummary]);

  const handleFileChosen = async (file: File | null | undefined) => {
    if (!file) return;
    setReadingFile(true);
    try {
      const raw = await readBrowserFileForBulkImport(file, {
        entityType,
        sellerGstin: org?.gstin,
      });
      setSelectedFileName(file.name);
      setRawImportFile(raw);
      setImportSummary(null);
      setProgress(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read file");
    } finally {
      setReadingFile(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!orgId || !parsedResult) return;
    if (!skipInvalidRows && (previewSummary?.invalid || 0) > 0) {
      toast.error("Fix validation errors or enable 'Skip invalid rows' before importing.");
      return;
    }
    setImporting(true);
    setProgress({
      processed: 0,
      total: parsedResult.totalRows,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
    });

    try {
      const summary = await bulkOperationsService.executeBulkImport(
        orgId,
        parsedResult,
        dataset,
        {
          duplicateMode,
          autoCreateMissingParties: autoCreateParties,
          autoCreateMissingProducts: autoCreateProducts,
          adjustStockOnDocuments: adjustStockOnDocs,
          recordKhataOnDocuments: recordKhataOnDocs,
          skipInvalidRows,
          skipDuplicateKhataEntries: skipDuplicateKhata,
          isHimgiriStore: litreRateEnabled,
          isStepRateEnabled: stepRateEnabled,
          isLitreRateEnabled: litreRateEnabled,
          userId: user?.id,
          onProgress: (p) => setProgress(p),
        }
      );
      setImportSummary(summary);
      await refreshDataset();
      onImportComplete?.(summary);
      toast.success(
        `Import finished: ${summary.created} created, ${summary.updated} updated, ${summary.skipped} skipped`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk import failed");
    } finally {
      setImporting(false);
    }
  };

  const renderPreviewTable = () => {
    if (!parsedResult) return null;

    if (entityType === "full_backup") {
      const sections = [
        { label: "Products", count: parsedResult.products.length },
        { label: "Parties", count: parsedResult.parties.length },
        { label: "Party Balances", count: parsedResult.balances.length },
        { label: "Documents / Invoices", count: parsedResult.documents.length },
        { label: "Khata Transactions", count: parsedResult.khataTransactions.length },
      ].filter((s) => s.count > 0);

      return (
        <div className="p-3 rounded-xl border border-border bg-card space-y-2 text-xs">
          <p className="font-bold">Full Backup Sections Detected</p>
          {sections.length === 0 ? (
            <p className="text-muted-foreground">No recognizable backup sections found in file.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {sections.map((s) => (
                <Badge key={s.label} variant="secondary" className="font-mono text-xs">
                  {s.label}: {s.count}
                </Badge>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (entityType === "products") {
      const rows = parsedResult.products.slice(0, 50);
      return (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Product Name</th>
                <th className="px-3 py-2">SKU / HSN</th>
                <th className="px-3 py-2 text-right">Buy</th>
                <th className="px-3 py-2 text-right">Sell</th>
                <th className="px-3 py-2 text-right">GST</th>
                <th className="px-3 py-2 text-right">Stock</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const hasErr = r.issues.some((i) => i.severity === "error");
                return (
                  <tr key={r.rowNumber} className={hasErr ? "bg-destructive/5" : ""}>
                    <td className="px-3 py-1.5 font-mono text-muted-foreground">{r.rowNumber}</td>
                    <td className="px-3 py-1.5 font-semibold">
                      {r.data.name}
                      <span className="ml-1.5 text-[10px] text-muted-foreground">
                        ({PRODUCT_ITEM_KIND_LABELS[r.data.item_kind || "general"]})
                      </span>
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px]">
                      {r.data.sku || "Auto"} • {r.data.hsn_code}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono">
                      {formatINR(Number(r.data.purchase_price || 0))}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold">
                      {formatINR(Number(r.data.selling_price || 0))}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono">{r.data.gst_rate}%</td>
                    <td className="px-3 py-1.5 text-right font-mono">
                      {r.data.stock_quantity} {r.data.unit}
                    </td>
                    <td className="px-3 py-1.5">
                      {hasErr ? (
                        <Badge variant="destructive" className="text-[10px]">
                          Error
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-500/40">
                          Valid
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (entityType === "parties") {
      const rows = parsedResult.parties.slice(0, 50);
      return (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Party Name</th>
                <th className="px-3 py-2">Phone / GSTIN</th>
                <th className="px-3 py-2 text-right">Opening Bal</th>
                <th className="px-3 py-2">Bal Type</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const hasErr = r.issues.some((i) => i.severity === "error");
                return (
                  <tr key={r.rowNumber} className={hasErr ? "bg-destructive/5" : ""}>
                    <td className="px-3 py-1.5 font-mono text-muted-foreground">{r.rowNumber}</td>
                    <td className="px-3 py-1.5 capitalize">{r.partyType}</td>
                    <td className="px-3 py-1.5 font-semibold">{r.data.name}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px]">
                      {r.data.phone || "—"} • {r.data.gstin || "URP"}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold">
                      {formatINR(Number(r.data.opening_balance || 0))}
                    </td>
                    <td className="px-3 py-1.5 capitalize">{r.data.balance_type}</td>
                    <td className="px-3 py-1.5">
                      {hasErr ? (
                        <Badge variant="destructive" className="text-[10px]">
                          Error
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-500/40">
                          Valid
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (entityType === "party_balances") {
      const rows = parsedResult.balances.slice(0, 50);
      return (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Party Name</th>
                <th className="px-3 py-2 text-right">Opening Balance</th>
                <th className="px-3 py-2">Direction</th>
                <th className="px-3 py-2 text-right">Credit Limit</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const hasErr = r.issues.some((i) => i.severity === "error");
                return (
                  <tr key={r.rowNumber} className={hasErr ? "bg-destructive/5" : ""}>
                    <td className="px-3 py-1.5 font-mono text-muted-foreground">{r.rowNumber}</td>
                    <td className="px-3 py-1.5 capitalize">{r.partyType}</td>
                    <td className="px-3 py-1.5 font-semibold">{r.partyName}</td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold">
                      {formatINR(r.openingBalance)}
                    </td>
                    <td className="px-3 py-1.5 capitalize">{r.balanceType}</td>
                    <td className="px-3 py-1.5 text-right font-mono">
                      {r.creditLimit !== undefined ? formatINR(r.creditLimit) : "—"}
                    </td>
                    <td className="px-3 py-1.5">
                      {hasErr ? (
                        <Badge variant="destructive" className="text-[10px]">
                          Error
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-500/40">
                          Ready
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (entityType === "khata_transactions") {
      const rows = parsedResult.khataTransactions.slice(0, 50);
      return (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Party</th>
                <th className="px-3 py-2">Entry Type</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const hasErr = r.issues.some((i) => i.severity === "error");
                return (
                  <tr key={r.rowNumber} className={hasErr ? "bg-destructive/5" : ""}>
                    <td className="px-3 py-1.5 font-mono text-muted-foreground">{r.rowNumber}</td>
                    <td className="px-3 py-1.5 font-mono">{r.date}</td>
                    <td className="px-3 py-1.5 font-semibold">{r.partyName}</td>
                    <td className="px-3 py-1.5 capitalize">{r.type}</td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold">
                      {formatINR(r.amount)}
                    </td>
                    <td className="px-3 py-1.5">{r.paymentMode}</td>
                    <td className="px-3 py-1.5 truncate max-w-[180px]">{r.description}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (parsedResult.documents.length > 0) {
      const docs = parsedResult.documents.slice(0, 50);
      return (
        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="px-3 py-2">Doc #</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Party</th>
                <th className="px-3 py-2 text-right">Items</th>
                <th className="px-3 py-2 text-right">Tax</th>
                <th className="px-3 py-2 text-right">Grand Total</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {docs.map((entry) => {
                const d = entry.document;
                const hasErr = entry.issues.some((i) => i.severity === "error");
                return (
                  <tr key={`${entry.rowNumber}-${d.documentNumber}`} className={hasErr ? "bg-destructive/5" : ""}>
                    <td className="px-3 py-1.5 font-mono font-bold">
                      {d.documentNumber || "(Auto)"}
                    </td>
                    <td className="px-3 py-1.5 capitalize">{d.docType.replace(/_/g, " ")}</td>
                    <td className="px-3 py-1.5 font-mono">{d.docDate}</td>
                    <td className="px-3 py-1.5 font-semibold">{d.partyName}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{d.items.length}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{formatINR(d.taxTotal)}</td>
                    <td className="px-3 py-1.5 text-right font-mono font-bold">
                      {formatINR(d.grandTotal)}
                    </td>
                    <td className="px-3 py-1.5">
                      {hasErr ? (
                        <Badge variant="destructive" className="text-[10px]">
                          Error
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {d.status}
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-black">{entityDef.title}</h3>
          <p className="text-xs text-muted-foreground">{entityDef.description}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loadingData}
          onClick={() => refreshDataset()}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? "animate-spin" : ""}`} />
          {loadingData ? "Refreshing..." : "Refresh Data"}
        </Button>
      </div>

      <Tabs
        value={modeTab}
        onValueChange={(v) => setModeTab(v as "export" | "import")}
      >
        <TabsList className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto h-auto p-1">
          <TabsTrigger value="export" className="gap-1.5 py-2 sm:py-1.5">
            <Download className="w-3.5 h-3.5" />
            Bulk Export ({exportPackage.recordCount})
          </TabsTrigger>
          {entityDef.supportsImport && (
            <TabsTrigger value="import" className="gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              Bulk Import
            </TabsTrigger>
          )}
        </TabsList>

        {/* EXPORT TAB */}
        <TabsContent value="export" className="space-y-4 mt-3">
          {(supportsDateFilter || supportsPartyFilter || supportsProductFilter) && (
            <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-3">
              {supportsDateFilter && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-xs font-semibold">Date Filter</Label>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: "all", label: "All Time" },
                        { id: "this_month", label: "This Month" },
                        { id: "last_month", label: "Last Month" },
                        { id: "this_quarter", label: "Quarter" },
                        { id: "this_fy", label: "This FY" },
                      ] as const
                    ).map((p) => (
                      <Button
                        key={p.id}
                        type="button"
                        size="sm"
                        variant={periodPreset === p.id ? "default" : "outline"}
                        className="h-7 px-2.5 text-[11px]"
                        onClick={() => handlePreset(p.id)}
                      >
                        {p.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {supportsDateFilter && (
                  <>
                    <div>
                      <Label className="text-[11px] text-muted-foreground">From Date</Label>
                      <Input
                        type="date"
                        value={fromDate}
                        onChange={(e) => {
                          setPeriodPreset("custom");
                          setFromDate(e.target.value);
                        }}
                        className="h-9 text-xs mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px] text-muted-foreground">To Date</Label>
                      <Input
                        type="date"
                        value={toDate}
                        onChange={(e) => {
                          setPeriodPreset("custom");
                          setToDate(e.target.value);
                        }}
                        className="h-9 text-xs mt-1"
                      />
                    </div>
                  </>
                )}

                {supportsPartyFilter && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Party Filter</Label>
                    <Select
                      value={partyFilter}
                      onValueChange={(v) => setPartyFilter(v as "all" | PartyType)}
                    >
                      <SelectTrigger className="h-9 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All (Customers &amp; Suppliers)</SelectItem>
                        <SelectItem value="customer">Customers Only</SelectItem>
                        <SelectItem value="supplier">Suppliers Only</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {supportsProductFilter && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Item Kind Filter</Label>
                    <Select
                      value={productKindFilter}
                      onValueChange={(v) => setProductKindFilter(v as "all" | ProductItemKind)}
                    >
                      <SelectTrigger className="h-9 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Catalog Items</SelectItem>
                        {Object.entries(PRODUCT_ITEM_KIND_LABELS).map(([k, lbl]) => (
                          <SelectItem key={k} value={k}>
                            {lbl}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Export Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl border border-border bg-card">
              <p className="text-[11px] text-muted-foreground">Matching Records</p>
              <p className="text-lg font-black font-mono mt-0.5">{exportPackage.recordCount}</p>
            </div>
            <div className="p-3 rounded-xl border border-border bg-card">
              <p className="text-[11px] text-muted-foreground">Excel Sheets</p>
              <p className="text-lg font-black font-mono mt-0.5">
                {exportPackage.sheets.length}
              </p>
            </div>
            <div className="p-3 rounded-xl border border-border bg-card col-span-2 sm:col-span-1">
              <p className="text-[11px] text-muted-foreground">Total Rows Exported</p>
              <p className="text-lg font-black font-mono mt-0.5">
                {exportPackage.sheets[0]?.rows.length || 0}
              </p>
            </div>
          </div>

          {/* Preview first few rows */}
          {!compact && exportPackage.sheets[0]?.rows.length > 0 && (
            <Card>
              <CardHeader className="py-3">
                <CardTitle className="text-xs">
                  Preview ({exportPackage.sheets[0].name.replace(/_/g, " ")}) — Showing up to 5 rows
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 overflow-x-auto">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-muted/50 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      {Object.keys(exportPackage.sheets[0].rows[0])
                        .slice(0, 7)
                        .map((h) => (
                          <th key={h} className="px-2.5 py-2 whitespace-nowrap">
                            {h.replace(/_/g, " ")}
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {exportPackage.sheets[0].rows.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        {Object.keys(exportPackage.sheets[0].rows[0])
                          .slice(0, 7)
                          .map((h) => (
                            <td key={h} className="px-2.5 py-1.5 whitespace-nowrap max-w-[160px] truncate">
                              {String(r[h] ?? "")}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          {/* Download Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
            <p className="text-[11px] text-muted-foreground">
              Text-safe formatting preserves GSTINs, phone numbers, barcodes &amp; 14-digit EWB numbers.
            </p>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full sm:w-auto">
              {entityDef.exportFormats.map((fmt) => {
                const meta = FORMAT_META[fmt];
                const Icon = meta.icon;
                return (
                  <Button
                    key={fmt}
                    type="button"
                    size="sm"
                    variant={meta.variant || "outline"}
                    onClick={() => handleExport(fmt)}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    Export {meta.label}
                  </Button>
                );
              })}
            </div>
          </div>
        </TabsContent>

        {/* IMPORT TAB */}
        {entityDef.supportsImport && (
          <TabsContent value="import" className="space-y-4 mt-3">
            {/* Step 1: Sample Templates */}
            {entityDef.templateFormats.length > 0 && (
              <div className="p-3 rounded-xl border border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-primary" />
                    1. Need a starter spreadsheet?
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Download a pre-formatted template with sample rows &amp; field instructions, or edit an exported file directly.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 shrink-0 w-full sm:w-auto">
                  {entityDef.templateFormats.map((fmt) => (
                    <Button
                      key={fmt}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownloadTemplate(fmt)}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Template (.{fmt})
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Contextual defaults */}
            {(entityType === "parties" ||
              entityType === "party_balances" ||
              entityType === "khata_transactions" ||
              entityType === "other_documents") && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-border bg-card text-xs">
                {(entityType === "parties" ||
                  entityType === "party_balances" ||
                  entityType === "khata_transactions") && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">
                      Default Party Type (if Party_Type column omitted)
                    </Label>
                    <Select
                      value={importDefaultPartyType}
                      onValueChange={(v) => setImportDefaultPartyType(v as PartyType)}
                    >
                      <SelectTrigger className="h-9 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="customer">Customer</SelectItem>
                        <SelectItem value="supplier">Supplier</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {entityType === "other_documents" && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">
                      Default Voucher Type (if Doc_Type column omitted)
                    </Label>
                    <Select
                      value={importDefaultDocType}
                      onValueChange={(v) => setImportDefaultDocType(v as DocumentType)}
                    >
                      <SelectTrigger className="h-9 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {OTHER_DOC_TYPE_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}

            {/* Step 2: File Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleFileChosen(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "border-2 border-dashed rounded-2xl p-5 text-center transition-colors cursor-pointer",
                isDragging
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/50 hover:bg-muted/20"
              )}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.pdf,.csv,.json"
                className="hidden"
                aria-label="Upload bulk import file"
                onChange={(e) => {
                  void handleFileChosen(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {readingFile ? (
                <Loader2 className="w-7 h-7 text-primary mx-auto mb-2 animate-spin" />
              ) : (
                <FileUp className="w-7 h-7 text-primary mx-auto mb-2" />
              )}
              <p className="text-xs font-bold">
                {readingFile
                  ? `Reading & extracting ${selectedFileName || "file"}...`
                  : selectedFileName
                  ? `Selected: ${selectedFileName}`
                  : "Drop Excel (.xlsx/.xls), PDF (.pdf), CSV (.csv), or JSON (.json) here, or click to browse"}
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Extracts tables &amp; GST invoices from PDFs and matches columns from Excel, Tally, CSV, or Himgiri exports.
              </p>
            </div>

            {/* Step 3: Import Rules, Preview & Commit */}
            {parsedResult && previewSummary && (
              <div className="space-y-4">
                {/* Summary KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div className="p-2.5 rounded-xl border border-border bg-card">
                    <p className="text-[10px] text-muted-foreground">Parsed</p>
                    <p className="text-base font-black font-mono">{parsedResult.totalRows}</p>
                  </div>
                  <div className="p-2.5 rounded-xl border border-border bg-emerald-500/5">
                    <p className="text-[10px] text-emerald-700">To Create</p>
                    <p className="text-base font-black font-mono text-emerald-700">
                      {previewSummary.toCreate}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl border border-border bg-blue-500/5">
                    <p className="text-[10px] text-blue-700">To Update</p>
                    <p className="text-base font-black font-mono text-blue-700">
                      {previewSummary.toUpdate}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl border border-border bg-muted/30">
                    <p className="text-[10px] text-muted-foreground">To Skip</p>
                    <p className="text-base font-black font-mono">{previewSummary.toSkip}</p>
                  </div>
                  <div className="p-2.5 rounded-xl border border-border bg-destructive/5 col-span-2 sm:col-span-1">
                    <p className="text-[10px] text-destructive">Errors</p>
                    <p className="text-base font-black font-mono text-destructive">
                      {previewSummary.invalid}
                    </p>
                  </div>
                </div>

                {/* Import Options */}
                <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {entityType !== "party_balances" && entityType !== "khata_transactions" && (
                      <div>
                        <Label className="text-[11px] text-muted-foreground">
                          When Matching Existing Record Found
                        </Label>
                        <Select
                          value={duplicateMode}
                          onValueChange={(v) => setDuplicateMode(v as BulkDuplicateMode)}
                        >
                          <SelectTrigger className="h-9 text-xs mt-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="upsert">Update Existing &amp; Create New</SelectItem>
                            <SelectItem value="skip">Skip Existing &amp; Create New Only</SelectItem>
                            <SelectItem value="create_new">Always Create New Copy</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {(entityType === "party_balances" ||
                      entityType === "khata_transactions" ||
                      entityType === "sales_invoices" ||
                      entityType === "purchase_invoices" ||
                      entityType === "other_documents" ||
                      entityType === "full_backup") && (
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={autoCreateParties}
                          onCheckedChange={(v) => setAutoCreateParties(Boolean(v))}
                        />
                        <span>Auto-create missing Customers/Suppliers</span>
                      </label>
                    )}

                    {(entityType === "sales_invoices" ||
                      entityType === "purchase_invoices" ||
                      entityType === "other_documents" ||
                      entityType === "full_backup") && (
                      <>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <Checkbox
                            checked={autoCreateProducts}
                            onCheckedChange={(v) => setAutoCreateProducts(Boolean(v))}
                          />
                          <span>Auto-create missing Products</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <Checkbox
                            checked={adjustStockOnDocs}
                            onCheckedChange={(v) => setAdjustStockOnDocs(Boolean(v))}
                          />
                          <span>Adjust Product Stock on Invoice Import</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <Checkbox
                            checked={recordKhataOnDocs}
                            onCheckedChange={(v) => setRecordKhataOnDocs(Boolean(v))}
                          />
                          <span>Record Khata Ledger Entries for Dues</span>
                        </label>
                      </>
                    )}

                    {(entityType === "khata_transactions" || entityType === "full_backup") && (
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={skipDuplicateKhata}
                          onCheckedChange={(v) => setSkipDuplicateKhata(Boolean(v))}
                        />
                        <span>Skip Duplicate Khata Entries</span>
                      </label>
                    )}

                    <label className="flex items-center gap-2 cursor-pointer">
                      <Checkbox
                        checked={skipInvalidRows}
                        onCheckedChange={(v) => setSkipInvalidRows(Boolean(v))}
                      />
                      <span>Skip Invalid Rows &amp; Import Valid Ones</span>
                    </label>
                  </div>
                </div>

                {/* Validation Issues */}
                {combinedIssues.length > 0 && (
                  <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Validation Notes ({combinedIssues.length})
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => downloadImportErrorsCsv(combinedIssues, entityType)}
                      >
                        <Download className="w-3 h-3" />
                        Download Issues CSV
                      </Button>
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {combinedIssues.slice(0, 30).map((iss, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2 text-[11px]"
                        >
                          {iss.severity === "error" ? (
                            <XCircle className="w-3.5 h-3.5 text-destructive shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <span>
                            <strong>Row {iss.rowNumber}</strong>
                            {iss.identifier ? ` (${iss.identifier})` : ""}: {iss.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preview Table */}
                {renderPreviewTable()}

                {/* Progress Bar */}
                {importing && progress && (
                  <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                        Importing {progress.currentLabel || "..."}
                      </span>
                      <span className="font-mono font-bold">
                        {progress.processed} / {progress.total}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{
                          width: `${
                            progress.total > 0
                              ? Math.round((progress.processed / progress.total) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Result Summary */}
                {importSummary && (
                  <div className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 space-y-2 text-xs">
                    <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      Import Completed ({importSummary.totalProcessed} processed)
                    </div>
                    <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                      <span>Created: {importSummary.created}</span>
                      <span>Updated: {importSummary.updated}</span>
                      <span>Skipped: {importSummary.skipped}</span>
                      <span className={importSummary.failed > 0 ? "text-destructive font-bold" : ""}>
                        Failed: {importSummary.failed}
                      </span>
                    </div>
                    {importSummary.runtimeIssues.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() =>
                          downloadImportErrorsCsv(importSummary.runtimeIssues, entityType)
                        }
                      >
                        Download Failed Rows CSV
                      </Button>
                    )}
                  </div>
                )}

                {/* Commit Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={importing}
                    onClick={() => {
                      setRawImportFile(null);
                      setSelectedFileName("");
                      setImportSummary(null);
                    }}
                  >
                    Clear File
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      importing ||
                      parsedResult.totalRows === 0 ||
                      previewSummary.toCreate + previewSummary.toUpdate === 0 ||
                      (!skipInvalidRows && previewSummary.invalid > 0)
                    }
                    onClick={handleExecuteImport}
                  >
                    {importing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Importing...
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        Import {previewSummary.toCreate + previewSummary.toUpdate} Record(s)
                      </>
                    )}
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
