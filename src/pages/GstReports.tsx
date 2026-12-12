import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
import {
  computePeriodPresetDates,
  type PeriodPresetId,
} from "@/components/reports/GstExportModal";
import { formatINR, cn } from "@/lib/utils";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Layers,
  PackageCheck,
  Table2,
} from "lucide-react";

const FORMAT_BUTTONS: Record<
  GstExportFormat,
  { label: string; icon: typeof FileSpreadsheet; variant?: "default" | "outline" }
> = {
  xlsx: { label: "Excel (.xlsx)", icon: FileSpreadsheet, variant: "default" },
  csv: { label: "CSV (.csv)", icon: Table2, variant: "outline" },
  json: { label: "JSON (.json)", icon: FileCode2, variant: "outline" },
  pdf: { label: "PDF (.pdf)", icon: FileText, variant: "outline" },
};

const NUMERIC_VALUE_COLS = new Set([
  "Taxable_Value",
  "Taxable",
  "CGST",
  "SGST",
  "IGST",
  "Total_Tax",
  "Total_ITC",
  "ITC_Reversal",
  "Grand_Total",
  "Invoice_Value",
  "Note_Value",
  "Total_Value",
  "Gross_Value",
  "Paid",
  "Balance_Due",
]);

export default function GstReports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { org, orgId } = useOrganization();
  const [docs, setDocs] = useState<BusinessDocument[]>([]);
  const [loading, setLoading] = useState(false);

  const initialTypeParam = searchParams.get("type") as GstReportType | null;
  const validInitialType =
    initialTypeParam && GST_REPORT_CATALOG.some((r) => r.id === initialTypeParam)
      ? initialTypeParam
      : "gstr1";

  const [reportType, setReportType] = useState<GstReportType>(validInitialType);
  const [periodPreset, setPeriodPreset] = useState<PeriodPresetId>("this_month");
  const [fromDate, setFromDate] = useState(() => computePeriodPresetDates("this_month").fromDate);
  const [toDate, setToDate] = useState(() => computePeriodPresetDates("this_month").toDate);
  const [scope, setScope] = useState<GstReportScope>(
    () => GST_REPORT_CATALOG.find((r) => r.id === validInitialType)?.defaultScope || "outward"
  );
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [activeSheetName, setActiveSheetName] = useState<string>("");

  const load = () => {
    if (!orgId) return;
    setLoading(true);
    documentsService
      .listDocuments(orgId)
      .then(setDocs)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_document_changed", load);
    return () => window.removeEventListener("himgiri_document_changed", load);
  }, [orgId]);

  const activeDef = GST_REPORT_CATALOG.find((r) => r.id === reportType) || GST_REPORT_CATALOG[0];

  const handleSelectReportType = (nextType: GstReportType) => {
    setReportType(nextType);
    const def = GST_REPORT_CATALOG.find((r) => r.id === nextType);
    if (def?.defaultScope) setScope(def.defaultScope);
    setSearchParams(nextType === "gstr1" ? {} : { type: nextType }, { replace: true });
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
      buildGstReportData(reportType, docs, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        includeCancelled,
        includeDrafts,
        scope,
        seller: sellerInfo,
      }),
    [reportType, docs, fromDate, toDate, includeCancelled, includeDrafts, scope, sellerInfo]
  );

  useEffect(() => {
    if (reportData.sheets.length > 0) {
      const stillExists = reportData.sheets.some((s) => s.name === activeSheetName);
      if (!stillExists) {
        setActiveSheetName(reportData.sheets[0].name);
      }
    }
  }, [reportData.sheets, activeSheetName]);

  const currentSheet =
    reportData.sheets.find((s) => s.name === activeSheetName) || reportData.sheets[0];
  const sheetHeaders =
    currentSheet && currentSheet.rows.length > 0 ? Object.keys(currentSheet.rows[0]) : [];

  const handleExport = (targetType: GstReportType, format: GstExportFormat) => {
    try {
      const res = exportGstReport(targetType, format, docs, {
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        includeCancelled,
        includeDrafts,
        scope,
        seller: sellerInfo,
      });
      toast.success(
        `Downloaded ${res.filename} (${res.docCount} doc${res.docCount === 1 ? "" : "s"}, ${res.sheetCount} section${res.sheetCount === 1 ? "" : "s"})`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export GST report");
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Layers className="w-5 h-5 text-primary" />
            GST Reports &amp; Tax Filing Center
          </h1>
          <p className="text-xs text-muted-foreground">
            Export GSTR-1, GSTR-2/ITC, GSTR-3B, HSN, Rate Slabs, Party GST &amp; CA Packs in Excel, CSV, JSON or PDF.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => handleExport("all_in_one", "xlsx")}
          className="shrink-0"
        >
          <PackageCheck className="w-4 h-4" />
          Download CA Full Pack (.xlsx)
        </Button>
      </div>

      {/* Report Selector Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {GST_REPORT_CATALOG.map((item) => {
          const selected = item.id === reportType;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectReportType(item.id)}
              className={cn(
                "text-left p-3 rounded-xl border transition-all space-y-1.5 bg-card",
                selected
                  ? "border-primary bg-primary/5 ring-1 ring-primary/40 shadow-elevation-1"
                  : "border-border hover:bg-muted/40"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black truncate">{item.title}</span>
                <Badge
                  variant={selected ? "default" : "outline"}
                  className="text-[10px] capitalize shrink-0"
                >
                  {item.category}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">
                {item.description}
              </p>
              <div className="flex flex-wrap gap-1 pt-0.5">
                {item.supportedFormats.map((f) => (
                  <span
                    key={f}
                    className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filters & Export Toolbar */}
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold mr-1">Filing Period:</span>
                {(
                  [
                    { id: "this_month", label: "This Month" },
                    { id: "last_month", label: "Last Month" },
                    { id: "this_quarter", label: "This Quarter" },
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

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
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

                {activeDef.supportsScope && (
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Supply Scope</Label>
                    <Select value={scope} onValueChange={(v) => setScope(v as GstReportScope)}>
                      <SelectTrigger className="h-9 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="outward">Outward (Sales)</SelectItem>
                        <SelectItem value="inward">Inward (Purchases)</SelectItem>
                        <SelectItem value="all">All (Outward + Inward)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="flex flex-col justify-end gap-1.5 pb-1">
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
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 lg:pt-0">
              {activeDef.supportedFormats.map((fmt) => {
                const meta = FORMAT_BUTTONS[fmt];
                const Icon = meta.icon;
                return (
                  <Button
                    key={fmt}
                    type="button"
                    size="sm"
                    variant={meta.variant || "outline"}
                    onClick={() => handleExport(reportType, fmt)}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {meta.label}
                  </Button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {reportData.summary.map((item) => (
          <Card key={item.label}>
            <CardHeader className="p-3 sm:p-4 pb-1">
              <CardTitle className="text-[11px] text-muted-foreground truncate">
                {item.label}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-3 sm:p-4 pt-0">
              <p className="text-base sm:text-xl font-black font-mono truncate">
                {item.isCurrency ? formatINR(Number(item.value || 0)) : item.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Multi-Sheet Live Preview */}
      <Card>
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">{reportData.title}</CardTitle>
              <p className="text-[11px] text-muted-foreground">
                GSTIN: <span className="font-mono">{reportData.sellerGstin}</span> • Period:{" "}
                {reportData.periodLabel} {loading ? "• Refreshing..." : ""}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleExport(reportType, activeDef.supportedFormats[0])}
            >
              <Download className="w-3.5 h-3.5" />
              Quick Export ({activeDef.supportedFormats[0].toUpperCase()})
            </Button>
          </div>

          {reportData.sheets.length > 1 && (
            <Tabs value={currentSheet?.name || ""} onValueChange={setActiveSheetName}>
              <TabsList className="w-full justify-start overflow-x-auto no-scrollbar h-auto flex-nowrap sm:flex-wrap">
                {reportData.sheets.map((s) => (
                  <TabsTrigger key={s.name} value={s.name} className="shrink-0 text-xs">
                    {s.name.replace(/_/g, " ")} ({s.rows.length})
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
        </CardHeader>

        <CardContent>
          {!currentSheet || currentSheet.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground py-10 text-center">
              No records in this section for {reportData.periodLabel}. Try expanding the date range or switching tabs.
            </p>
          ) : (
            <>
              {/* Mobile View */}
              <div className="space-y-2.5 sm:hidden">
                {currentSheet.rows.slice(0, 50).map((row, rIdx) => (
                  <div
                    key={rIdx}
                    className="p-3 rounded-xl border border-border bg-muted/20 text-xs space-y-1.5"
                  >
                    {sheetHeaders.map((h) => {
                      const val = row[h];
                      const formatted =
                        typeof val === "number" && NUMERIC_VALUE_COLS.has(h)
                          ? formatINR(val)
                          : String(val ?? "");
                      return (
                        <div key={h} className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-muted-foreground">
                            {h.replace(/_/g, " ")}
                          </span>
                          <span className="font-mono font-semibold text-right truncate max-w-[60%]">
                            {formatted}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      {sheetHeaders.map((h) => (
                        <th
                          key={h}
                          className={cn(
                            "px-3 py-2.5 whitespace-nowrap",
                            NUMERIC_VALUE_COLS.has(h) ? "text-right" : "text-left"
                          )}
                        >
                          {h.replace(/_/g, " ")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {currentSheet.rows.slice(0, 200).map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-muted/30">
                        {sheetHeaders.map((h) => {
                          const val = row[h];
                          const isMoney = typeof val === "number" && NUMERIC_VALUE_COLS.has(h);
                          const isNum = typeof val === "number";
                          return (
                            <td
                              key={h}
                              className={cn(
                                "px-3 py-2 whitespace-nowrap",
                                isMoney || isNum ? "font-mono" : "",
                                isMoney ? "text-right font-semibold" : ""
                              )}
                            >
                              {isMoney ? formatINR(val) : String(val ?? "")}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {currentSheet.rows.length > 200 && (
                  <p className="text-[11px] text-muted-foreground pt-2">
                    Showing first 200 of {currentSheet.rows.length} rows in preview. Export to download all rows.
                  </p>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
