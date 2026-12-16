import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { documentsService } from "@/services/documentsService";
import { getEditRouteForDocument } from "@/utils/documentRoutes";
import type { BusinessDocument, DocumentType } from "@/types/documents";
import { DocumentEditorModal } from "@/components/invoices/DocumentEditorModal";
import { TaxInvoiceModal } from "@/components/invoices/TaxInvoiceModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { GstExportModal } from "@/components/reports/GstExportModal";
import { BulkImportExportModal } from "@/components/bulk/BulkImportExportModal";
import {
  downloadGstr1Json,
  downloadDocumentsExcel,
  downloadEwayBillJson,
} from "@/utils/gstExport";
import { STORE_METADATA } from "@/config/brand";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowUpDown, Download, FilePlus2, FileSpreadsheet, Layers, Pencil, Receipt, Trash2, Truck } from "lucide-react";

const SALES_TABS: Array<{ value: DocumentType; label: string }> = [
  { value: "sales_invoice", label: "Sales Invoices" },
  { value: "quotation", label: "Quotations" },
  { value: "proforma_invoice", label: "Proforma" },
  { value: "delivery_challan", label: "Delivery Challans" },
  { value: "sales_return", label: "Sales Returns" },
];

export default function Sales() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { org, orgId } = useOrganization();
  const initialTabParam = searchParams.get("tab") as DocumentType | null;
  const [activeTab, setActiveTab] = useState<DocumentType>(
    initialTabParam && SALES_TABS.some((t) => t.value === initialTabParam)
      ? initialTabParam
      : "sales_invoice"
  );
  const [docs, setDocs] = useState<BusinessDocument[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<BusinessDocument | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<BusinessDocument | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<BusinessDocument | null>(null);
  const [deletingInvoice, setDeletingInvoice] = useState(false);
  const [gstModalOpen, setGstModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);

  const handleConfirmDeleteInvoice = async () => {
    if (!orgId || !invoiceToDelete) return;
    setDeletingInvoice(true);
    try {
      await documentsService.deleteDocument(orgId, invoiceToDelete.id, invoiceToDelete.docType);
      toast.success(`Deleted ${invoiceToDelete.documentNumber}`);
      if (selectedInvoice?.id === invoiceToDelete.id) {
        setSelectedInvoice(null);
      }
      setInvoiceToDelete(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete invoice");
    } finally {
      setDeletingInvoice(false);
    }
  };

  const handleEditDocument = (doc: BusinessDocument) => {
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
      .listDocuments(orgId, [
        "sales_invoice",
        "quotation",
        "proforma_invoice",
        "delivery_challan",
        "sales_return",
        "credit_note",
      ])
      .then(setDocs)
      .catch(() => {});
  };

  useEffect(() => {
    load();
    window.addEventListener("himgiri_document_changed", load);
    return () => window.removeEventListener("himgiri_document_changed", load);
  }, [orgId]);

  const filtered = docs.filter((d) => d.docType === activeTab);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">Sales, GST Invoices &amp; Compliance</h1>
          <p className="text-xs text-muted-foreground">
            Manage GST Tax Invoices, Quotations, Challans, Returns &amp; GSTR-1 exports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setBulkModalOpen(true)}
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            Bulk Import / Export
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setGstModalOpen(true)}
          >
            <Layers className="w-3.5 h-3.5 text-primary" />
            GST Reports
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadGstr1Json(org?.gstin || STORE_METADATA.gstNumber, docs)}
          >
            <Download className="w-3.5 h-3.5" />
            GSTR-1 JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              try {
                const count = downloadEwayBillJson(
                  {
                    gstin: org?.gstin,
                    name: org?.name,
                    legalName: org?.legal_name,
                    address: org?.address,
                    stateCode: org?.state_code,
                    pincode: org?.pincode,
                  },
                  filtered.length > 0 ? filtered : docs
                );
                if (count > 0) {
                  toast.success(
                    `Downloaded NIC e-Way Bill JSON (${count} doc${count > 1 ? "s" : ""}). Upload at ewaybillgst.gov.in → Generate Bulk.`
                  );
                } else {
                  toast.info("No eligible invoices or challans to export for e-Way Bill.");
                }
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to export e-Way Bill JSON");
              }
            }}
          >
            <Truck className="w-3.5 h-3.5 text-primary" />
            e-Way Bill JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadDocumentsExcel(filtered, `Himgiri_${activeTab}.xlsx`)}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (activeTab === "sales_invoice") {
                navigate("/sales/create");
              } else if (activeTab === "quotation") {
                navigate("/quotations/create");
              } else if (activeTab === "delivery_challan") {
                navigate("/delivery-challans/create");
              } else if (activeTab === "proforma_invoice") {
                navigate("/proforma/create");
              } else {
                setEditingDoc(null);
                setEditorOpen(true);
              }
            }}
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            {activeTab === "sales_invoice"
              ? "Create Sales Invoice"
              : activeTab === "quotation"
              ? "Create Quotation"
              : activeTab === "delivery_challan"
              ? "Create Delivery Challan"
              : activeTab === "proforma_invoice"
              ? "Create Proforma Invoice"
              : "Create Document"}
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => {
          const nextTab = v as DocumentType;
          setActiveTab(nextTab);
          setSearchParams(nextTab === "sales_invoice" ? {} : { tab: nextTab }, {
            replace: true,
          });
        }}
      >
        <TabsList className="w-full justify-start overflow-x-auto no-scrollbar h-auto flex-nowrap sm:flex-wrap">
          {SALES_TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="shrink-0">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            {SALES_TABS.find((t) => t.value === activeTab)?.label} ({filtered.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              No records in this tab yet.
            </p>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="space-y-2.5 sm:hidden">
                {filtered.map((d) => (
                  <div
                    key={d.id}
                    className="p-3 rounded-xl border border-border bg-muted/20 text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-sm truncate">{d.documentNumber}</p>
                        <p className="font-semibold truncate">{d.partyName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {d.docDate} {d.partyGstin ? `• ${d.partyGstin}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-black text-sm">{formatINR(d.grandTotal)}</p>
                        <Badge variant="outline" className="capitalize text-[10px] mt-0.5">
                          {d.status}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-border/60 text-[11px] text-muted-foreground">
                      <span>
                        Taxable {formatINR(d.taxableTotal)} • GST {formatINR(d.taxTotal)}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2"
                          aria-label={`Edit ${d.documentNumber}`}
                          onClick={() => handleEditDocument(d)}
                        >
                          <Pencil className="w-3.5 h-3.5 text-primary" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2"
                          onClick={() => setSelectedInvoice(d)}
                        >
                          <Receipt className="w-3.5 h-3.5 text-primary" />
                          Invoice
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                          aria-label={`Delete ${d.documentNumber}`}
                          onClick={() => setInvoiceToDelete(d)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="px-3 py-2.5">Doc #</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Party</th>
                      <th className="px-3 py-2.5 text-right">Taxable</th>
                      <th className="px-3 py-2.5 text-right">GST</th>
                      <th className="px-3 py-2.5 text-right">Grand Total</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((d) => (
                      <tr key={d.id} className="hover:bg-muted/30">
                        <td className="px-3 py-2.5 font-mono font-bold">{d.documentNumber}</td>
                        <td className="px-3 py-2.5">{d.docDate}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold">{d.partyName}</p>
                          {d.partyGstin && (
                            <p className="text-[10px] font-mono text-muted-foreground">{d.partyGstin}</p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">{formatINR(d.taxableTotal)}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{formatINR(d.taxTotal)}</td>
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
                              onClick={() => handleEditDocument(d)}
                            >
                              <Pencil className="w-3.5 h-3.5 text-primary" />
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setSelectedInvoice(d)}
                            >
                              <Receipt className="w-3.5 h-3.5 text-primary" />
                              Invoice
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                              aria-label={`Delete ${d.documentNumber}`}
                              onClick={() => setInvoiceToDelete(d)}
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
        defaultDocType={activeTab}
        initialDocument={editingDoc}
        onSaved={load}
      />
      <TaxInvoiceModal
        open={Boolean(selectedInvoice)}
        onOpenChange={(open) => !open && setSelectedInvoice(null)}
        document={selectedInvoice}
        onEdit={handleEditDocument}
      />
      <DeleteConfirmDialog
        open={Boolean(invoiceToDelete)}
        onOpenChange={(open) => !open && setInvoiceToDelete(null)}
        title="Delete Invoice?"
        description={`Are you sure you want to delete ${invoiceToDelete?.documentNumber || "this document"} for "${invoiceToDelete?.partyName || ""}"? This action cannot be undone.`}
        deleting={deletingInvoice}
        onConfirm={handleConfirmDeleteInvoice}
      />
      <GstExportModal
        open={gstModalOpen}
        onOpenChange={setGstModalOpen}
        defaultReportType="gstr1"
        defaultScope="outward"
        documents={docs}
      />
      <BulkImportExportModal
        open={bulkModalOpen}
        onOpenChange={setBulkModalOpen}
        defaultEntityType={activeTab === "sales_invoice" ? "sales_invoices" : "other_documents"}
        allowedEntities={["sales_invoices", "other_documents"]}
        defaultOtherDocType={activeTab === "sales_invoice" ? "quotation" : activeTab}
        onImportComplete={() => load()}
      />
    </div>
  );
}
