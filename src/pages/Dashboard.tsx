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
import { DocumentEditorModal } from "@/components/invoices/DocumentEditorModal";
import { formatINR } from "@/lib/utils";
import {
  ArrowRight,
  FilePlus2,
  FileText,
  Network,
  Radio,
  ShoppingBag,
  Sparkles,
} from "lucide-react";

export default function Dashboard() {
  const { orgId, isPrimarySeller } = useOrganization();
  const { pendingCount, outwardInvoices, setInboxOpen } = useNetworkInvoices();
  const { orders: martOrders } = useMartLiveOrders();
  const [docs, setDocs] = useState<BusinessDocument[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);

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
          <h1 className="text-2xl font-black tracking-tight">Himgiri Biller Command Center</h1>
          <p className="text-xs text-muted-foreground">
            Unified GST Invoicing • B2B Auto-Inward Network • Live Wholesale Orders
          </p>
        </div>
        <div className="flex items-center gap-2">
          {pendingCount > 0 && (
            <Button variant="outline" onClick={() => setInboxOpen(true)}>
              <Sparkles className="w-4 h-4 text-primary" />
              {pendingCount} Pending Inward Bill(s)
            </Button>
          )}
          <Button onClick={() => setEditorOpen(true)}>
            <FilePlus2 className="w-4 h-4" />
            New GST Invoice
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground flex items-center justify-between">
              <span>Sales Billed</span>
              <FileText className="w-4 h-4 text-primary" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-black font-mono">{formatINR(salesMetrics.totalAmount)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              {salesMetrics.totalCount} invoices • Due {formatINR(salesMetrics.unpaidAmount)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground flex items-center justify-between">
              <span>Purchases Inward</span>
              <ShoppingBag className="w-4 h-4 text-emerald-600" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-black font-mono">{formatINR(purchaseMetrics.totalAmount)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              {purchaseMetrics.totalCount} bills • Payable {formatINR(purchaseMetrics.unpaidAmount)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground flex items-center justify-between">
              <span>B2B Network</span>
              <Network className="w-4 h-4 text-primary" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-black font-mono">{pendingCount} Pending</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              {outwardInvoices.length} outward bills sent
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs text-muted-foreground flex items-center justify-between">
              <span>Live Store Orders</span>
              <Radio className="w-4 h-4 text-amber-500" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-black font-mono">
              {isPrimarySeller ? martOrders.length : "Partner"}
            </p>
            <p className="text-[11px] text-muted-foreground mt-1">
              {isPrimarySeller ? "Synced with Store & Factory Dispatch" : "B2B Buyer Portal"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Quick Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent GST Documents</CardTitle>
            <Link to="/sales" className="text-xs font-semibold text-primary flex items-center gap-1">
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {docs.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No documents yet. Click "New GST Invoice" to create your first bill.
              </p>
            ) : (
              docs.slice(0, 6).map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/20 text-xs"
                >
                  <div>
                    <p className="font-bold">
                      {d.documentNumber} • {d.partyName}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {d.docType.replace("_", " ")} • {d.docDate}
                    </p>
                  </div>
                  <div className="text-right">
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
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Live Store Wholesale Orders</CardTitle>
              <Link
                to="/live-orders"
                className="text-xs font-semibold text-primary flex items-center gap-1"
              >
                Open Live Console <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {martOrders.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">
                  Open Live Store Orders and click "Sync Orders" to load recent orders.
                </p>
              ) : (
                martOrders.slice(0, 6).map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/20 text-xs"
                  >
                    <div>
                      <p className="font-bold">
                        #{o.order_number} • {o.customer_name}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {o.items.length} item(s) • {o.status}
                      </p>
                    </div>
                    <div className="text-right">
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

      <DocumentEditorModal open={editorOpen} onOpenChange={setEditorOpen} onSaved={loadDocs} />
    </div>
  );
}
