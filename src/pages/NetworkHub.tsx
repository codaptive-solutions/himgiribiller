import { useState } from "react";
import { useNetworkInvoices } from "@/hooks/useNetworkInvoices";
import { useOrganization } from "@/hooks/useOrganization";
import { networkInvoicingService } from "@/services/networkInvoicingService";
import type { ConnectedOrgInfo } from "@/types/networkInvoicing";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatINR } from "@/lib/utils";
import { CheckCircle2, Eye, RefreshCw, Search, Send, Sparkles } from "lucide-react";

export default function NetworkHub() {
  const { orgId } = useOrganization();
  const {
    inwardInvoices,
    outwardInvoices,
    loading,
    refresh,
    setReviewInvoice,
    approveInvoice,
    approvingId,
  } = useNetworkInvoices();

  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupResult, setLookupResult] = useState<ConnectedOrgInfo | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !lookupQuery.trim()) return;
    setSearching(true);
    const q = lookupQuery.trim();
    const isGstin = /^[0-9]{2}[A-Z0-9]{8,}$/i.test(q);
    const isPhone = /^[+\d\s-]{10,}$/.test(q);
    const res = await networkInvoicingService.findConnectedOrganization({
      gstin: isGstin ? q : undefined,
      phone: isPhone ? q : undefined,
      name: !isGstin && !isPhone ? q : undefined,
      excludeOrgId: orgId,
    });
    setLookupResult(res);
    setSearchedOnce(true);
    setSearching(false);
  };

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

      {/* Partner Discovery */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Search className="w-4 h-4 text-primary" />
            Discover B2B Partner on Network
          </CardTitle>
          <CardDescription>
            Verify if a buyer or supplier is registered by GSTIN, 10-digit phone, or business name.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-2">
            <Input
              value={lookupQuery}
              onChange={(e) => setLookupQuery(e.target.value)}
              placeholder="Search by GSTIN, phone number, or business name"
            />
            <Button type="submit" disabled={searching} className="w-full sm:w-auto shrink-0">
              {searching ? "Searching..." : "Lookup"}
            </Button>
          </form>
          {searchedOnce && (
            <div className="p-3 rounded-xl border border-border bg-muted/30 text-xs">
              {lookupResult ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold truncate">{lookupResult.name}</p>
                    <p className="text-muted-foreground break-all">
                      GSTIN: {lookupResult.gstin || "N/A"} • Phone: {lookupResult.phone || "N/A"}
                    </p>
                  </div>
                  <Badge className="self-start sm:self-auto shrink-0">Connected on Biller</Badge>
                </div>
              ) : (
                <span className="text-muted-foreground">
                  No matching registered organization found.
                </span>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="inward">
        <TabsList>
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
