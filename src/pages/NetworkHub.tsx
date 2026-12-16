import { useNetworkInvoices } from "@/hooks/useNetworkInvoices";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatINR } from "@/lib/utils";
import { CheckCircle2, Eye, RefreshCw, Send, Sparkles } from "lucide-react";

export default function NetworkHub() {
  const {
    inwardInvoices,
    outwardInvoices,
    loading,
    refresh,
    setReviewInvoice,
    approveInvoice,
    approvingId,
  } = useNetworkInvoices();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">B2B Network &amp; Auto-Inward Hub</h1>
          <p className="text-xs text-muted-foreground">
            Real-time inter-business invoice delivery and instant purchase inward sync.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Network
        </Button>
      </div>

      <Tabs defaultValue="inward">
        <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex h-auto p-1">
          <TabsTrigger value="inward">
            Inward Bills ({inwardInvoices.length})
          </TabsTrigger>
          <TabsTrigger value="outward">
            Outward Sent ({outwardInvoices.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="inward">
          <Card>
            <CardContent className="pt-5 space-y-3">
              {inwardInvoices.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  No inward bills received from network sellers yet.
                </p>
              ) : (
                inwardInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-4 rounded-xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm">{inv.senderOrgName}</span>
                        <Badge
                          variant={inv.status === "pending" ? "default" : "outline"}
                          className="capitalize text-[10px]"
                        >
                          {inv.status === "pending" && <Sparkles className="w-3 h-3 mr-1" />}
                          {inv.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Invoice #{inv.invoiceNumber} • {inv.items.length} item(s) • {inv.docDate}
                        {inv.purchaseInvoiceNumber ? ` → ${inv.purchaseInvoiceNumber}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2">
                      <span className="font-mono font-black text-base mr-2">
                        {formatINR(inv.grandTotal)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReviewInvoice(inv)}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Review
                        </Button>
                        {inv.status === "pending" && (
                          <Button
                            size="sm"
                            disabled={approvingId === inv.id}
                            onClick={() => approveInvoice(inv.id)}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Auto-Inward
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="outward">
          <Card>
            <CardContent className="pt-5 space-y-3">
              {outwardInvoices.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  No outward B2B invoices dispatched yet.
                </p>
              ) : (
                outwardInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-4 rounded-xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Send className="w-3.5 h-3.5 text-primary" />
                        <span className="font-bold text-sm">
                          #{inv.invoiceNumber} → {inv.recipientOrgName}
                        </span>
                        <Badge variant="outline" className="capitalize text-[10px]">
                          {inv.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {inv.docDate} • {inv.items.length} item(s)
                        {inv.purchaseInvoiceNumber
                          ? ` • Buyer recorded as ${inv.purchaseInvoiceNumber}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-black text-base">
                        {formatINR(inv.grandTotal)}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setReviewInvoice(inv)}
                      >
                        Details
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
