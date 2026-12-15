import type { BusinessDocument, DocumentType } from "@/types/documents";

const FULL_PAGE_EDIT_ROUTE_PREFIX: Partial<Record<DocumentType, string>> = {
  sales_invoice: "/sales/edit",
  quotation: "/quotations/edit",
  delivery_challan: "/delivery-challans/edit",
  proforma_invoice: "/proforma/edit",
  purchase_invoice: "/purchases/edit",
};

export function getEditRouteForDocument(
  doc: Pick<BusinessDocument, "id" | "docType">
): string | null {
  const prefix = FULL_PAGE_EDIT_ROUTE_PREFIX[doc.docType];
  return prefix ? `${prefix}/${doc.id}` : null;
}
