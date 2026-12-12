import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { documentsService } from "@/services/documentsService";
import type { BusinessDocument } from "@/types/documents";
import {
  buildGstReportData,
  exportGstReport,
  GST_REPORT_CATALOG,
  type GstExportFormat,
  type GstReportScope,
  type GstReportType,
} from "@/utils/gstReports";
import { formatINR, cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowUpRight,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Layers,
  Table2,
} from "lucide-react";

export type PeriodPresetId = "this_month" | "last_month" | "this_quarter" | "this_fy" | "all" | "custom";

export function computePeriodPresetDates(preset: PeriodPresetId): { fromDate: string; toDate: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-indexed

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  switch (preset) {
    case "this_month":
      return {
        fromDate: fmt(new Date(y, m, 1)),
        toDate: fmt(new Date(y, m + 1, 0)),
      };
    case "last_month":
      return {
        fromDate: fmt(new Date(y, m - 1, 1)),
        toDate: fmt(new Date(y, m, 0)),
      };
    case "this_quarter": {
      const qStartMonth = Math.floor(m / 3) * 3;
      return {
        fromDate: fmt(new Date(y, qStartMonth, 1)),
        toDate: fmt(new Date(y, qStartMonth + 3, 0)),
      };
    }
    case "this_fy": {
      const fyStartYear = m >= 3 ? y : y - 1;
      return {
        fromDate: `${fyStartYear}-04-01`,
        toDate: `${fyStartYear + 1}-03-31`,
      };
    }
    case "all":
    default:
      return { fromDate: "", toDate: "" };
  }
}

const FORMAT_META: Record<
  GstExportFormat,
  { label: string; icon: typeof FileSpreadsheet; variant?: "default" | "outline" }
> = {
  xlsx: { label: "Excel (.xlsx)", icon: FileSpreadsheet, variant: "default" },
  csv: { label: "CSV (.csv)", icon: Table2, variant: "outline" },
  json: { label: "JSON (.json)", icon: FileCode2, variant: "outline" },
  pdf: { label: "PDF (.pdf)", icon: FileText, variant: "outline" },
};

interface GstExportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultReportType?: GstReportType;
  defaultScope?: GstReportScope;
  documents?: BusinessDocument[];
}

