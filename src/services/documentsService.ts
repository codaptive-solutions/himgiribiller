import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import type {
  BusinessDocument,
  DocumentLineItem,
  DocumentMetrics,
  DocumentType,
} from "@/types/documents";
import { productsService } from "@/services/productsService";
import { partiesService } from "@/services/partiesService";
import { inwardRequestsService } from "@/services/inwardRequestsService";
import { enqueueOfflineAction } from "@/utils/offlineQueue";
import { pushStockDeltasToStockflow } from "@/lib/stockflowInventorySync";
import {
  computeNextInvoiceNumber,
  type NextInvoiceNumberOptions,
} from "@/utils/invoiceNumbering";

const LOCAL_DOCS_PREFIX = "himgiri_biller_docs_";

function getLocalDocs(orgId: string): BusinessDocument[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_DOCS_PREFIX}${orgId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalDocs(orgId: string, docs: BusinessDocument[]) {
  try {
    localStorage.setItem(`${LOCAL_DOCS_PREFIX}${orgId}`, JSON.stringify(docs));
  } catch {
    // ignore
  }
}

export function notifyDocumentChange(
  orgId: string,
  docType: DocumentType,
  action: "save" | "delete"
) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("himgiri_document_changed", { detail: { orgId, docType, action } })
    );
  }
}

