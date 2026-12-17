import { isSupabaseConfigured } from "@/integrations/supabase/client";
import { documentsService, notifyDocumentChange } from "@/services/documentsService";
import { ewayBillService } from "@/services/ewayBillService";
import { inwardRequestsService } from "@/services/inwardRequestsService";
import {
  partiesService,
  type CreditTransactionRecord,
  type PartyRecord,
  type PartyType,
} from "@/services/partiesService";
import {
  notifyStockUpdated,
  productsService,
  resolveProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import type { BusinessDocument, DocumentLineItem, DocumentType } from "@/types/documents";
import {
  normalizeDateInput,
  normalizePhoneDigits,
  type BulkDuplicateMode,
  type BulkImportParseResult,
  type BulkRowIssue,
  type BulkWorkspaceDataset,
  type ParsedBulkDocumentRow,
} from "@/utils/bulkImportExport";

export interface BulkImportExecutionOptions {
  duplicateMode: BulkDuplicateMode;
  autoCreateMissingParties: boolean;
  autoCreateMissingProducts: boolean;
  adjustStockOnDocuments: boolean;
  recordKhataOnDocuments: boolean;
  skipInvalidRows: boolean;
  skipDuplicateKhataEntries: boolean;
  isHimgiriStore?: boolean;
  isStepRateEnabled?: boolean;
  isLitreRateEnabled?: boolean;
  userId?: string;
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface BulkImportProgress {
  processed: number;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  currentLabel?: string;
}

export interface BulkImportSummary {
  totalProcessed: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  runtimeIssues: BulkRowIssue[];
}

export interface BulkPreviewSummary {
  toCreate: number;
  toUpdate: number;
  toSkip: number;
  invalid: number;
  previewIssues: BulkRowIssue[];
}

function normText(val?: string | null): string {
  return (val || "").trim().toLowerCase();
}

export function findMatchingProduct(
  products: ProductRecord[],
  lookup: { sku?: string; barcode?: string; name?: string }
): ProductRecord | undefined {
  const sku = normText(lookup.sku);
  if (sku) {
    const bySku = products.find((p) => normText(p.sku) === sku);
    if (bySku) return bySku;
  }
  const barcode = normText(lookup.barcode);
  if (barcode) {
    const byBarcode = products.find((p) => normText(p.barcode) === barcode);
    if (byBarcode) return byBarcode;
  }
  const name = normText(lookup.name);
  if (name) {
    return products.find((p) => normText(p.name) === name);
  }
  return undefined;
}

export function findMatchingParty(
  customers: PartyRecord[],
  suppliers: PartyRecord[],
  lookup: { partyType?: PartyType; gstin?: string; phone?: string; name?: string }
): PartyRecord | undefined {
  const pool =
    lookup.partyType === "customer"
      ? customers
      : lookup.partyType === "supplier"
      ? suppliers
      : [...customers, ...suppliers];

  const gstin = (lookup.gstin || "").trim().toUpperCase();
  if (gstin) {
    const byGstin = pool.find((p) => (p.gstin || "").trim().toUpperCase() === gstin);
    if (byGstin) return byGstin;
  }

  const phone = normalizePhoneDigits(lookup.phone);
  if (phone && phone.length >= 7) {
    const byPhone = pool.find((p) => normalizePhoneDigits(p.phone) === phone);
    if (byPhone) return byPhone;
  }

  const name = normText(lookup.name);
  if (name) {
    return pool.find((p) => normText(p.name) === name);
  }
  return undefined;
}

function findMatchingDocument(
  docs: BusinessDocument[],
  docType: DocumentType,
  documentNumber: string
): BusinessDocument | undefined {
  const target = normText(documentNumber);
  if (!target) return undefined;
  return docs.find((d) => d.docType === docType && normText(d.documentNumber) === target);
}

function isDuplicateKhataTransaction(
  existingTxns: CreditTransactionRecord[],
  partyId: string,
  row: {
    type: "credit" | "debit" | "payment";
    amount: number;
    date: string;
    referenceId: string;
    referenceType: string;
    description: string;
  }
): boolean {
  return existingTxns.some((t) => {
    if (t.party_id !== partyId || t.type !== row.type || Number(t.amount) !== Number(row.amount)) {
      return false;
    }
    const isInvoiceRef =
      (t.reference_type === "sales_invoice" || t.reference_type === "purchase_invoice") &&
      t.reference_type === row.referenceType &&
      normText(t.description) === normText(row.description);
    if (isInvoiceRef) return true;

    return (
      normalizeDateInput(t.created_at) === row.date &&
      normText(t.reference_id) === normText(row.referenceId) &&
      (!row.description || normText(t.description) === normText(row.description))
    );
  });
}

function hasBlockingError(issues: BulkRowIssue[]): boolean {
  return issues.some((i) => i.severity === "error");
}

function generateUniqueSku(index: number): string {
  return `HL-${Date.now().toString(36).toUpperCase()}-${String(index + 1).padStart(3, "0")}`;
}

export const bulkOperationsService = {
  async loadWorkspaceDataset(
    orgId: string,
    orgMeta?: { name?: string; gstin?: string; state_code?: string } | null
  ): Promise<BulkWorkspaceDataset> {
    if (!orgId) return {};

    const [products, customers, suppliers, transactions, documents, inwardRequests] =
      await Promise.all([
        productsService.list(orgId).catch(() => []),
        partiesService.listCustomers(orgId).catch(() => []),
        partiesService.listSuppliers(orgId).catch(() => []),
        partiesService.listTransactions(orgId).catch(() => []),
        documentsService.listDocuments(orgId).catch(() => []),
        inwardRequestsService.list(orgId).catch(() => []),
      ]);

    const ewayBills = ewayBillService.getEwayBills(orgId);

    return {
      orgName: orgMeta?.name,
      sellerGstin: orgMeta?.gstin,
      sellerStateCode: orgMeta?.state_code,
      products,
      customers,
      suppliers,
      transactions,
      documents,
      inwardRequests,
      ewayBills,
    };
  },

  previewBulkImport(
    parsed: BulkImportParseResult,
    dataset: BulkWorkspaceDataset,
    options: Pick<
      BulkImportExecutionOptions,
      "duplicateMode" | "autoCreateMissingParties" | "skipDuplicateKhataEntries"
    >
  ): BulkPreviewSummary {
    const products = dataset.products || [];
    const customers = dataset.customers || [];
    const suppliers = dataset.suppliers || [];
    const documents = dataset.documents || [];
    const existingTxns = dataset.transactions || [];
    const previewIssues: BulkRowIssue[] = [];

    let toCreate = 0;
    let toUpdate = 0;
    let toSkip = 0;
    let invalid = 0;

    for (const row of parsed.products) {
      if (hasBlockingError(row.issues)) {
        invalid++;
        continue;
      }
      const existing = findMatchingProduct(products, row.data);
      if (existing) {
        if (options.duplicateMode === "skip") toSkip++;
        else if (options.duplicateMode === "upsert") toUpdate++;
        else toCreate++;
      } else {
        toCreate++;
      }
    }

    for (const row of parsed.parties) {
      if (hasBlockingError(row.issues)) {
        invalid++;
        continue;
      }
      const existing = findMatchingParty(customers, suppliers, {
        partyType: row.partyType,
        gstin: row.data.gstin,
        phone: row.data.phone,
        name: row.data.name,
      });
      if (existing) {
        if (options.duplicateMode === "skip") toSkip++;
        else if (options.duplicateMode === "upsert") toUpdate++;
        else toCreate++;
      } else {
        toCreate++;
      }
    }

    for (const row of parsed.balances) {
      if (hasBlockingError(row.issues)) {
        invalid++;
        continue;
      }
      const existing = findMatchingParty(customers, suppliers, {
        partyType: row.partyType,
        gstin: row.gstin,
        phone: row.phone,
        name: row.partyName,
      });
      if (existing) {
        toUpdate++;
      } else if (options.autoCreateMissingParties && row.partyName) {
        toCreate++;
        previewIssues.push({
          rowNumber: row.rowNumber,
          severity: "warning",
          field: "Party_Name",
          identifier: row.partyName,
          message: `Party "${row.partyName}" not found — will be created automatically.`,
        });
      } else {
        invalid++;
        previewIssues.push({
          rowNumber: row.rowNumber,
          severity: "error",
          field: "Party_Name",
          identifier: row.partyName,
          message: `Party "${row.partyName}" (${row.partyType}) does not exist. Enable "Auto-create missing parties" or import Parties first.`,
        });
      }
    }

    for (const row of parsed.documents) {
      if (hasBlockingError(row.issues)) {
        invalid++;
        continue;
      }
      const existing = row.autoGenerateNumber
        ? undefined
        : findMatchingDocument(documents, row.document.docType, row.document.documentNumber);
      if (existing) {
        if (options.duplicateMode === "skip") toSkip++;
        else if (options.duplicateMode === "upsert") toUpdate++;
        else toCreate++;
      } else {
        toCreate++;
      }
    }

    for (const row of parsed.khataTransactions) {
      if (hasBlockingError(row.issues)) {
        invalid++;
        continue;
      }
      const party = findMatchingParty(customers, suppliers, {
        partyType: row.partyType,
        gstin: row.gstin,
        phone: row.phone,
        name: row.partyName,
      });
      if (!party && !options.autoCreateMissingParties) {
        invalid++;
        previewIssues.push({
          rowNumber: row.rowNumber,
          severity: "error",
          field: "Party_Name",
          identifier: row.partyName,
          message: `Party "${row.partyName}" not found for Khata entry.`,
        });
        continue;
      }
      if (party && options.skipDuplicateKhataEntries) {
        if (isDuplicateKhataTransaction(existingTxns, party.id, row)) {
          toSkip++;
          continue;
        }
      }
      toCreate++;
    }

    return { toCreate, toUpdate, toSkip, invalid, previewIssues };
  },

  async executeBulkImport(
    orgId: string,
    parsed: BulkImportParseResult,
    dataset: BulkWorkspaceDataset,
    options: BulkImportExecutionOptions
  ): Promise<BulkImportSummary> {
    const products = [...(dataset.products || [])];
    const customers = [...(dataset.customers || [])];
    const suppliers = [...(dataset.suppliers || [])];
    const documents = [...(dataset.documents || [])];
    const transactions = [...(dataset.transactions || [])];

    const total =
      parsed.products.length +
      parsed.parties.length +
      parsed.balances.length +
      parsed.documents.length +
      parsed.khataTransactions.length;

    let processed = 0;
    let created = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    const runtimeIssues: BulkRowIssue[] = [];
    const changedDocTypes = new Set<DocumentType>();
    let productsTouched = false;

    const emitProgress = (currentLabel?: string) => {
      options.onProgress?.({
        processed,
        total,
        created,
        updated,
        skipped,
        failed,
        currentLabel,
      });
    };

    const usedDocKeys = new Set(
      documents.map((d) => `${d.docType}::${normText(d.documentNumber)}`)
    );

    const allocateUniqueDocNumber = async (docType: DocumentType): Promise<string> => {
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
      if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
        try {
          const candidate = await documentsService.nextNumber(orgId, docType);
          if (!usedDocKeys.has(`${docType}::${normText(candidate)}`)) {
            usedDocKeys.add(`${docType}::${normText(candidate)}`);
            return candidate;
          }
        } catch {
          // fallback below
        }
      }
      const yr = new Date().getFullYear();
      const prefix = prefixMap[docType] || "DOC";
      let seq = usedDocKeys.size + 1;
      while (true) {
        const candidate = `${prefix}-${yr}-${String(seq).padStart(3, "0")}`;
        const k = `${docType}::${normText(candidate)}`;
        if (!usedDocKeys.has(k)) {
          usedDocKeys.add(k);
          return candidate;
        }
        seq++;
      }
    };

    // -------------------------------------------------------------------------
    // 1. PRODUCTS
    // -------------------------------------------------------------------------
    for (let idx = 0; idx < parsed.products.length; idx++) {
      const row = parsed.products[idx];
      if (hasBlockingError(row.issues)) {
        if (options.skipInvalidRows) skipped++;
        else failed++;
        processed++;
        emitProgress(row.data.name);
        continue;
      }
      try {
        const existing = findMatchingProduct(products, row.data);
        if (existing) {
          if (options.duplicateMode === "skip") {
            skipped++;
          } else if (options.duplicateMode === "upsert") {
            const saved = await productsService.update(orgId, existing.id, row.data);
            const pos = products.findIndex((p) => p.id === existing.id);
            if (pos >= 0) products[pos] = saved;
            updated++;
            productsTouched = true;
          } else {
            const uniqueSku = row.data.sku
              ? `${row.data.sku}-${idx + 1}`
              : generateUniqueSku(idx);
            const saved = await productsService.create(orgId, {
              ...row.data,
              sku: uniqueSku,
            });
            products.push(saved);
            created++;
            productsTouched = true;
          }
        } else {
          const saved = await productsService.create(orgId, {
            ...row.data,
            sku: row.data.sku || generateUniqueSku(idx),
          });
          products.push(saved);
          created++;
          productsTouched = true;
        }
      } catch (err) {
        failed++;
        runtimeIssues.push({
          rowNumber: row.rowNumber,
          severity: "error",
          identifier: row.data.name,
          message: err instanceof Error ? err.message : "Failed to save product",
        });
      }
      processed++;
      emitProgress(row.data.name);
    }

    // -------------------------------------------------------------------------
    // 2. PARTIES (CUSTOMERS & SUPPLIERS)
    // -------------------------------------------------------------------------
    for (const row of parsed.parties) {
      if (hasBlockingError(row.issues)) {
        if (options.skipInvalidRows) skipped++;
        else failed++;
        processed++;
        emitProgress(row.data.name);
        continue;
      }
      try {
        const allowStepRate = options.isStepRateEnabled !== false;
        const allowLitreRate = options.isLitreRateEnabled ?? (options.isHimgiriStore !== false);
        const partyPayload = {
          ...row.data,
          ...(allowStepRate ? {} : { step_rate: undefined, step_rate_source: undefined }),
          ...(allowLitreRate ? {} : { litre_rate: undefined, litre_rate_source: undefined }),
        };
        const existing = findMatchingParty(customers, suppliers, {
          partyType: row.partyType,
          gstin: row.data.gstin,
          phone: row.data.phone,
          name: row.data.name,
        });
        if (existing) {
          if (options.duplicateMode === "skip") {
            skipped++;
          } else if (options.duplicateMode === "upsert") {
            const saved =
              row.partyType === "supplier"
                ? await partiesService.updateSupplier(orgId, existing.id, partyPayload)
                : await partiesService.updateCustomer(orgId, existing.id, partyPayload);
            const list = row.partyType === "supplier" ? suppliers : customers;
            const pos = list.findIndex((p) => p.id === existing.id);
            if (pos >= 0) list[pos] = saved;
            updated++;
          } else {
            const saved =
              row.partyType === "supplier"
                ? await partiesService.createSupplier(orgId, partyPayload)
                : await partiesService.createCustomer(orgId, partyPayload);
            (row.partyType === "supplier" ? suppliers : customers).push(saved);
            created++;
          }
        } else {
          const saved =
            row.partyType === "supplier"
              ? await partiesService.createSupplier(orgId, partyPayload)
              : await partiesService.createCustomer(orgId, partyPayload);
          (row.partyType === "supplier" ? suppliers : customers).push(saved);
          created++;
        }
      } catch (err) {
        failed++;
        runtimeIssues.push({
          rowNumber: row.rowNumber,
          severity: "error",
          identifier: row.data.name,
          message: err instanceof Error ? err.message : "Failed to save party",
        });
      }
      processed++;
      emitProgress(row.data.name);
    }

    // -------------------------------------------------------------------------
    // 3. PARTY BALANCES (OPENING BALANCE & CREDIT LIMIT UPDATES)
    // -------------------------------------------------------------------------
    for (const row of parsed.balances) {
      if (hasBlockingError(row.issues)) {
        if (options.skipInvalidRows) skipped++;
        else failed++;
        processed++;
        emitProgress(row.partyName);
        continue;
      }
      try {
        const existing = findMatchingParty(customers, suppliers, {
          partyType: row.partyType,
          gstin: row.gstin,
          phone: row.phone,
          name: row.partyName,
        });

        const patch: Partial<PartyRecord> = {
          opening_balance: row.openingBalance,
          balance_type: row.balanceType,
          ...(row.creditLimit !== undefined ? { credit_limit: row.creditLimit } : {}),
          ...(options.isStepRateEnabled !== false && row.stepRate !== undefined
            ? { step_rate: row.stepRate, step_rate_source: "manual" }
            : {}),
          ...((options.isLitreRateEnabled ?? options.isHimgiriStore !== false) &&
          row.litreRate !== undefined
            ? { litre_rate: row.litreRate, litre_rate_source: "manual" }
            : {}),
        };

        if (existing) {
          const saved =
            existing.party_type === "supplier"
              ? await partiesService.updateSupplier(orgId, existing.id, patch)
              : await partiesService.updateCustomer(orgId, existing.id, patch);
          const list = existing.party_type === "supplier" ? suppliers : customers;
          const pos = list.findIndex((p) => p.id === existing.id);
          if (pos >= 0) list[pos] = saved;
          updated++;
        } else if (options.autoCreateMissingParties && row.partyName) {
          const input = {
            name: row.partyName,
            phone: row.phone,
            gstin: row.gstin,
            ...patch,
          };
          const saved =
            row.partyType === "supplier"
              ? await partiesService.createSupplier(orgId, input)
              : await partiesService.createCustomer(orgId, input);
          (row.partyType === "supplier" ? suppliers : customers).push(saved);
          created++;
        } else {
          failed++;
          runtimeIssues.push({
            rowNumber: row.rowNumber,
            severity: "error",
            identifier: row.partyName,
            message: `Party "${row.partyName}" (${row.partyType}) was not found.`,
          });
        }
      } catch (err) {
        failed++;
        runtimeIssues.push({
          rowNumber: row.rowNumber,
          severity: "error",
          identifier: row.partyName,
          message: err instanceof Error ? err.message : "Failed to update balance",
        });
      }
      processed++;
      emitProgress(row.partyName);
    }

    // -------------------------------------------------------------------------
    // 4. DOCUMENTS (SALES INVOICES, PURCHASE INVOICES, OTHER VOUCHERS)
    // -------------------------------------------------------------------------
    for (let dIdx = 0; dIdx < parsed.documents.length; dIdx++) {
      const entry: ParsedBulkDocumentRow = parsed.documents[dIdx];
      const doc = entry.document;
      const label = doc.documentNumber || doc.partyName;

      if (hasBlockingError(entry.issues)) {
        if (options.skipInvalidRows) skipped++;
        else failed++;
        processed++;
        emitProgress(label);
        continue;
      }

      try {
        // Resolve or auto-create Party
        const targetPartyType: PartyType =
          doc.partyType || (doc.docType.startsWith("purchase") || doc.docType === "debit_note" || doc.docType === "payment_out" ? "supplier" : "customer");

        let matchedParty = findMatchingParty(customers, suppliers, {
          partyType: targetPartyType,
          gstin: doc.partyGstin,
          phone: doc.partyPhone,
          name: doc.partyName,
        });

        if (!matchedParty && options.autoCreateMissingParties && doc.partyName) {
          const partyInput = {
            name: doc.partyName,
            phone: doc.partyPhone || "",
            email: doc.partyEmail || "",
            gstin: doc.partyGstin || "",
            address: doc.partyAddress || "",
            pincode: doc.billingPincode || "",
            balance_type: (targetPartyType === "supplier" ? "payable" : "receivable") as
              | "receivable"
              | "payable",
          };
          matchedParty =
            targetPartyType === "supplier"
              ? await partiesService.createSupplier(orgId, partyInput)
              : await partiesService.createCustomer(orgId, partyInput);
          (targetPartyType === "supplier" ? suppliers : customers).push(matchedParty);
        }

        // Resolve or auto-create Products for line items
        const resolvedItems: DocumentLineItem[] = [];
        for (let iIdx = 0; iIdx < doc.items.length; iIdx++) {
          const item = doc.items[iIdx];
          let matchedProd = findMatchingProduct(products, {
            sku: item.sku,
            barcode: item.barcode,
            name: item.productName,
          });

          if (!matchedProd && options.autoCreateMissingProducts && item.productName) {
            const isPurchaseDoc = doc.docType.startsWith("purchase") || doc.docType === "debit_note";
            matchedProd = await productsService.create(orgId, {
              name: item.productName,
              sku: item.sku || generateUniqueSku(products.length + iIdx),
              barcode: item.barcode || "",
              hsn_code: item.hsn || "76169990",
              item_kind: item.itemKind,
              unit: item.unit || "PCS",
              steps: item.steps ?? null,
              ...(item.litres != null ? { litres: item.litres } : {}),
              purchase_price: isPurchaseDoc ? item.rate : 0,
              selling_price: isPurchaseDoc ? 0 : item.rate,
              gst_rate: item.taxRate,
              stock_quantity: 0,
            });
            products.push(matchedProd);
            productsTouched = true;
          }

          resolvedItems.push({
            ...item,
            productId: matchedProd?.id || item.productId,
            sku: item.sku || matchedProd?.sku,
            barcode: item.barcode || matchedProd?.barcode,
            hsn: item.hsn || matchedProd?.hsn_code,
            itemKind: item.itemKind || (matchedProd ? resolveProductItemKind(matchedProd) : undefined),
            trackInStockflow: matchedProd?.track_in_stockflow ?? item.trackInStockflow,
          });
        }

        const existingDoc = entry.autoGenerateNumber
          ? undefined
          : findMatchingDocument(documents, doc.docType, doc.documentNumber);

        let finalDocNumber = doc.documentNumber;
        let shouldUpdateExisting = false;

        if (entry.autoGenerateNumber) {
          finalDocNumber = await allocateUniqueDocNumber(doc.docType);
        } else if (existingDoc) {
          if (options.duplicateMode === "skip") {
            skipped++;
            processed++;
            emitProgress(label);
            continue;
          }
          if (options.duplicateMode === "upsert") {
            shouldUpdateExisting = true;
          } else {
            finalDocNumber = await allocateUniqueDocNumber(doc.docType);
          }
        } else {
          usedDocKeys.add(`${doc.docType}::${normText(finalDocNumber)}`);
        }

        const fullDoc: Omit<BusinessDocument, "id"> = {
          ...doc,
          organizationId: orgId,
          documentNumber: finalDocNumber,
          partyId: matchedParty?.id || doc.partyId,
          partyType: targetPartyType,
          partyPhone: doc.partyPhone || matchedParty?.phone || undefined,
          partyEmail: doc.partyEmail || matchedParty?.email || undefined,
          partyGstin: doc.partyGstin || matchedParty?.gstin || undefined,
          partyAddress: doc.partyAddress || matchedParty?.address || undefined,
          items: resolvedItems,
        };

        if (shouldUpdateExisting && existingDoc) {
          const savedDoc = await documentsService.updateDocument(
            orgId,
            existingDoc.id,
            fullDoc,
            options.userId,
            {
              previousDocument: existingDoc,
              catalogProducts: products,
              skipStockAdjustment: !options.adjustStockOnDocuments,
              skipKhataEntry: !options.recordKhataOnDocuments,
            }
          );
          const pos = documents.findIndex((d) => d.id === existingDoc.id);
          if (pos >= 0) documents[pos] = savedDoc;
          updated++;
        } else {
          const savedDoc = await documentsService.saveDocument(fullDoc, options.userId, {
            skipInwardRequest: true,
            catalogProducts: products,
            skipStockAdjustment: !options.adjustStockOnDocuments,
            skipKhataEntry: !options.recordKhataOnDocuments,
          });
          documents.push(savedDoc);

          // Mirror local-mode stock & Khata effects when Supabase isn't configured
          if (!isSupabaseConfigured) {
            if (options.adjustStockOnDocuments) {
              const mult =
                fullDoc.docType === "sales_invoice" || fullDoc.docType === "purchase_return"
                  ? -1
                  : fullDoc.docType === "purchase_invoice" || fullDoc.docType === "sales_return"
                  ? 1
                  : 0;
              if (mult !== 0) {
                for (const it of fullDoc.items.filter((i) => i.itemKind !== "service")) {
                  if (it.productId && it.quantity > 0) {
                    await productsService.adjustStock(orgId, it.productId, mult * it.quantity);
                  }
                }
                productsTouched = true;
              }
            }
            if (
              options.recordKhataOnDocuments &&
              fullDoc.partyId &&
              fullDoc.balanceDue > 0 &&
              (fullDoc.docType === "sales_invoice" || fullDoc.docType === "purchase_invoice")
            ) {
              const txn = await partiesService.recordTransaction(
                orgId,
                {
                  party_type: fullDoc.docType === "purchase_invoice" ? "supplier" : "customer",
                  party_id: fullDoc.partyId,
                  type: fullDoc.docType === "purchase_invoice" ? "credit" : "debit",
                  amount: fullDoc.balanceDue,
                  payment_mode: fullDoc.paymentMethod || "Credit",
                  description: `${fullDoc.docType === "purchase_invoice" ? "Purchase" : "Sales"} Invoice #${finalDocNumber}`,
                  reference_id: savedDoc.id,
                  reference_type: fullDoc.docType,
                  created_at: `${fullDoc.docDate}T10:00:00.000Z`,
                },
                options.userId
              );
              transactions.push(txn);
            }
          } else if (options.recordKhataOnDocuments && fullDoc.partyId && fullDoc.balanceDue > 0) {
            // Keep in-memory transactions list aware for subsequent full_backup Khata deduplication
            transactions.push({
              id: `doc-khata-${savedDoc.id}`,
              org_id: orgId,
              party_type: fullDoc.docType === "purchase_invoice" ? "supplier" : "customer",
              party_id: fullDoc.partyId,
              type: fullDoc.docType === "purchase_invoice" ? "credit" : "debit",
              amount: fullDoc.balanceDue,
              payment_mode: fullDoc.paymentMethod || "Credit",
              description: `${fullDoc.docType === "purchase_invoice" ? "Purchase" : "Sales"} Invoice #${finalDocNumber}`,
              reference_id: savedDoc.id,
              reference_type: fullDoc.docType,
              created_at: savedDoc.created_at,
            });
          }

          created++;
        }

        changedDocTypes.add(fullDoc.docType);
      } catch (err) {
        failed++;
        runtimeIssues.push({
          rowNumber: entry.rowNumber,
          severity: "error",
          identifier: label,
          message: err instanceof Error ? err.message : "Failed to save document",
        });
      }
      processed++;
      emitProgress(label);
    }

    // -------------------------------------------------------------------------
    // 5. KHATA / BALANCE TRANSACTIONS
    // -------------------------------------------------------------------------
    for (const row of parsed.khataTransactions) {
      if (hasBlockingError(row.issues)) {
        if (options.skipInvalidRows) skipped++;
        else failed++;
        processed++;
        emitProgress(row.partyName);
        continue;
      }
      try {
        let party = findMatchingParty(customers, suppliers, {
          partyType: row.partyType,
          gstin: row.gstin,
          phone: row.phone,
          name: row.partyName,
        });

        if (!party && options.autoCreateMissingParties && row.partyName) {
          const targetType = row.partyType || "customer";
          const input = {
            name: row.partyName,
            phone: row.phone,
            gstin: row.gstin,
          };
          party =
            targetType === "supplier"
              ? await partiesService.createSupplier(orgId, input)
              : await partiesService.createCustomer(orgId, input);
          (targetType === "supplier" ? suppliers : customers).push(party);
        }

        if (!party) {
          failed++;
          runtimeIssues.push({
            rowNumber: row.rowNumber,
            severity: "error",
            identifier: row.partyName,
            message: `Party "${row.partyName}" was not found for Khata entry.`,
          });
          processed++;
          emitProgress(row.partyName);
          continue;
        }

        if (options.skipDuplicateKhataEntries) {
          if (isDuplicateKhataTransaction(transactions, party.id, row)) {
            skipped++;
            processed++;
            emitProgress(row.partyName);
            continue;
          }
        }

        const savedTxn = await partiesService.recordTransaction(
          orgId,
          {
            party_type: party.party_type,
            party_id: party.id,
            type: row.type,
            amount: row.amount,
            payment_mode: row.paymentMode,
            description: row.description,
            reference_id: row.referenceId,
            reference_type: row.referenceType,
            created_at: `${row.date}T10:00:00.000Z`,
          },
          options.userId
        );
        transactions.push(savedTxn);
        created++;
      } catch (err) {
        failed++;
        runtimeIssues.push({
          rowNumber: row.rowNumber,
          severity: "error",
          identifier: row.partyName,
          message: err instanceof Error ? err.message : "Failed to save Khata transaction",
        });
      }
      processed++;
      emitProgress(row.partyName);
    }

    if (productsTouched) {
      notifyStockUpdated(orgId);
    }
    for (const dt of changedDocTypes) {
      notifyDocumentChange(orgId, dt, "save");
    }

    return {
      totalProcessed: processed,
      created,
      updated,
      skipped,
      failed,
      runtimeIssues,
    };
  },
};
