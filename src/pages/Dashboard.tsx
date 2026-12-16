import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { useNetworkInvoices } from "@/hooks/useNetworkInvoices";
import { useMartLiveOrders } from "@/hooks/useMartLiveOrders";
import { documentsService } from "@/services/documentsService";
import type { BusinessDocument } from "@/types/documents";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatINR } from "@/lib/utils";
import {
  ArrowRight,
  FileText,
  Layers,
  Network,
  Radio,
  ShoppingBag,
  Sparkles,
} from "lucide-react";

export default function Dashboard() {
  const { org, orgId, isPrimarySeller } = useOrganization();
  const { pendingCount, outwardInvoices, setInboxOpen } = useNetworkInvoices();
  const { orders: martOrders } = useMartLiveOrders();
  const [docs, setDocs] = useState<BusinessDocument[]>([]);

  const loadDocs = () => {
    if (!orgId) return;
    documentsService.listDocuments(orgId).then(setDocs).catch(() => {});
  };

  useEffect(() => {
    loadDocs();
    window.addEventListener("himgiri_document_changed", loadDocs);
    return () => window.removeEventListener("himgiri_document_changed", loadDocs);
  }, [orgId]);

  const salesDocs = docs.filter((d) => d.docType === "sales_invoice");
  const purchaseDocs = docs.filter((d) => d.docType === "purchase_invoice");
  const salesMetrics = documentsService.computeMetrics(salesDocs);
  const purchaseMetrics = documentsService.computeMetrics(purchaseDocs);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-2xl font-black tracking-tight">
            {org?.name ? `${org.name} Command Center` : "Himgiri Biller Command Center"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {isPrimarySeller
              ? "Unified GST Invoicing • B2B Auto-Inward Network • Live Store Orders"
              : "Unified GST Invoicing • B2B Network • Parties & Tax Reports"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/gst-reports">
              <Layers className="w-4 h-4 text-primary" />
              GST Reports
            </Link>
          </Button>
          {pendingCount > 0 && (
            <Button variant="outline" size="sm" onClick={() => setInboxOpen(true)}>
              <Sparkles className="w-4 h-4 text-primary" />
              {pendingCount} Pending Inward Bill(s)
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card>
          <CardHeader className="p-3 sm:p-6 pb-1 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-xs text-muted-foreground flex items-center justify-between gap-1">
              <span className="truncate">Sales Billed</span>
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-primary shrink-0" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-6 pt-0">
            <p className="text-base sm:text-2xl font-black font-mono truncate">{formatINR(salesMetrics.totalAmount)}</p>
            <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1 truncate">
              {salesMetrics.totalCount} inv • Due {formatINR(salesMetrics.unpaidAmount)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-6 pb-1 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-xs text-muted-foreground flex items-center justify-between gap-1">
              <span className="truncate">Purchases Inward</span>
              <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-6 pt-0">
            <p className="text-base sm:text-2xl font-black font-mono truncate">{formatINR(purchaseMetrics.totalAmount)}</p>
            <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1 truncate">
              {purchaseMetrics.totalCount} bills • Due {formatINR(purchaseMetrics.unpaidAmount)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-3 sm:p-6 pb-1 sm:pb-2">
            <CardTitle className="text-[11px] sm:text-xs text-muted-foreground flex items-center justify-between gap-1">
              <span className="truncate">B2B Network</span>
              <Network className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-primary shrink-0" />
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 sm:p-6 pt-0">
            <p className="text-base sm:text-2xl font-black font-mono truncate">{pendingCount} Pending</p>
            <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1 truncate">
              {outwardInvoices.length} outward sent
            </p>
          </CardContent>
        </Card>

        {isPrimarySeller ? (
          <Card>
            <CardHeader className="p-3 sm:p-6 pb-1 sm:pb-2">
              <CardTitle className="text-[11px] sm:text-xs text-muted-foreground flex items-center justify-between gap-1">
                <span className="truncate">Live Store Orders</span>
                <Radio className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
              </CardTitle>
            </CardHeader>
            <CardContent className="p-3 sm:p-6 pt-0">
              <p className="text-base sm:text-2xl font-black font-mono truncate">
                {martOrders.length}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1 truncate">
                Himgiri Store &amp; Factory Sync
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader className="p-3 sm:p-6 pb-1 sm:pb-2">
              <CardTitle className="text-[11px] sm:text-xs text-muted-foreground flex items-center justify-between gap-1">
                <span className="truncate">GST Tax Liability</span>
                <Layers className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
              </CardTitle>
            </CardHeader>
            <CardContent className="p-3 sm:p-6 pt-0">
              <p className="text-base sm:text-2xl font-black font-mono truncate">
                {formatINR(salesMetrics.taxTotal)}
              </p>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1 truncate">
                Across {docs.length} document(s)
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Quick Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 p-4 sm:p-6">
            <CardTitle className="text-sm sm:text-base">Recent GST Documents</CardTitle>
            <Link to="/sales" className="text-xs font-semibold text-primary flex items-center gap-1 shrink-0">
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5 p-4 sm:p-6 pt-0">
            {docs.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No documents yet. Open Sales &amp; GST to create your first bill.
              </p>
            ) : (
              docs.slice(0, 6).map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-muted/20 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">
                      {d.documentNumber} • {d.partyName}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {d.docType.replace("_", " ")} • {d.docDate}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono font-black">{formatINR(d.grandTotal)}</p>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {d.status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {isPrimarySeller && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 p-4 sm:p-6">
              <CardTitle className="text-sm sm:text-base">Live Store Wholesale Orders</CardTitle>
              <Link
                to="/live-orders"
                className="text-xs font-semibold text-primary flex items-center gap-1 shrink-0"
              >
                Open Live Console <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5 p-4 sm:p-6 pt-0">
              {martOrders.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  Open Live Store Orders and click "Sync Orders" to load recent orders.
                </p>
              ) : (
                martOrders.slice(0, 6).map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-muted/20 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">
                        #{o.order_number} • {o.customer_name}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {o.items.length} item(s) • {o.status}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-black">{formatINR(o.total)}</p>
                      <Badge variant={o.linked_document_id ? "default" : "outline"} className="text-[10px]">
                        {o.linked_document_id ? "Invoiced" : "Pending Bill"}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