function mapDbRowToDocument(row: any): BusinessDocument {
  const items: DocumentLineItem[] = Array.isArray(row.document_items)
    ? row.document_items
        .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((it: any) => ({
          id: it.id,
          productId: it.product_id || undefined,
          productName: it.product_name,
          barcode: it.barcode || undefined,
          sku: it.sku || undefined,
          hsn: it.hsn_code || undefined,
          steps: it.steps != null ? Number(it.steps) : undefined,
          stepRate: it.step_rate != null ? Number(it.step_rate) : undefined,
          litres: it.litres != null ? Number(it.litres) : undefined,
          litreRate: it.litre_rate != null ? Number(it.litre_rate) : undefined,
          pricingMode:
            it.pricing_mode === "step_rate"
              ? "step_rate"
              : it.pricing_mode === "litre_rate"
              ? "litre_rate"
              : it.pricing_mode === "party_price"
              ? "party_price"
              : "manual",
          quantity: Number(it.quantity || 0),
          unit: it.unit || "PCS",
          altUnit: it.alt_unit || undefined,
          altQty: it.alt_qty ? Number(it.alt_qty) : undefined,
          altUnitConversion: it.alt_unit_conversion ? Number(it.alt_unit_conversion) : undefined,
          rate: Number(it.rate || 0),
          taxType: it.tax_type || "exclusive",
          discountPercent: Number(it.discount_percent || 0),
          discountAmount: Number(it.discount_amount || 0),
          taxRate: Number(it.tax_rate || 0),
          taxableAmount: Number(it.taxable_amount || 0),
          cgstAmount: Number(it.cgst_amount || 0),
          sgstAmount: Number(it.sgst_amount || 0),
          igstAmount: Number(it.igst_amount || 0),
          lineTotal: Number(it.line_total || 0),
        }))
    : [];

  return {
    id: row.id,
    organizationId: row.org_id,
    docType: row.doc_type,
    defaultTaxType: row.default_tax_type || "exclusive",
    documentNumber: row.document_number,
    referenceNumber: row.reference_number || undefined,
    originalInvoiceNumber: row.original_invoice_number || undefined,
    originalInvoiceDate: row.original_invoice_date || undefined,
    returnReason: row.return_reason || undefined,
    partyId: row.party_id || undefined,
    partyType: row.party_type || "customer",
    partyName: row.party_name,
    partyPhone: row.party_phone || undefined,
    partyEmail: row.party_email || undefined,
    partyGstin: row.party_gstin || undefined,
    partyAddress: row.party_address || undefined,
    billingAddress: row.billing_address || undefined,
    billingPincode: row.billing_pincode || undefined,
    placeOfSupply: row.place_of_supply || undefined,
    docDate: row.doc_date,
    dueDate: row.due_date || undefined,
    paymentTerms: row.payment_terms || undefined,
    paymentMethod: row.payment_method || undefined,
    items,
    subtotal: Number(row.subtotal || 0),
    discountTotal: Number(row.discount_total || 0),
    taxableTotal: Number(row.taxable_total || 0),
    cgstTotal: Number(row.cgst_total || 0),
    sgstTotal: Number(row.sgst_total || 0),
    igstTotal: Number(row.igst_total || 0),
    taxTotal: Number(row.tax_total || 0),
    roundOff: Number(row.round_off || 0),
    grandTotal: Number(row.grand_total || 0),
    paidAmount: Number(row.paid_amount || 0),
    balanceDue: Number(row.balance_due || 0),
    status: row.status,
    notes: row.notes || undefined,
    terms: row.terms || undefined,
    transportDetails: row.transport_details || undefined,
    martOrderId: row.mart_order_id || undefined,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function buildDbDocumentPayload(
  doc: Omit<BusinessDocument, "id"> & { id?: string },
  documentNumber: string
) {
  return {
    org_id: doc.organizationId,
    doc_type: doc.docType,
    document_number: documentNumber,
    reference_number: doc.referenceNumber || "",
    original_invoice_number: doc.originalInvoiceNumber || "",
    original_invoice_date: doc.originalInvoiceDate || null,
    return_reason: doc.returnReason || "",
    party_id: doc.partyId || null,
    party_type: doc.partyType || (doc.docType.startsWith("purchase") ? "supplier" : "customer"),
    party_name: doc.partyName,
    party_phone: doc.partyPhone || "",
    party_email: doc.partyEmail || "",
    party_gstin: doc.partyGstin || "",
    party_address: doc.partyAddress || "",
    billing_address: doc.billingAddress || doc.partyAddress || "",
    billing_pincode: doc.billingPincode || "",
    place_of_supply: doc.placeOfSupply || "09-Uttar Pradesh",
    default_tax_type: doc.defaultTaxType || "exclusive",
    doc_date: doc.docDate,
    due_date: doc.dueDate || null,
    payment_terms: doc.paymentTerms || "Due on Receipt",
    payment_method: doc.paymentMethod || "Credit",
    subtotal: doc.subtotal,
    discount_total: doc.discountTotal,
    taxable_total: doc.taxableTotal,
    cgst_total: doc.cgstTotal,
    sgst_total: doc.sgstTotal,
    igst_total: doc.igstTotal,
    tax_total: doc.taxTotal,
    round_off: doc.roundOff,
    grand_total: doc.grandTotal,
    paid_amount: doc.paidAmount,
    balance_due: doc.balanceDue,
    status: doc.status,
    notes: doc.notes || "",
    terms: doc.terms || "",
    transport_details: doc.transportDetails || {},
    mart_order_id: doc.martOrderId || null,
  };
}

function buildDbDocumentItemRows(
  documentId: string,
  orgId: string,
  items: DocumentLineItem[],
  defaultTaxType: "exclusive" | "inclusive" = "exclusive"
) {
  return items.map((it, idx) => ({
    document_id: documentId,
    org_id: orgId,
    product_id: it.productId || null,
    product_name: it.productName,
    barcode: it.barcode || "",
    sku: it.sku || "",
    hsn_code: it.hsn || "76169990",
    steps: it.steps ?? null,
    step_rate: it.stepRate ?? null,
    ...(it.litres != null ? { litres: it.litres } : {}),
    ...(it.litreRate != null ? { litre_rate: it.litreRate } : {}),
    pricing_mode: it.pricingMode || "manual",
    quantity: it.quantity,
    unit: it.unit || "PCS",
    alt_unit: it.altUnit || null,
    alt_qty: it.altQty ?? null,
    alt_unit_conversion: it.altUnitConversion ?? null,
    rate: it.rate,
    tax_type: it.taxType || defaultTaxType,
    discount_percent: it.discountPercent || 0,
    discount_amount: it.discountAmount || 0,
    tax_rate: it.taxRate || 0,
    taxable_amount: it.taxableAmount,
    cgst_amount: it.cgstAmount,
    sgst_amount: it.sgstAmount,
    igst_amount: it.igstAmount,
    line_total: it.lineTotal,
    sort_order: idx,
  }));
}

function getStockDirectionMultiplier(docType: DocumentType): number {
  if (docType === "sales_invoice" || docType === "purchase_return") return -1;
  if (docType === "purchase_invoice" || docType === "sales_return") return 1;
  return 0;
}

function getReverseStockDocType(docType: DocumentType): DocumentType {
  if (docType === "sales_invoice") return "sales_return";
  if (docType === "sales_return") return "sales_invoice";
  if (docType === "purchase_invoice") return "purchase_return";
  if (docType === "purchase_return") return "purchase_invoice";
  return docType;
}

export const documentsService = {
  async peekNextNumber(
    orgId: string,
    docType: DocumentType,
    options?: NextInvoiceNumberOptions & { extraSavedNumbers?: string[] }
  ): Promise<string> {
    if (!orgId) {
      return computeNextInvoiceNumber(options?.extraSavedNumbers || [], options);
    }
    try {
      const existing = await this.listDocuments(orgId, [docType]);
      const savedNumbers = [
        ...(options?.extraSavedNumbers || []),
        ...existing.map((d) => d.documentNumber),
      ];
      return computeNextInvoiceNumber(savedNumbers, options);
    } catch {
      const local = getLocalDocs(orgId)
        .filter((d) => d.docType === docType)
        .map((d) => d.documentNumber);
      return computeNextInvoiceNumber(
        [...(options?.extraSavedNumbers || []), ...local],
        options
      );
    }
  },

  async nextNumber(orgId: string, docType: DocumentType): Promise<string> {
    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const prefixMap: Record<string, string> = {
        sales_invoice: "INV",
        quotation: "QTN",
        proforma_invoice: "PIF",
        delivery_challan: "DC",
        purchase_invoice: "PI",
        sales_return: "RET",
        purchase_return: "RET",
        credit_note: "CN",
        debit_note: "DN",
        payment_in: "PAY",
        payment_out: "PAY",
      };
      const yr = new Date().getFullYear();
      const rand = String(Math.floor(100 + Math.random() * 900));
      return `${prefixMap[docType] || "DOC"}-${yr}-${rand}`;
    }

    const { data, error } = await supabase.rpc("next_document_number", {
      p_org_id: orgId,
      p_doc_type: docType,
    });
    if (error || !data) {
      throw new Error(error?.message || "Failed to generate document number");
    }
    return String(data);
  },

  async listDocuments(orgId: string, docTypes?: DocumentType[]): Promise<BusinessDocument[]> {
    if (!orgId) return [];
    if (!isSupabaseConfigured) {
      const local = getLocalDocs(orgId);
      return docTypes ? local.filter((d) => docTypes.includes(d.docType)) : local;
    }

    let q = supabase
      .from("documents")
      .select("*, document_items(*)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });

    if (docTypes && docTypes.length > 0) {
      q = q.in("doc_type", docTypes);
    }

    const { data, error } = await q;
    if (error) {
      console.warn("[documentsService] Falling back to local docs:", error.message);
      const local = getLocalDocs(orgId);
      return docTypes ? local.filter((d) => docTypes.includes(d.docType)) : local;
    }

    const mapped = (data || []).map(mapDbRowToDocument);
    if (!docTypes) {
      saveLocalDocs(orgId, mapped);
    }
    return mapped;
  },

  async getDocumentById(orgId: string, id: string): Promise<BusinessDocument | null> {
    if (!orgId || !id) return null;
    if (!isSupabaseConfigured || id.startsWith("offline_")) {
      return getLocalDocs(orgId).find((d) => d.id === id) || null;
    }

    const { data, error } = await supabase
      .from("documents")
      .select("*, document_items(*)")
      .eq("org_id", orgId)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.warn("[documentsService] Falling back to local doc lookup:", error.message);
      return getLocalDocs(orgId).find((d) => d.id === id) || null;
    }
    return data ? mapDbRowToDocument(data) : null;
  },

  computeMetrics(docs: BusinessDocument[]): DocumentMetrics {
    return docs.reduce<DocumentMetrics>(
      (acc, doc) => {
        if (doc.status === "cancelled") {
          acc.cancelledAmount += doc.grandTotal;
        } else {
          acc.totalAmount += doc.grandTotal;
          acc.paidAmount += doc.paidAmount;
          acc.unpaidAmount += doc.balanceDue;
        }
        acc.totalCount += 1;
        return acc;
      },
      { totalAmount: 0, paidAmount: 0, unpaidAmount: 0, cancelledAmount: 0, totalCount: 0 }
    );
  },

  async saveDocument(
    doc: Omit<BusinessDocument, "id"> & { id?: string },
    userId?: string,
    options?: {
      createInwardRequest?: boolean;
      skipInwardRequest?: boolean;
      isPrimarySeller?: boolean;
      catalogProducts?: Awaited<ReturnType<typeof productsService.list>>;
      skipStockAdjustment?: boolean;
      skipKhataEntry?: boolean;
    }
  ): Promise<BusinessDocument & { inwardRequestNumber?: string }> {
    const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
    if (isOffline || !isSupabaseConfigured) {
      await enqueueOfflineAction("SAVE_DOCUMENT", doc.organizationId, doc);
      const localDoc: BusinessDocument = {
        ...doc,
        id: doc.id || `offline_${Date.now()}`,
      };
      const existing = getLocalDocs(doc.organizationId);
      saveLocalDocs(doc.organizationId, [localDoc, ...existing]);
      notifyDocumentChange(doc.organizationId, doc.docType, "save");
      return localDoc;
    }

    const documentNumber =
      doc.documentNumber || (await this.nextNumber(doc.organizationId, doc.docType));

    const { data: savedRow, error: docErr } = await supabase
      .from("documents")
      .insert({
        ...buildDbDocumentPayload(doc, documentNumber),
        created_by: userId || null,
      })
      .select("*")
      .single();

    if (docErr || !savedRow) {
      throw new Error(docErr?.message || "Failed to save document");
    }

    if (doc.items.length > 0) {
      const lineRows = buildDbDocumentItemRows(
        savedRow.id,
        doc.organizationId,
        doc.items,
        doc.defaultTaxType || "exclusive"
      );

      const { error: itemsErr } = await supabase.from("document_items").insert(lineRows);
      if (itemsErr) {
        console.error("[documentsService] Failed inserting document_items:", itemsErr.message);
      }

      const shouldDeferToInward =
        doc.docType === "purchase_invoice" &&
        options?.createInwardRequest === true &&
        !options?.skipInwardRequest;

      // Stock impact for Sales / Purchases / Returns
      const stockMultiplier = getStockDirectionMultiplier(doc.docType);

      if (shouldDeferToInward) {
        const catalog =
          options?.catalogProducts ||
          (await productsService.list(doc.organizationId).catch(() => []));
        const createdInward = await inwardRequestsService
          .createFromPurchaseDocument(
            {
              ...doc,
              id: savedRow.id,
              documentNumber,
              created_at: savedRow.created_at,
            },
            catalog,
            Boolean(options?.isPrimarySeller),
            userId
          )
          .catch((err) => {
            console.warn("[documentsService] Inward request creation notice:", err);
            return null;
          });
        if (createdInward) {
          (savedRow as any).__inwardRequestNumber = createdInward.request_number;
        }
      } else if (stockMultiplier !== 0 && !options?.skipStockAdjustment) {
        const physicalItems = doc.items.filter((it) => it.itemKind !== "service");
        for (const it of physicalItems) {
          if (it.productId && it.quantity > 0) {
            await productsService.adjustStock(
              doc.organizationId,
              it.productId,
              stockMultiplier * it.quantity
            );
          }
        }
        // Best-effort two-way sync to Stockflow tracked items for primary seller
        void pushStockDeltasToStockflow(
          doc.organizationId,
          doc.docType,
          physicalItems,
          documentNumber
        );
      }
    }

    // Record Khata ledger entry for unpaid/partial invoices
    if (
      !options?.skipKhataEntry &&
      doc.partyId &&
      doc.balanceDue > 0 &&
      (doc.docType === "sales_invoice" || doc.docType === "purchase_invoice")
    ) {
      await partiesService.recordTransaction(
        doc.organizationId,
        {
          party_type: doc.docType === "purchase_invoice" ? "supplier" : "customer",
          party_id: doc.partyId,
          type: doc.docType === "purchase_invoice" ? "credit" : "debit",
          amount: doc.balanceDue,
          payment_mode: doc.paymentMethod || "Credit",
          description: `${doc.docType === "purchase_invoice" ? "Purchase" : "Sales"} Invoice #${documentNumber}`,
          reference_id: savedRow.id,
          reference_type: doc.docType,
        },
        userId
      );
    }

    const result: BusinessDocument & { inwardRequestNumber?: string } = {
      ...doc,
      id: savedRow.id,
      documentNumber,
      created_at: savedRow.created_at,
      inwardRequestNumber: (savedRow as any).__inwardRequestNumber,
    };

    notifyDocumentChange(doc.organizationId, doc.docType, "save");
    return result;
  },

  async updateDocument(
    orgId: string,
    id: string,
    doc: Omit<BusinessDocument, "id"> & { id?: string },
    userId?: string,
    options?: {
      previousDocument?: BusinessDocument | null;
      catalogProducts?: Awaited<ReturnType<typeof productsService.list>>;
      isPrimarySeller?: boolean;
      skipStockAdjustment?: boolean;
      skipKhataEntry?: boolean;
    }
  ): Promise<BusinessDocument> {
    if (!orgId || !id) {
      throw new Error("Organization and document ID are required to update a document.");
    }

    const nowIso = new Date().toISOString();
    const documentNumber = doc.documentNumber?.trim() || "1";
    const isOffline = typeof navigator !== "undefined" && !navigator.onLine;

    if (isOffline || !isSupabaseConfigured || id.startsWith("offline_")) {
      const existingList = getLocalDocs(orgId);
      const prev = existingList.find((d) => d.id === id);
      const updatedLocal: BusinessDocument = {
        ...doc,
        id,
        organizationId: orgId,
        documentNumber,
        created_at: prev?.created_at || doc.created_at || nowIso,
        updated_at: nowIso,
      };
      const nextList = prev
        ? existingList.map((d) => (d.id === id ? updatedLocal : d))
        : [updatedLocal, ...existingList];
      saveLocalDocs(orgId, nextList);
      notifyDocumentChange(orgId, doc.docType, "save");
      return updatedLocal;
    }

    const previousDoc =
      options?.previousDocument !== undefined
        ? options.previousDocument
        : await this.getDocumentById(orgId, id);

    const { data: updatedRow, error: updErr } = await supabase
      .from("documents")
      .update({
        ...buildDbDocumentPayload(doc, documentNumber),
        updated_at: nowIso,
      })
      .eq("id", id)
      .eq("org_id", orgId)
      .select("*")
      .single();

    if (updErr || !updatedRow) {
      throw new Error(updErr?.message || "Failed to update document");
    }

    const { error: delItemsErr } = await supabase
      .from("document_items")
      .delete()
      .eq("document_id", id)
      .eq("org_id", orgId);

    if (delItemsErr) {
      throw new Error(delItemsErr.message || "Failed to replace document line items");
    }

    if (doc.items.length > 0) {
      const lineRows = buildDbDocumentItemRows(
        id,
        orgId,
        doc.items,
        doc.defaultTaxType || "exclusive"
      );
      const { error: insItemsErr } = await supabase.from("document_items").insert(lineRows);
      if (insItemsErr) {
        throw new Error(insItemsErr.message || "Failed to save updated line items");
      }
    }

    // Reconcile net stock changes against the previous version unless deferred to an inward request
    const stockMultiplier = getStockDirectionMultiplier(doc.docType);
    if (stockMultiplier !== 0 && !options?.skipStockAdjustment) {
      let hasInwardRequest = false;
      if (doc.docType === "purchase_invoice") {
        const { data: inwardRow } = await supabase
          .from("inward_requests")
          .select("id")
          .eq("org_id", orgId)
          .eq("document_id", id)
          .maybeSingle();
        hasInwardRequest = Boolean(inwardRow?.id);
      }

      if (!hasInwardRequest) {
        const oldByProduct = new Map<string, { qty: number; item: DocumentLineItem }>();
        for (const it of (previousDoc?.items || []).filter((i) => i.itemKind !== "service")) {
          if (!it.productId) continue;
          const prev = oldByProduct.get(it.productId);
          oldByProduct.set(it.productId, {
            qty: (prev?.qty || 0) + Number(it.quantity || 0),
            item: prev?.item || it,
          });
        }

        const newByProduct = new Map<string, { qty: number; item: DocumentLineItem }>();
        for (const it of doc.items.filter((i) => i.itemKind !== "service")) {
          if (!it.productId) continue;
          const prev = newByProduct.get(it.productId);
          newByProduct.set(it.productId, {
            qty: (prev?.qty || 0) + Number(it.quantity || 0),
            item: prev?.item || it,
          });
        }

        const allProductIds = new Set([
          ...Array.from(oldByProduct.keys()),
          ...Array.from(newByProduct.keys()),
        ]);

        const forwardDeltaItems: DocumentLineItem[] = [];
        const reverseDeltaItems: DocumentLineItem[] = [];

        for (const pid of allProductIds) {
          const oldEntry = oldByProduct.get(pid);
          const newEntry = newByProduct.get(pid);
          const deltaQty = Number(((newEntry?.qty || 0) - (oldEntry?.qty || 0)).toFixed(3));
          if (deltaQty === 0) continue;

          await productsService.adjustStock(orgId, pid, stockMultiplier * deltaQty);
          const refItem = newEntry?.item || oldEntry?.item;
          if (refItem) {
            if (deltaQty > 0) {
              forwardDeltaItems.push({ ...refItem, quantity: deltaQty });
            } else {
              reverseDeltaItems.push({ ...refItem, quantity: Math.abs(deltaQty) });
            }
          }
        }

        if (forwardDeltaItems.length > 0) {
          void pushStockDeltasToStockflow(orgId, doc.docType, forwardDeltaItems, documentNumber);
        }
        if (reverseDeltaItems.length > 0) {
          void pushStockDeltasToStockflow(
            orgId,
            getReverseStockDocType(doc.docType),
            reverseDeltaItems,
            documentNumber
          );
        }
      }
    }

    // Reconcile Khata credit transaction for this invoice
    if (!options?.skipKhataEntry && (doc.docType === "sales_invoice" || doc.docType === "purchase_invoice")) {
      try {
        await supabase
          .from("credit_transactions")
          .delete()
          .eq("org_id", orgId)
          .eq("reference_id", id)
          .eq("reference_type", doc.docType);
      } catch {
        // ignore if no previous credit entry existed
      }

      if (doc.partyId && doc.balanceDue > 0) {
        await partiesService.recordTransaction(
          orgId,
          {
            party_type: doc.docType === "purchase_invoice" ? "supplier" : "customer",
            party_id: doc.partyId,
            type: doc.docType === "purchase_invoice" ? "credit" : "debit",
            amount: doc.balanceDue,
            payment_mode: doc.paymentMethod || "Credit",
            description: `${doc.docType === "purchase_invoice" ? "Purchase" : "Sales"} Invoice #${documentNumber}`,
            reference_id: id,
            reference_type: doc.docType,
          },
          userId
        );
      }
    }

    const result: BusinessDocument = {
      ...doc,
      id: updatedRow.id,
      organizationId: orgId,
      documentNumber,
      created_at: updatedRow.created_at,
      updated_at: updatedRow.updated_at || nowIso,
    };

    const existingLocal = getLocalDocs(orgId);
    if (existingLocal.some((d) => d.id === id)) {
      saveLocalDocs(
        orgId,
        existingLocal.map((d) => (d.id === id ? result : d))
      );
    }

    notifyDocumentChange(orgId, doc.docType, "save");
    return result;
  },

  async deleteDocument(orgId: string, id: string, docType: DocumentType): Promise<void> {
    if (!orgId || !id) return;

    const localRemaining = getLocalDocs(orgId).filter((d) => d.id !== id);
    saveLocalDocs(orgId, localRemaining);

    if (!isSupabaseConfigured || id.startsWith("offline_")) {
      notifyDocumentChange(orgId, docType, "delete");
      return;
    }

    const { error } = await supabase
      .from("documents")
      .delete()
      .eq("id", id)
      .eq("org_id", orgId);

    if (error) throw new Error(error.message);
    notifyDocumentChange(orgId, docType, "delete");
  },
};
