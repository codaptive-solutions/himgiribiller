import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { useAuth } from "@/contexts/AuthContext";
import { inwardRequestsService } from "@/services/inwardRequestsService";
import { PRODUCT_ITEM_KIND_LABELS } from "@/services/productsService";
import { CreateInwardRequestModal } from "@/components/inward/CreateInwardRequestModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import type {
  InwardRequestDestination,
  InwardRequestLineItem,
  InwardRequestRecord,
} from "@/types/inwardRequests";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogFooter,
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
import { toast } from "sonner";
import {
  ArrowUpDown,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  PackagePlus,
  Search,
  Trash2,
  Warehouse,
  XCircle,
} from "lucide-react";

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-700 border-amber-500/30",
  approved: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30",
  partial: "bg-blue-500/10 text-blue-700 border-blue-500/30",
  rejected: "bg-destructive/10 text-destructive border-destructive/30",
};

const SOURCE_LABEL: Record<string, string> = {
  purchase_invoice: "Purchase Invoice",
  manual_inward: "Component / Warehouse",
  non_ladder_inward: "Non-Ladder / General",
};

export default function InwardRequests() {
  const { orgId, isPrimarySeller } = useOrganization();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile } = useAuth();

  const [requests, setRequests] = useState<InwardRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"all" | "pending" | "completed" | "rejected">("all");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const [reviewReq, setReviewReq] = useState<InwardRequestRecord | null>(null);
  const [reviewLines, setReviewLines] = useState<InwardRequestLineItem[]>([]);
  const [reviewDestination, setReviewDestination] =
    useState<InwardRequestDestination>("biller_local");
  const [rejectReason, setRejectReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<InwardRequestRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const load = () => {
    if (!orgId) return;
    setLoading(true);
    inwardRequestsService
      .list(orgId)
      .then(setRequests)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_inward_changed", load);
    return () => window.removeEventListener("himgiri_inward_changed", load);
  }, [orgId]);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const counts = useMemo(() => {
    return {
      all: requests.length,
      pending: requests.filter((r) => r.status === "pending").length,
      completed: requests.filter((r) => r.status === "approved" || r.status === "partial").length,
      rejected: requests.filter((r) => r.status === "rejected").length,
    };
  }, [requests]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests
      .filter((r) => {
        if (tab === "pending") return r.status === "pending";
        if (tab === "completed") return r.status === "approved" || r.status === "partial";
        if (tab === "rejected") return r.status === "rejected";
        return true;
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.request_number.toLowerCase().includes(q) ||
          (r.document_number || "").toLowerCase().includes(q) ||
          (r.supplier_name || "").toLowerCase().includes(q) ||
          r.items.some((it) => it.productName.toLowerCase().includes(q))
        );
      });
  }, [requests, tab, search]);

  const openReviewModal = (req: InwardRequestRecord) => {
    setReviewReq(req);
    setReviewLines(
      req.items.map((it) => ({
        ...it,
        approvedQty: it.approvedQty ?? it.requestedQty,
        damagedQty: it.damagedQty ?? 0,
      }))
    );
    setReviewDestination(req.destination);
    setRejectReason("");
  };

  const handleApprove = async () => {
    if (!orgId || !reviewReq) return;
    setSubmitting(true);
    try {
      const updated = await inwardRequestsService.approveRequest({
        orgId,
        request: reviewReq,
        lineDecisions: reviewLines,
        destinationOverride: reviewDestination,
        userId: user?.id,
        reviewerName: profile?.full_name || user?.email || "Admin",
      });
      toast.success(
        `Inward #${updated.request_number} marked ${updated.status.toUpperCase()}${
          updated.stockflow_synced ? " & synced to StockFlow" : ""
        }`
      );
      setReviewReq(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!orgId || !reviewReq) return;
    setSubmitting(true);
    try {
      await inwardRequestsService.rejectRequest({
        orgId,
        request: reviewReq,
        reason: rejectReason.trim() || "Declined by store verification",
        userId: user?.id,
        reviewerName: profile?.full_name || user?.email || "Admin",
      });
      toast.success(`Inward #${reviewReq.request_number} rejected (no stock added)`);
      setReviewReq(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rejection failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!orgId || !deleteTarget) return;
    setDeleting(true);
    try {
      await inwardRequestsService.deleteRequest(orgId, deleteTarget.id);
      toast.success(`Deleted ${deleteTarget.request_number}`);
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete inward request");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-primary" />
            Inventory Inward Requests
          </h1>
          <p className="text-xs text-muted-foreground">
            Verify received components, raw materials, and non-ladder items before updating StockFlow
            warehouse &amp; Biller stock.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setBulkModalOpen(true)}>
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Bulk Export
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <PackagePlus className="w-3.5 h-3.5" />
            New Inward Request
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground font-medium">Pending QC</p>
            <p className="text-2xl font-black text-amber-600 mt-0.5">{counts.pending}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground font-medium">Approved / Partial</p>
            <p className="text-2xl font-black text-emerald-600 mt-0.5">{counts.completed}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground font-medium">StockFlow Synced</p>
            <p className="text-2xl font-black text-primary mt-0.5">
              {requests.filter((r) => r.stockflow_synced).length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground font-medium">Rejected</p>
            <p className="text-2xl font-black text-muted-foreground mt-0.5">{counts.rejected}</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="w-full sm:w-auto">
          <TabsList className="w-full sm:w-auto justify-start overflow-x-auto no-scrollbar h-auto">
            <TabsTrigger value="all" className="shrink-0">All ({counts.all})</TabsTrigger>
            <TabsTrigger value="pending" className="shrink-0">Pending ({counts.pending})</TabsTrigger>
            <TabsTrigger value="completed" className="shrink-0">Approved ({counts.completed})</TabsTrigger>
            <TabsTrigger value="rejected" className="shrink-0">Rejected ({counts.rejected})</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            className="pl-8 h-9 text-xs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search request #, bill #, supplier, item..."
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Inward Verification Queue ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              Loading inward requests...
            </p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              No inward requests yet. Saving a Purchase Invoice or clicking &quot;New Inward
              Request&quot; creates one for verification.
            </p>
          ) : (
            filtered.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl border border-border bg-card hover:bg-muted/20 transition-colors space-y-2.5"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-sm">{req.request_number}</span>
                      <Badge
                        variant="outline"
                        className={`capitalize text-[10px] ${STATUS_BADGE[req.status] || ""}`}
                      >
                        {req.status}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {SOURCE_LABEL[req.source_type] || req.source_type}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] gap-1">
                        <Warehouse className="w-3 h-3" />
                        {req.destination === "stockflow_warehouse"
                          ? "StockFlow + Biller"
                          : "Biller Local"}
                      </Badge>
                      {req.stockflow_synced && (
                        <Badge variant="default" className="text-[10px] gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          StockFlow Posted
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs font-medium">
                      {req.supplier_name ? `Supplier: ${req.supplier_name}` : "Internal Inward"}
                      {req.document_number ? ` • Ref Bill #${req.document_number}` : ""}
                      {" • "}
                      <span className="text-muted-foreground">
                        {new Date(req.created_at).toLocaleDateString("en-IN")}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {req.status === "pending" ? (
                      <Button size="sm" onClick={() => openReviewModal(req)}>
                        <Clock className="w-3.5 h-3.5" />
                        Review &amp; Approve
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => openReviewModal(req)}>
                        View Details
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-destructive hover:bg-destructive/10"
                      onClick={() => setDeleteTarget(req)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {req.items.map((it) => (
                    <div
                      key={it.id}
                      className="px-2.5 py-1 rounded-lg bg-muted/50 border border-border/60 text-[11px] flex items-center gap-1.5"
                    >
                      <span className="font-semibold">{it.productName}</span>
                      <Badge variant="outline" className="text-[9px] px-1 py-0">
                        {PRODUCT_ITEM_KIND_LABELS[it.itemKind] || it.itemKind}
                      </Badge>
                      <span className="font-mono text-primary font-bold">
                        {req.status === "pending"
                          ? `${it.requestedQty} ${it.unit}`
                          : `${it.approvedQty}/${it.requestedQty} ${it.unit}`}
                      </span>
                    </div>
                  ))}
                </div>

                {req.notes && (
                  <p className="text-[11px] text-muted-foreground">{req.notes}</p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Review / Approve Dialog */}
      <Dialog open={Boolean(reviewReq)} onOpenChange={(o) => !o && setReviewReq(null)}>
        <DialogContent className="max-w-3xl max-h-[88vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-border">
            <DialogTitle className="text-base font-bold">
              Inward QC Verification — {reviewReq?.request_number}
            </DialogTitle>
          </DialogHeader>

          {reviewReq && (
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-muted/30 border border-border space-y-1">
                  <p>
                    <strong>Supplier:</strong> {reviewReq.supplier_name || "Internal"}
                  </p>
                  <p>
                    <strong>Reference Bill:</strong> {reviewReq.document_number || "—"}
                  </p>
                  <p>
                    <strong>Current Status:</strong>{" "}
                    <span className="uppercase font-bold">{reviewReq.status}</span>
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[11px] font-semibold">Stock Posting Target</Label>
                  <Select
                    disabled={reviewReq.status !== "pending"}
                    value={reviewDestination}
                    onValueChange={(v) => setReviewDestination(v as InwardRequestDestination)}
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
              </div>

              <div className="border border-border rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b border-border text-[11px] text-muted-foreground uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left">Item</th>
                      <th className="px-3 py-2 text-right">Requested</th>
                      <th className="px-3 py-2 text-right">Approved Qty</th>
                      <th className="px-3 py-2 text-right">Damaged / Short</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reviewLines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-3 py-2">
                          <div className="font-semibold">{line.productName}</div>
                          <div className="text-[10px] text-muted-foreground">
                            {PRODUCT_ITEM_KIND_LABELS[line.itemKind] || line.itemKind} •{" "}
                            {line.sku || "No SKU"}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {line.requestedQty} {line.unit}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            disabled={reviewReq.status !== "pending"}
                            className="h-7 w-24 text-right font-mono ml-auto"
                            value={line.approvedQty}
                            onChange={(e) => {
                              const next = Math.max(0, Number(e.target.value) || 0);
                              setReviewLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id ? { ...l, approvedQty: next } : l
                                )
                              );
                            }}
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            disabled={reviewReq.status !== "pending"}
                            className="h-7 w-24 text-right font-mono ml-auto"
                            value={line.damagedQty || 0}
                            onChange={(e) => {
                              const next = Math.max(0, Number(e.target.value) || 0);
                              setReviewLines((prev) =>
                                prev.map((l) =>
                                  l.id === line.id ? { ...l, damagedQty: next } : l
                                )
                              );
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {reviewReq.status === "pending" && (
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">Rejection Reason (if rejecting)</Label>
                  <Input
                    className="h-9 text-xs"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Optional note if rejecting this inward..."
                  />
                </div>
              )}
            </div>
          )}

          <DialogFooter className="px-5 py-3 border-t border-border">
            {reviewReq?.status === "pending" ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="text-destructive border-destructive/30 hover:bg-destructive/10"
                  disabled={submitting}
                  onClick={handleReject}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject
                </Button>
                <Button type="button" disabled={submitting} onClick={handleApprove}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {submitting ? "Posting Stock..." : "Approve & Post Stock"}
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" onClick={() => setReviewReq(null)}>
                Close
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CreateInwardRequestModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        orgId={orgId}
        userId={user?.id}
        isPrimarySeller={isPrimarySeller}
        onCreated={() => load()}
      />

      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Delete Inward Request?"
        description={`Delete ${deleteTarget?.request_number || "this request"}? Already-posted stock will not be reversed.`}
        deleting={deleting}
        onConfirm={handleConfirmDelete}
      />

      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType="inward_requests"
        allowedEntities={["inward_requests"]}
      />
    </div>
  );
}
