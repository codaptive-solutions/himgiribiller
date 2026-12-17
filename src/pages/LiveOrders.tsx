import { useState } from "react";
import { useMartLiveOrders } from "@/hooks/useMartLiveOrders";
import type { MartLiveOrder } from "@/lib/martOrdersBridge";
import { OrderQueueBadge } from "@/components/orders/OrderQueueBadge";
import { OrderTimeline } from "@/components/orders/OrderTimeline";
import { TaxInvoiceModal } from "@/components/invoices/TaxInvoiceModal";
import { documentsService } from "@/services/documentsService";
import { useOrganization } from "@/hooks/useOrganization";
import type { BusinessDocument } from "@/types/documents";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatINR } from "@/lib/utils";
import {
  CheckCircle2,
  CloudDownload,
  Eye,
  FileCheck2,
  Radio,
  Search,
  Send,
  Truck,
} from "lucide-react";

export default function LiveOrders() {
  const { orgId } = useOrganization();
  const {
    orders,
    loading,
    syncing,
    isRealtimeConnected,
    syncFromMart,
    updateOrderStatus,
    convertOrderToInvoice,
  } = useMartLiveOrders();

  const [search, setSearch] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<MartLiveOrder | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<BusinessDocument | null>(null);

  const filtered = orders.filter(
    (o) =>
      o.order_number.toLowerCase().includes(search.toLowerCase()) ||
      o.customer_name.toLowerCase().includes(search.toLowerCase()) ||
      o.status.toLowerCase().includes(search.toLowerCase())
  );

  const handleConvert = async (order: MartLiveOrder, sendToNetwork: boolean) => {
    setConvertingId(order.id);
    const doc = await convertOrderToInvoice(order, sendToNetwork);
    setConvertingId(null);
    if (doc) setPreviewDoc(doc);
  };

  const handleOpenLinkedInvoice = async (documentId: string) => {
    if (!orgId) return;
    const docs = await documentsService.listDocuments(orgId, ["sales_invoice"]);
    const found = docs.find((d) => d.id === documentId);
    if (found) setPreviewDoc(found);
  };

  const getNextStatusAction = (status: string): { next: string; label: string } | null => {
    const s = (status || "").toLowerCase();
    if (s === "pending" || s === "new") {
      return { next: "processing", label: "Schedule / Accept" };
    }
    if (["processing", "assigned", "scheduled", "preparing", "in_production", "packed"].includes(s)) {
      return { next: "out_for_delivery", label: "Mark Dispatched" };
    }
    if (["out_for_delivery", "dispatched", "en_route"].includes(s)) {
      return { next: "completed", label: "Mark Delivered" };
    }
    return null;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-black">Live Store Orders</h1>
            <Badge variant={isRealtimeConnected ? "default" : "outline"} className="gap-1 text-[10px]">
              <Radio className={`w-3 h-3 ${isRealtimeConnected ? "animate-pulse" : ""}`} />
              {isRealtimeConnected ? "Live" : "Connecting"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Real-time wholesale order queue synced with factory dispatch.
          </p>
        </div>

        <Button onClick={syncFromMart} disabled={syncing} size="sm">
          <CloudDownload className={`w-4 h-4 ${syncing ? "animate-bounce" : ""}`} />
          {syncing ? "Syncing..." : "Sync Orders"}
        </Button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
        <Input
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by order number, customer, or status"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Active &amp; Recent Store Orders ({filtered.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-xs text-muted-foreground py-8 text-center">Loading live orders...</p>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              No live orders yet. Click "Sync Orders" to fetch recent store orders.
            </p>
          ) : (
            filtered.map((order) => {
              const nextAction = getNextStatusAction(order.status);
              return (
                <div
                  key={order.id}
                  className="p-4 rounded-2xl border border-border bg-card hover:bg-muted/20 transition-colors space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-black text-sm">#{order.order_number}</span>
                        <Badge variant="outline" className="capitalize text-[10px]">
                          {order.status.replace(/_/g, " ")}
                        </Badge>
                        <OrderQueueBadge
                          status={order.status}
                          queuePosition={order.queue_position}
                          ordersAhead={order.orders_ahead}
                        />
                        {order.assigned_foreman_name && (
                          <Badge variant="secondary" className="text-[10px]">
                            Foreman: {order.assigned_foreman_name}
                          </Badge>
                        )}
                        {Number(order.customer_step_rate || 0) > 0 && (
                          <Badge variant="outline" className="text-[10px] font-mono border-primary/40 text-primary">
                            {formatINR(Number(order.customer_step_rate))}/step
                          </Badge>
                        )}
                        {Number(order.customer_litre_rate || 0) > 0 && (
                          <Badge variant="outline" className="text-[10px] font-mono border-sky-500/40 text-primary">
                            {formatINR(Number(order.customer_litre_rate))}/L
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs font-semibold">
                        {order.company_name || order.customer_name}
                        {order.customer_phone ? ` • ${order.customer_phone}` : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {order.items
                          .map((i) => {
                            if (i.isCustomBundle && Array.isArray(i.customBundleItems) && i.customBundleItems.length > 0) {
                              return i.customBundleItems
                                .filter((s) => Number(s.quantity || 0) > 0)
                                .map((s) => `${s.quantity * Math.max(1, i.quantity)}× ${s.name || s.productName}`)
                                .join(", ");
                            }
                            const unitTotal =
                              Number(i.bundleUnits || i.bundle_units || 0) > 1
                                ? Number(i.quantity || 1) * Number(i.bundleUnits || i.bundle_units)
                                : Number(i.quantity || 1);
                            return `${unitTotal}× ${i.name.split(" - ")[0]}`;
                          })
                          .join(", ")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between md:justify-end gap-2">
                      <span className="font-mono font-black text-base mr-2">
                        {formatINR(order.total)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedOrder(order)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Timeline
                        </Button>

                        {nextAction && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => updateOrderStatus(order, nextAction.next)}
                          >
                            <Truck className="w-3.5 h-3.5 text-primary" />
                            {nextAction.label}
                          </Button>
                        )}

                        {order.linked_document_id ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleOpenLinkedInvoice(order.linked_document_id!)}
                          >
                            <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                            View GST Bill
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={convertingId === order.id}
                            onClick={() => handleConvert(order, true)}
                          >
                            <Send className="w-3.5 h-3.5" />
                            1-Click GST &amp; Network Bill
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(selectedOrder)} onOpenChange={(o) => !o && setSelectedOrder(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Order #{selectedOrder?.order_number} — Dispatch Timeline
            </DialogTitle>
          </DialogHeader>
          {selectedOrder && (
            <div className="space-y-4 text-xs">
              <OrderTimeline
                status={selectedOrder.status}
                createdAt={selectedOrder.mart_created_at}
                updatedAt={selectedOrder.mart_updated_at}
              />
              <div className="p-3 rounded-xl bg-muted/30 border border-border space-y-1">
                <p>
                  <strong>Delivery Address:</strong> {selectedOrder.delivery_address}
                </p>
                {selectedOrder.foreman_remark && (
                  <p>
                    <strong>Factory Dispatch Note:</strong> {selectedOrder.foreman_remark}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2">
                {!selectedOrder.linked_document_id && (
                  <Button
                    size="sm"
                    onClick={() => {
                      const o = selectedOrder;
                      setSelectedOrder(null);
                      handleConvert(o, true);
                    }}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Generate GST Invoice
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <TaxInvoiceModal
        open={Boolean(previewDoc)}
        onOpenChange={(o) => !o && setPreviewDoc(null)}
        document={previewDoc}
      />
    </div>
  );
}