export function GstExportModal({
  open,
  onOpenChange,
  defaultReportType = "gstr1",
  defaultScope,
  documents,
}: GstExportModalProps) {
  const navigate = useNavigate();
  const { org, orgId } = useOrganization();
  const [loadedDocs, setLoadedDocs] = useState<BusinessDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  const [reportType, setReportType] = useState<GstReportType>(defaultReportType);
  const [periodPreset, setPeriodPreset] = useState<PeriodPresetId>("this_month");
  const [fromDate, setFromDate] = useState(() => computePeriodPresetDates("this_month").fromDate);
  const [toDate, setToDate] = useState(() => computePeriodPresetDates("this_month").toDate);
  const [scope, setScope] = useState<GstReportScope>(defaultScope || "outward");
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [includeDrafts, setIncludeDrafts] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReportType(defaultReportType);
    const def = GST_REPORT_CATALOG.find((r) => r.id === defaultReportType);
    setScope(defaultScope || def?.defaultScope || "all");
  }, [open, defaultReportType, defaultScope]);

  useEffect(() => {
    if (!open || !orgId) return;
    setLoadingDocs(true);
    documentsService
      .listDocuments(orgId)
      .then(setLoadedDocs)
      .catch(() => {
        if (documents) setLoadedDocs(documents);
      })
      .finally(() => setLoadingDocs(false));
  }, [open, orgId, documents]);

  const effectiveDocs = loadedDocs.length > 0 ? loadedDocs : documents || [];
  const activeDef = GST_REPORT_CATALOG.find((r) => r.id === reportType) || GST_REPORT_CATALOG[0];

  const handleSelectReport = (id: GstReportType) => {
    setReportType(id);
    const def = GST_REPORT_CATALOG.find((r) => r.id === id);
    if (def?.defaultScope) {
      setScope(def.defaultScope);
    }
  };

  const handlePreset = (preset: PeriodPresetId) => {
    setPeriodPreset(preset);
    if (preset !== "custom") {
      const range = computePeriodPresetDates(preset);
      setFromDate(range.fromDate);
      setToDate(range.toDate);
    }
  };

  const sellerInfo = useMemo(
    () => ({
      gstin: org?.gstin,
      name: org?.name,
      legalName: org?.legal_name,
      address: org?.address,
      stateCode: org?.state_code,
      pincode: org?.pincode,
    }),
    [org]
  );

  const reportData = useMemo(
    () =>
      buildGstReportData(reportType, effectiveDocs, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        includeCancelled,
        includeDrafts,
        scope,
        seller: sellerInfo,
      }),
    [reportType, effectiveDocs, fromDate, toDate, includeCancelled, includeDrafts, scope, sellerInfo]
  );

  const handleExport = (format: GstExportFormat) => {
    try {
      const res = exportGstReport(reportType, format, effectiveDocs, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        includeCancelled,
        includeDrafts,
        scope,
        seller: sellerInfo,
      });
      toast.success(
        `Exported ${res.filename} (${res.docCount} doc${res.docCount === 1 ? "" : "s"}, ${res.sheetCount} section${res.sheetCount === 1 ? "" : "s"})`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export GST report");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
                <Layers className="w-5 h-5 text-primary" />
                Multi-Type GST Report Exporter
              </DialogTitle>
              <DialogDescription>
                Choose a GST return or analytical register, filter the filing period, and download in Excel, CSV, JSON, or PDF.
              </DialogDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-xs text-primary shrink-0"
              onClick={() => {
                onOpenChange(false);
                navigate(`/gst-reports?type=${reportType}`);
              }}
            >
              Full Reports Center
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          {/* Report Type Grid */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">1. Select GST Report Type</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {GST_REPORT_CATALOG.map((item) => {
                const selected = item.id === reportType;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectReport(item.id)}
                    className={cn(
                      "text-left p-2.5 rounded-xl border transition-all text-xs space-y-1",
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/40"
                        : "border-border hover:bg-muted/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-bold truncate">{item.shortTitle}</span>
                      <Badge variant={selected ? "default" : "outline"} className="text-[9px] capitalize px-1.5 py-0">
                        {item.category}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground line-clamp-2 leading-snug">
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Period & Filters */}
          <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-semibold">2. Filing Period &amp; Filters</Label>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: "this_month", label: "This Month" },
                    { id: "last_month", label: "Last Month" },
                    { id: "this_quarter", label: "Quarter" },
                    { id: "this_fy", label: "This FY" },
                    { id: "all", label: "All Time" },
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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
              {activeDef.supportsScope ? (
                <div>
                  <Label className="text-[11px] text-muted-foreground">Supply Scope</Label>
                  <Select value={scope} onValueChange={(v) => setScope(v as GstReportScope)}>
                    <SelectTrigger className="h-9 text-xs mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="outward">Outward (Sales &amp; Returns)</SelectItem>
                      <SelectItem value="inward">Inward (Purchases &amp; Debit Notes)</SelectItem>
                      <SelectItem value="all">All (Outward + Inward)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="flex items-end pb-1 text-[11px] text-muted-foreground">
                  Scope: <span className="font-semibold text-foreground ml-1 capitalize">{activeDef.defaultScope || "all"}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <Checkbox
                  checked={includeCancelled}
                  onCheckedChange={(v) => setIncludeCancelled(Boolean(v))}
                />
                <span>Include Cancelled</span>
              </label>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <Checkbox
                  checked={includeDrafts}
                  onCheckedChange={(v) => setIncludeDrafts(Boolean(v))}
                />
                <span>Include Drafts</span>
              </label>
            </div>
          </div>

          {/* Live KPI Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                3. Live Summary — {reportData.title}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {loadingDocs ? "Refreshing documents..." : `${reportData.sheets.length} sheet(s) • ${reportData.periodLabel}`}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {reportData.summary.map((item) => (
                <div
                  key={item.label}
                  className="p-2.5 rounded-xl border border-border bg-card text-xs"
                >
                  <p className="text-[10px] text-muted-foreground truncate">{item.label}</p>
                  <p className="font-mono font-black text-sm mt-0.5 truncate">
                    {item.isCurrency ? formatINR(Number(item.value || 0)) : item.value}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Format Export Actions */}
          <div className="pt-2 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              GSTIN: <span className="font-mono font-semibold text-foreground">{reportData.sellerGstin}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {activeDef.supportedFormats.map((fmt) => {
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
                    {meta.label}
                  </Button>
                );
              })}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
