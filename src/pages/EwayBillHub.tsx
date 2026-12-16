import { useEffect, useMemo, useState } from "react";
import { useOrganization } from "@/hooks/useOrganization";
import {
  downloadEwayRecordsJson,
  ewayBillService,
} from "@/services/ewayBillService";
import {
  EWAY_TRANS_MODES,
  EWB_NUMBER_MAX_LENGTH,
  getTransModeLabel,
  getTransModeMeta,
  isTransDocMandatory,
  sanitizeEwbNumberInput,
  usesRoadVehicleNo,
  validateOptionalEwbNumber,
  validateTransportForMode,
} from "@/utils/ewayBillValidation";
import type { EwayBillRecord, EwayBillStatus, EwayTransMode } from "@/types/ewayBill";
import { EwayBillEditorModal } from "@/components/eway/EwayBillEditorModal";
import { EwayBillSlipModal } from "@/components/eway/EwayBillSlipModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import {
  ArrowUpDown,
  Ban,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Plus,
  Search,
  Truck,
} from "lucide-react";

export default function EwayBillHub() {
  const { orgId } = useOrganization();
  const [records, setRecords] = useState<EwayBillRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | EwayBillStatus>("all");

  const [editorOpen, setEditorOpen] = useState(false);
  const [slipRecord, setSlipRecord] = useState<EwayBillRecord | null>(null);

  const [partBTarget, setPartBTarget] = useState<EwayBillRecord | null>(null);
  const [partBEbn, setPartBEbn] = useState("");
  const [partBVehicle, setPartBVehicle] = useState("");
  const [partBMode, setPartBMode] = useState<EwayTransMode>("1");
  const [partBLr, setPartBLr] = useState("");
  const [partBDocDate, setPartBDocDate] = useState(new Date().toISOString().split("T")[0]);
  const [partBReason, setPartBReason] = useState("Due to Transshipment");

  const [extendTarget, setExtendTarget] = useState<EwayBillRecord | null>(null);
  const [extendKm, setExtendKm] = useState(150);
  const [extendReason, setExtendReason] = useState("Transit Delay / Natural Calamity");

  const [cancelTarget, setCancelTarget] = useState<EwayBillRecord | null>(null);
  const [cancelReason, setCancelReason] = useState("Order Cancelled");
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const load = () => {
    if (!orgId) return;
    setRecords(ewayBillService.getEwayBills(orgId));
  };

  useEffect(() => {
    load();
  }, [orgId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.ewayBillNo.toLowerCase().includes(q) ||
        r.docNo.toLowerCase().includes(q) ||
        r.toTrdName.toLowerCase().includes(q) ||
        (r.vehicleNo || "").toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, search]);

  const metrics = useMemo(() => {
    const active = records.filter((r) => r.status === "active").length;
    const partA = records.filter((r) => r.status === "part_a_only").length;
    const totalVal = records
      .filter((r) => r.status !== "cancelled")
      .reduce((acc, r) => acc + r.totInvValue, 0);
    return { total: records.length, active, partA, totalVal };
  }, [records]);

  const handleBulkExport = () => {
    const exportList = filtered.filter((r) => r.status !== "cancelled");
    try {
      const count = downloadEwayRecordsJson(exportList);
      if (count > 0) {
        toast.success(
          `Exported ${count} bill(s) to NIC JSON (v1.0.0421). Upload at ewaybillgst.gov.in → Generate Bulk.`
        );
      } else {
        toast.info("No active/draft e-Way Bills available to export.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export NIC JSON");
    }
  };

  const handleSavePartB = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !partBTarget) return;
    const ebnErr = validateOptionalEwbNumber(partBEbn);
    if (ebnErr) {
      toast.error(ebnErr);
      return;
    }
    const effectiveDocDate = partBDocDate.trim() || partBTarget.docDate;
    const modeErr = validateTransportForMode({
      transMode: partBMode,
      transDocNo: partBLr,
      transDocDate: effectiveDocDate,
    });
    if (modeErr) {
      toast.error(modeErr);
      return;
    }
    try {
      await ewayBillService.updatePartB(orgId, partBTarget.id, {
        ewayBillNo: partBEbn,
        vehicleNo: partBVehicle,
        fromPlace: partBTarget.fromPlace,
        fromState: partBTarget.fromStateCode,
        transMode: partBMode,
        transDocNo: partBLr,
        transDocDate: effectiveDocDate,
        reasonCode: partBReason,
      });
      toast.success("Updated Part-B / Portal EBN");
      setPartBTarget(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Part-B");
    }
  };

  const handleExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !extendTarget) return;
    await ewayBillService.extendValidity(orgId, extendTarget.id, extendKm, extendReason);
    toast.success("e-Way Bill validity extended");
    setExtendTarget(null);
    load();
  };

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !cancelTarget) return;
    await ewayBillService.cancelEwayBill(orgId, cancelTarget.id, cancelReason);
    toast.success("e-Way Bill marked cancelled");
    setCancelTarget(null);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary" />
            GST e-Way Billing Hub
          </h1>
          <p className="text-xs text-muted-foreground">
            Create Part-A/Part-B bills, print Form GST EWB-01 slips, and export free NIC Bulk JSON.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setBulkModalOpen(true)}>
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Export Excel / CSV
          </Button>
          <Button variant="outline" size="sm" onClick={handleBulkExport}>
            <Download className="w-3.5 h-3.5 text-primary" />
            Bulk NIC JSON
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href="https://ewaybillgst.gov.in/BillGeneration/BulkUploadEwayBill.aspx" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="w-3.5 h-3.5" />
              NIC Portal
            </a>
          </Button>
          <Button size="sm" onClick={() => setEditorOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            New e-Way Bill
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] text-muted-foreground">Total e-Way Bills</CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0">
            <p className="text-lg sm:text-2xl font-black font-mono">{metrics.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] text-muted-foreground">Active (Part-A + B)</CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0">
            <p className="text-lg sm:text-2xl font-black font-mono text-emerald-600">{metrics.active}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] text-muted-foreground">Awaiting Vehicle (Part-A)</CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0">
            <p className="text-lg sm:text-2xl font-black font-mono text-amber-600">{metrics.partA}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 sm:p-4 pb-1">
            <CardTitle className="text-[11px] text-muted-foreground">Consignment Value</CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-0">
            <p className="text-lg sm:text-2xl font-black font-mono truncate">{formatINR(metrics.totalVal)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as "all" | EwayBillStatus)}>
          <TabsList className="w-full sm:w-auto justify-start overflow-x-auto no-scrollbar h-auto flex-nowrap">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="active">Active</TabsTrigger>
            <TabsTrigger value="part_a_only">Part-A Only</TabsTrigger>
            <TabsTrigger value="expired">Expired</TabsTrigger>
            <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
          <Input
            className="pl-9 h-9 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search EBN, Doc #, party, vehicle..."
          />
        </div>
      </div>

      {/* List */}
      <Card>
        <CardContent className="pt-5">
          {filtered.length === 0 ? (
            <div className="text-center py-10 space-y-2">
              <p className="text-xs text-muted-foreground">
                No e-Way Bills recorded yet. Click "New e-Way Bill" to generate from any invoice.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="space-y-3 sm:hidden">
                {filtered.map((r) => (
                  <div key={r.id} className="p-3.5 rounded-xl border border-border bg-muted/20 text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono font-black text-sm truncate">{r.ewayBillNo}</p>
                        <p className="font-semibold truncate">{r.toTrdName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          Doc #{r.docNo} • {getTransModeLabel(r.transMode)} •{" "}
                          {r.vehicleNo || r.transDocNo || "Pending Part-B"}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-black">{formatINR(r.totInvValue)}</p>
                        <Badge variant="outline" className="capitalize text-[10px]">
                          {r.status.replace(/_/g, " ")}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border/60">
                      <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => setSlipRecord(r)}>
                        <Eye className="w-3 h-3" />
                        Slip / Print
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => {
                          try {
                            downloadEwayRecordsJson([r]);
                            toast.success("Downloaded NIC JSON");
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : "Failed to export NIC JSON");
                          }
                        }}
                      >
                        <Download className="w-3 h-3" />
                        JSON
                      </Button>
                      {r.status !== "cancelled" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => {
                            setPartBTarget(r);
                            setPartBEbn(r.isPortalVerified ? r.ewayBillNo : "");
                            setPartBVehicle(r.vehicleNo || "");
                            setPartBMode(r.transMode);
                            setPartBLr(r.transDocNo || "");
                            setPartBDocDate(r.transDocDate || r.docDate);
                          }}
                        >
                          <Truck className="w-3 h-3" />
                          EBN / Vehicle
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2.5">EWB / Draft #</th>
                      <th className="px-3 py-2.5">Doc #</th>
                      <th className="px-3 py-2.5">Consignee</th>
                      <th className="px-3 py-2.5">Vehicle / Mode</th>
                      <th className="px-3 py-2.5">Valid Upto</th>
                      <th className="px-3 py-2.5 text-right">Value</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((r) => (
                      <tr key={r.id} className="hover:bg-muted/30">
                        <td className="px-3 py-2.5 font-mono font-bold">
                          {r.ewayBillNo}
                          {!r.isPortalVerified && (
                            <span className="block text-[10px] font-sans font-normal text-amber-600">
                              Export JSON to Portal
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {r.docNo}
                          <span className="block text-[10px] text-muted-foreground">{r.docDate}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold">{r.toTrdName}</p>
                          <p className="text-[10px] font-mono text-muted-foreground">
                            {r.toGstin} • PIN {r.toPincode}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {r.vehicleNo || (r.transDocNo ? `Doc: ${r.transDocNo}` : "Pending Part-B")}
                          <span className="block text-[10px] text-muted-foreground">
                            {getTransModeLabel(r.transMode)} • {r.transDistance} km
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-[11px]">
                          {new Date(r.validUpto).toLocaleDateString("en-IN")}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold">
                          {formatINR(r.totInvValue)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge variant="outline" className="capitalize">
                            {r.status.replace(/_/g, " ")}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right space-x-1 whitespace-nowrap">
                          <Button size="sm" variant="ghost" onClick={() => setSlipRecord(r)} title="View & Print Slip">
                            <Eye className="w-3.5 h-3.5 text-primary" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Download NIC JSON"
                            onClick={() => {
                              try {
                                downloadEwayRecordsJson([r]);
                                toast.success("Downloaded NIC JSON");
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Failed to export NIC JSON");
                              }
                            }}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </Button>
                          {r.status !== "cancelled" && (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Update Part-B / Enter EBN"
                                onClick={() => {
                                  setPartBTarget(r);
                                  setPartBEbn(r.isPortalVerified ? r.ewayBillNo : "");
                                  setPartBVehicle(r.vehicleNo || "");
                                  setPartBMode(r.transMode);
                                  setPartBLr(r.transDocNo || "");
                                  setPartBDocDate(r.transDocDate || r.docDate);
                                }}
                              >
                                <Truck className="w-3.5 h-3.5 text-primary" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Extend Validity"
                                onClick={() => setExtendTarget(r)}
                              >
                                <Clock className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Cancel"
                                onClick={() => setCancelTarget(r)}
                              >
                                <Ban className="w-3.5 h-3.5 text-destructive" />
                              </Button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <EwayBillEditorModal open={editorOpen} onOpenChange={setEditorOpen} onSaved={load} />
      <EwayBillSlipModal
        open={Boolean(slipRecord)}
        onOpenChange={(o) => !o && setSlipRecord(null)}
        ewayBill={slipRecord}
      />

      {/* Part-B / Portal EBN Update */}
      <Dialog open={Boolean(partBTarget)} onOpenChange={(o) => !o && setPartBTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Part-B Vehicle / Portal EBN</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSavePartB} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Official EBN (12 or 14-digit, from ewaybillgst.gov.in)</Label>
              <Input
                value={partBEbn}
                maxLength={EWB_NUMBER_MAX_LENGTH}
                onChange={(e) => setPartBEbn(sanitizeEwbNumberInput(e.target.value))}
                placeholder="Paste 12 or 14-digit EBN"
                className="font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>
                  Vehicle Number {usesRoadVehicleNo(partBMode) ? "*" : "(Optional)"}
                </Label>
                <Input
                  required={usesRoadVehicleNo(partBMode)}
                  value={partBVehicle}
                  onChange={(e) => setPartBVehicle(e.target.value.toUpperCase())}
                  placeholder={usesRoadVehicleNo(partBMode) ? "UP16AB1234" : "Optional for non-road"}
                />
              </div>
              <div className="space-y-1">
                <Label>Transport Mode</Label>
                <Select value={partBMode} onValueChange={(v) => setPartBMode(v as EwayTransMode)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EWAY_TRANS_MODES.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>
                  {getTransModeMeta(partBMode).docLabel}
                  {isTransDocMandatory(partBMode) && <span className="text-destructive"> *</span>}
                </Label>
                <Input
                  value={partBLr}
                  onChange={(e) => setPartBLr(e.target.value)}
                  placeholder={getTransModeMeta(partBMode).docPlaceholder}
                  required={isTransDocMandatory(partBMode)}
                />
                {isTransDocMandatory(partBMode) && (
                  <p className="text-[10px] text-amber-600">
                    Mandatory under Rule 138(2A) for Metro Rail.
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label>
                  Transport Doc Date
                  {isTransDocMandatory(partBMode) && <span className="text-destructive"> *</span>}
                </Label>
                <Input
                  type="date"
                  value={partBDocDate}
                  onChange={(e) => setPartBDocDate(e.target.value)}
                  required={isTransDocMandatory(partBMode)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Update Reason</Label>
              <Input value={partBReason} onChange={(e) => setPartBReason(e.target.value)} />
            </div>
            <Button type="submit" className="w-full">Save Part-B Update</Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Extend Validity */}
      <Dialog open={Boolean(extendTarget)} onOpenChange={(o) => !o && setExtendTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Extend e-Way Bill Validity</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleExtend} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Remaining Distance (km)</Label>
              <Input
                type="number"
                min={1}
                required
                value={extendKm}
                onChange={(e) => setExtendKm(Number(e.target.value || 1))}
              />
            </div>
            <div className="space-y-1">
              <Label>Reason</Label>
              <Input required value={extendReason} onChange={(e) => setExtendReason(e.target.value)} />
            </div>
            <Button type="submit" className="w-full">Extend Validity</Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cancel */}
      <Dialog open={Boolean(cancelTarget)} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel e-Way Bill</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCancel} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Cancellation Reason</Label>
              <Input required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </div>
            <Button type="submit" variant="destructive" className="w-full">
              Confirm Cancellation
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType="eway_bills"
        allowedEntities={["eway_bills"]}
      />
    </div>
  );
}
