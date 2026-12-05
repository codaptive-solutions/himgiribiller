import { useEffect, useState } from "react";
import { useOrganization } from "@/hooks/useOrganization";
import { documentsService } from "@/services/documentsService";
import type { BusinessDocument } from "@/types/documents";
import { DocumentEditorModal } from "@/components/invoices/DocumentEditorModal";
import { TaxInvoiceModal } from "@/components/invoices/TaxInvoiceModal";
import { formatINR } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FilePlus2, Receipt } from "lucide-react";

export default function Purchases() {
  const { orgId } = useOrganization();
  const [docs, setDocs] = useState<BusinessDocument[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<BusinessDocument | null>(null);

  const load = () => {
    if (!orgId) return;
    documentsService
      .listDocuments(orgId, ["purchase_invoice", "purchase_return", "debit_note"])
      .then(setDocs)
      .catch(() => {});
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_document_changed", load);
    return () => window.removeEventListener("himgiri_document_changed", load);
  }, [orgId]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">Purchases &amp; Auto-Inward Bills</h1>
          <p className="text-xs text-muted-foreground">
            Includes bills auto-inwarded from the B2B Network and manual supplier invoices.
          </p>
        </div>
        <Button size="sm" onClick={() => setEditorOpen(true)}>
          <FilePlus2 className="w-3.5 h-3.5" />
          Record Purchase Bill
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Purchase Register ({docs.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {docs.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              No purchase bills yet. Approve an inward B2B Network bill or record one manually.
            </p>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="space-y-2.5 sm:hidden">
                {docs.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-xl border border-border bg-muted/20 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-sm truncate">{d.documentNumber}</p>
                      <p className="font-semibold truncate">{d.partyName}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {d.docDate} {d.referenceNumber ? `• Ref: ${d.referenceNumber}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <p className="font-mono font-black">{formatINR(d.grandTotal)}</p>
                        <Badge variant="outline" className="capitalize text-[10px]">
                          {d.status}
                        </Badge>
                      </div>
                      <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setSelectedDoc(d)}>
                        <Receipt className="w-4 h-4 text-primary" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2.5">Bill #</th>
                      <th className="px-3 py-2.5">Ref #</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-right">View</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {docs.map((d) => (
                      <tr key={d.id} className="hover:bg-muted/30">
                        <td className="px-3 py-2.5 font-mono font-bold">{d.documentNumber}</td>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground">
                          {d.referenceNumber || "—"}
                        </td>
                        <td className="px-3 py-2.5">{d.docDate}</td>
                        <td className="px-3 py-2.5 font-semibold">{d.partyName}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold">
                          {formatINR(d.grandTotal)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge variant="outline" className="capitalize">
                            {d.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button size="sm" variant="ghost" onClick={() => setSelectedDoc(d)}>
                            <Receipt className="w-3.5 h-3.5 text-primary" />
                          </Button>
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

      <DocumentEditorModal
        open={editorOpen}
        onOpenChange={setEditorOpen}
        defaultDocType="purchase_invoice"
        onSaved={load}
      />
      <TaxInvoiceModal
        open={Boolean(selectedDoc)}
        onOpenChange={(open) => !open && setSelectedDoc(null)}
        document={selectedDoc}
      />
    </div>
  );
}
