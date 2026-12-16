import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { documentsService } from "@/services/documentsService";
import { getEditRouteForDocument } from "@/utils/documentRoutes";
import type { BusinessDocument } from "@/types/documents";
import { DocumentEditorModal } from "@/components/invoices/DocumentEditorModal";
import { TaxInvoiceModal } from "@/components/invoices/TaxInvoiceModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { GstExportModal } from "@/components/reports/GstExportModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowUpDown, ClipboardCheck, FilePlus2, Layers, Pencil, Receipt, Trash2 } from "lucide-react";

export default function Purchases() {
  const navigate = useNavigate();
  const { orgId } = useOrganization();
  const [docs, setDocs] = useState<BusinessDocument[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<BusinessDocument | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<BusinessDocument | null>(null);
  const [docToDelete, setDocToDelete] = useState<BusinessDocument | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [gstModalOpen, setGstModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const handleConfirmDeleteDoc = async () => {
    if (!orgId || !docToDelete) return;
    setDeletingDoc(true);
    try {
      await documentsService.deleteDocument(orgId, docToDelete.id, docToDelete.docType);
      toast.success(`Deleted ${docToDelete.documentNumber}`);
      if (selectedDoc?.id === docToDelete.id) {
        setSelectedDoc(null);
      }
      setDocToDelete(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete bill");
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleEditDoc = (doc: BusinessDocument) => {
    const editRoute = getEditRouteForDocument(doc);
    if (editRoute) {
      navigate(editRoute);
      return;
    }
    setEditingDoc(doc);
    setEditorOpen(true);
  };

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
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setBulkModalOpen(true)}>
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Bulk Import / Export
          </Button>
          <Button size="sm" variant="outline" onClick={() => setGstModalOpen(true)}>
            <Layers className="w-3.5 h-3.5 text-primary" />
            GST / ITC Reports
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate("/inward-requests")}>
            <ClipboardCheck className="w-3.5 h-3.5 text-primary" />
            Inward Requests
          </Button>
          <Button size="sm" onClick={() => navigate("/purchases/create")}>
            <FilePlus2 className="w-3.5 h-3.5" />
            Create Purchase Invoice
          </Button>
        </div>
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
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Edit ${d.documentNumber}`}
                        onClick={() => handleEditDoc(d)}
                      >
                        <Pencil className="w-4 h-4 text-primary" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setSelectedDoc(d)}>
                        <Receipt className="w-4 h-4 text-primary" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                        aria-label={`Delete ${d.documentNumber}`}
                        onClick={() => setDocToDelete(d)}
                      >
                        <Trash2 className="w-4 h-4" />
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
                      <th className="px-3 py-2.5 text-right">Actions</th>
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
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${d.documentNumber}`}
                              onClick={() => handleEditDoc(d)}
                            >
                              <Pencil className="w-3.5 h-3.5 text-primary" />
                              Edit
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setSelectedDoc(d)}>
                              <Receipt className="w-3.5 h-3.5 text-primary" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                              aria-label={`Delete ${d.documentNumber}`}
                              onClick={() => setDocToDelete(d)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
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
        onOpenChange={(next) => {
          setEditorOpen(next);
          if (!next) setEditingDoc(null);
        }}
        defaultDocType="purchase_invoice"
        initialDocument={editingDoc}
        onSaved={load}
      />
      <TaxInvoiceModal
        open={Boolean(selectedDoc)}
        onOpenChange={(open) => !open && setSelectedDoc(null)}
        document={selectedDoc}
        onEdit={handleEditDoc}
      />
      <DeleteConfirmDialog
        open={Boolean(docToDelete)}
        onOpenChange={(open) => !open && setDocToDelete(null)}
        title="Delete Purchase Bill?"
        description={`Are you sure you want to delete ${docToDelete?.documentNumber || "this bill"}? This action cannot be undone.`}
        deleting={deletingDoc}
        onConfirm={handleConfirmDeleteDoc}
      />
      <GstExportModal
        open={gstModalOpen}
        onOpenChange={setGstModalOpen}
        defaultReportType="gstr2"
        defaultScope="inward"
        documents={docs}
      />
      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType="purchase_invoices"
        allowedEntities={["purchase_invoices", "other_documents"]}
        defaultOtherDocType="purchase_return"
        onImportComplete={() => load()}
      />
    </div>
  );
}
