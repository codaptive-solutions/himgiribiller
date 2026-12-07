import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import {
  productsService,
  resolveProductItemKind,
  isComponentOrRawKind,
  isLadderItemKind,
  type ProductRecord,
} from "@/services/productsService";
import { approveInwardRequestInStockflow } from "@/lib/stockflowInventorySync";
import { generateSafeUuid } from "@/lib/utils";
import type { BusinessDocument } from "@/types/documents";
import type {
  InwardRequestDestination,
  InwardRequestLineItem,
  InwardRequestRecord,
  InwardRequestSourceType,
  InwardRequestStatus,
} from "@/types/inwardRequests";

const LOCAL_INWARD_PREFIX = "himgiri_biller_inward_requests_";

function getLocalInwardRequests(orgId: string): InwardRequestRecord[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_INWARD_PREFIX}${orgId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalInwardRequests(orgId: string, rows: InwardRequestRecord[]) {
  try {
    localStorage.setItem(`${LOCAL_INWARD_PREFIX}${orgId}`, JSON.stringify(rows));
  } catch {
    // ignore quota errors
  }
}

export function notifyInwardRequestsChanged(orgId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("himgiri_inward_changed", { detail: { orgId } }));
  }
}

export function computeNextInwardNumber(existingNumbers: string[]): string {
  const year = new Date().getFullYear();
  const prefix = `INW-${year}-`;
  let maxSeq = 0;
  for (const raw of existingNumbers) {
    const match = String(raw || "").match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

export function deriveInwardApprovalStatus(
  lines: Array<{ requestedQty: number; approvedQty: number; damagedQty?: number }>
): InwardRequestStatus {
  const totalApproved = lines.reduce((sum, l) => sum + Math.max(0, Number(l.approvedQty || 0)), 0);
  if (totalApproved <= 0) return "rejected";
  const allFull = lines.every(
    (l) =>
      Number(l.approvedQty || 0) >= Number(l.requestedQty || 0) &&
      Number(l.damagedQty || 0) === 0
  );
  return allFull ? "approved" : "partial";
}

function mapDbRowToInwardRequest(row: any): InwardRequestRecord {
  return {
    id: row.id,
    org_id: row.org_id,
    request_number: row.request_number,
    source_type: row.source_type || "manual_inward",
    destination: row.destination || "biller_local",
    document_id: row.document_id || null,
    document_number: row.document_number || "",
    supplier_id: row.supplier_id || null,
    supplier_name: row.supplier_name || "",
    items: Array.isArray(row.items) ? row.items : [],
    notes: row.notes || "",
    status: row.status || "pending",
    stockflow_synced: Boolean(row.stockflow_synced),
    stockflow_sync_error: row.stockflow_sync_error || "",
    reviewed_by: row.reviewed_by || null,
    reviewed_by_name: row.reviewed_by_name || "",
    reviewed_at: row.reviewed_at || null,
    created_by: row.created_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const inwardRequestsService = {
  async list(orgId: string): Promise<InwardRequestRecord[]> {
    if (!orgId) return [];
    const localRows = getLocalInwardRequests(orgId);
    if (!isSupabaseConfigured) return localRows;

    const { data, error } = await supabase
      .from("inventory_inward_requests")
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      console.warn("[inwardRequestsService] Falling back to local cache:", error.message);
      return localRows;
    }

    const mapped = (data || []).map(mapDbRowToInwardRequest);
    saveLocalInwardRequests(orgId, mapped);
    return mapped;
  },

  async nextRequestNumber(orgId: string): Promise<string> {
    const existing = await this.list(orgId).catch(() => []);
    return computeNextInwardNumber(existing.map((r) => r.request_number));
  },

  async createRequest(
    orgId: string,
    input: {
      sourceType: InwardRequestSourceType;
      destination?: InwardRequestDestination;
      documentId?: string | null;
      documentNumber?: string;
      supplierId?: string | null;
      supplierName?: string;
      notes?: string;
      items: Array<
        Omit<InwardRequestLineItem, "id" | "approvedQty"> & {
          id?: string;
          approvedQty?: number;
        }
      >;
    },
    userId?: string
  ): Promise<InwardRequestRecord> {
    const nowIso = new Date().toISOString();
    const requestNumber = await this.nextRequestNumber(orgId);

    const normalizedItems: InwardRequestLineItem[] = input.items
      .filter((it) => Number(it.requestedQty || 0) > 0)
      .map((it, idx) => ({
        id: it.id || `inw-item-${Date.now()}-${idx}`,
        productId: it.productId,
        stockflowItemId: it.stockflowItemId || null,
        productName: it.productName.trim(),
        sku: it.sku || "",
        hsn: it.hsn || "",
        unit: (it.unit || "PCS").toUpperCase(),
        itemKind: it.itemKind || "general",
        requestedQty: Number(it.requestedQty || 0),
        approvedQty: Number(it.approvedQty ?? it.requestedQty ?? 0),
        damagedQty: Number(it.damagedQty || 0),
        unitPrice: Number(it.unitPrice || 0),
        gstRate: Number(it.gstRate ?? 18),
        trackInStockflow: Boolean(it.trackInStockflow || it.stockflowItemId),
        remarks: it.remarks || "",
      }));

    if (normalizedItems.length === 0) {
      throw new Error("Add at least one physical item with quantity > 0.");
    }

    const destination: InwardRequestDestination =
      input.destination ||
      (normalizedItems.some(
        (it) =>
          it.trackInStockflow ||
          Boolean(it.stockflowItemId) ||
          isComponentOrRawKind(it.itemKind) ||
          isLadderItemKind(it.itemKind)
      )
        ? "stockflow_warehouse"
        : "biller_local");

    const localRecord: InwardRequestRecord = {
      id: generateSafeUuid(),
      org_id: orgId,
      request_number: requestNumber,
      source_type: input.sourceType,
      destination,
      document_id: input.documentId || null,
      document_number: input.documentNumber || "",
      supplier_id: input.supplierId || null,
      supplier_name: input.supplierName || "",
      items: normalizedItems,
      notes: input.notes || "",
      status: "pending",
      stockflow_synced: false,
      stockflow_sync_error: "",
      created_by: userId || null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      const existing = getLocalInwardRequests(orgId);
      saveLocalInwardRequests(orgId, [localRecord, ...existing]);
      notifyInwardRequestsChanged(orgId);
      return localRecord;
    }

    const { data, error } = await supabase
      .from("inventory_inward_requests")
      .insert({
        id: localRecord.id,
        org_id: orgId,
        request_number: requestNumber,
        source_type: input.sourceType,
        destination,
        document_id: input.documentId || null,
        document_number: input.documentNumber || "",
        supplier_id: input.supplierId || null,
        supplier_name: input.supplierName || "",
        items: normalizedItems,
        notes: input.notes || "",
        status: "pending",
        stockflow_synced: false,
        created_by: userId || null,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to create inward request");
    }

    const mapped = mapDbRowToInwardRequest(data);
    const existing = getLocalInwardRequests(orgId);
    saveLocalInwardRequests(orgId, [mapped, ...existing.filter((r) => r.id !== mapped.id)]);
    notifyInwardRequestsChanged(orgId);
    return mapped;
  },

  async createFromPurchaseDocument(
    doc: BusinessDocument,
    catalogProducts: ProductRecord[],
    isPrimarySeller: boolean,
    userId?: string
  ): Promise<InwardRequestRecord | null> {
    const productById = new Map(catalogProducts.map((p) => [p.id, p]));
    const physicalLines: Array<
      Omit<InwardRequestLineItem, "id" | "approvedQty"> & { id?: string }
    > = [];

    for (const it of doc.items) {
      const prod = it.productId ? productById.get(it.productId) : undefined;
      const itemKind = it.itemKind || resolveProductItemKind(prod);
      if (itemKind === "service" || Number(it.quantity || 0) <= 0) continue;

      const trackInStockflow = Boolean(
        isPrimarySeller &&
          (it.trackInStockflow ??
            prod?.track_in_stockflow ??
            prod?.stockflow_item_id ??
            isComponentOrRawKind(itemKind) ??
            isLadderItemKind(itemKind))
      );

      physicalLines.push({
        productId: it.productId || prod?.id,
        stockflowItemId: prod?.stockflow_item_id || null,
        productName: it.productName,
        sku: it.sku || prod?.sku || "",
        hsn: it.hsn || prod?.hsn_code || "",
        unit: it.unit || prod?.unit || "PCS",
        itemKind,
        requestedQty: Number(it.quantity),
        damagedQty: 0,
        unitPrice: Number(it.rate || 0),
        gstRate: Number(it.taxRate ?? 18),
        trackInStockflow,
      });
    }

    if (physicalLines.length === 0) return null;

    const destination: InwardRequestDestination =
      isPrimarySeller && physicalLines.some((l) => l.trackInStockflow)
        ? "stockflow_warehouse"
        : "biller_local";

    const hasNonLadderOnly = physicalLines.every(
      (l) => !isLadderItemKind(l.itemKind) && !isComponentOrRawKind(l.itemKind)
    );

    return this.createRequest(
      doc.organizationId,
      {
        sourceType: hasNonLadderOnly ? "non_ladder_inward" : "purchase_invoice",
        destination,
        documentId: doc.id,
        documentNumber: doc.documentNumber,
        supplierId: doc.partyId || null,
        supplierName: doc.partyName,
        notes: `Inward verification for Purchase Invoice #${doc.documentNumber}${
          doc.referenceNumber ? ` (Supplier Bill: ${doc.referenceNumber})` : ""
        }`,
        items: physicalLines,
      },
      userId
    );
  },

  async approveRequest(params: {
    orgId: string;
    request: InwardRequestRecord;
    lineDecisions: InwardRequestLineItem[];
    destinationOverride?: InwardRequestDestination;
    userId?: string;
    reviewerName?: string;
  }): Promise<InwardRequestRecord> {
    const { orgId, request, lineDecisions, destinationOverride, userId, reviewerName } = params;
    const destination = destinationOverride || request.destination;
    const nextStatus = deriveInwardApprovalStatus(lineDecisions);
    const nowIso = new Date().toISOString();

    const approvedLines = lineDecisions.filter((l) => Number(l.approvedQty || 0) > 0);
    let stockflowSynced = false;
    let stockflowSyncError = "";

    if (nextStatus !== "rejected" && approvedLines.length > 0) {
      if (destination === "stockflow_warehouse") {
        const sfRes = await approveInwardRequestInStockflow({
          orgId,
          requestId: request.id,
          requestNumber: request.request_number,
          supplierName: request.supplier_name,
          reference: request.document_number || request.request_number,
          items: approvedLines.map((l) => ({
            productId: l.productId,
            stockflowItemId: l.stockflowItemId,
            productName: l.productName,
            sku: l.sku,
            unit: l.unit,
            itemKind: l.itemKind,
            approvedQty: Number(l.approvedQty || 0),
            damagedQty: Number(l.damagedQty || 0),
            unitPrice: Number(l.unitPrice || 0),
          })),
        });

        if (!sfRes.ok) {
          stockflowSyncError = sfRes.error || "StockFlow sync failed";
          throw new Error(
            `Could not post inward to StockFlow warehouse (${stockflowSyncError}). You can switch destination to "Biller Local Only" if this item is not tracked in StockFlow.`
          );
        }

        stockflowSynced = true;
        // Also adjust any unlinked local items not returned by StockFlow
        const sfHandledProductIds = new Set(
          sfRes.results.map((r) => r.productId).filter(Boolean) as string[]
        );
        for (const l of approvedLines) {
          if (l.productId && !sfHandledProductIds.has(l.productId)) {
            await productsService.adjustStock(orgId, l.productId, Number(l.approvedQty || 0));
          }
        }
      } else {
        for (const l of approvedLines) {
          if (l.productId && Number(l.approvedQty || 0) > 0) {
            await productsService.adjustStock(orgId, l.productId, Number(l.approvedQty || 0));
          }
        }
      }
    }

    const updatedRecord: InwardRequestRecord = {
      ...request,
      destination,
      items: lineDecisions,
      status: nextStatus,
      stockflow_synced: stockflowSynced,
      stockflow_sync_error: stockflowSyncError,
      reviewed_by: userId || null,
      reviewed_by_name: reviewerName || "",
      reviewed_at: nowIso,
      updated_at: nowIso,
    };

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data, error } = await supabase
        .from("inventory_inward_requests")
        .update({
          destination,
          items: lineDecisions,
          status: nextStatus,
          stockflow_synced: stockflowSynced,
          stockflow_sync_error: stockflowSyncError,
          reviewed_by: userId || null,
          reviewed_by_name: reviewerName || "",
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", request.id)
        .eq("org_id", orgId)
        .select("*")
        .single();

      if (error) throw new Error(error.message);
      if (data) {
        const mapped = mapDbRowToInwardRequest(data);
        const existing = getLocalInwardRequests(orgId);
        saveLocalInwardRequests(
          orgId,
          existing.map((r) => (r.id === mapped.id ? mapped : r))
        );
        notifyInwardRequestsChanged(orgId);
        return mapped;
      }
    }

    const existing = getLocalInwardRequests(orgId);
    saveLocalInwardRequests(
      orgId,
      existing.map((r) => (r.id === updatedRecord.id ? updatedRecord : r))
    );
    notifyInwardRequestsChanged(orgId);
    return updatedRecord;
  },

  async rejectRequest(params: {
    orgId: string;
    request: InwardRequestRecord;
    reason?: string;
    userId?: string;
    reviewerName?: string;
  }): Promise<InwardRequestRecord> {
    const { orgId, request, reason, userId, reviewerName } = params;
    const nowIso = new Date().toISOString();
    const zeroedItems = request.items.map((it) => ({ ...it, approvedQty: 0 }));
    const nextNotes = reason ? `${request.notes ? `${request.notes}\n` : ""}Rejected: ${reason}` : request.notes;

    const updatedRecord: InwardRequestRecord = {
      ...request,
      items: zeroedItems,
      notes: nextNotes,
      status: "rejected",
      reviewed_by: userId || null,
      reviewed_by_name: reviewerName || "",
      reviewed_at: nowIso,
      updated_at: nowIso,
    };

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data, error } = await supabase
        .from("inventory_inward_requests")
        .update({
          items: zeroedItems,
          notes: nextNotes || "",
          status: "rejected",
          reviewed_by: userId || null,
          reviewed_by_name: reviewerName || "",
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", request.id)
        .eq("org_id", orgId)
        .select("*")
        .single();

      if (error) throw new Error(error.message);
      if (data) {
        const mapped = mapDbRowToInwardRequest(data);
        const existing = getLocalInwardRequests(orgId);
        saveLocalInwardRequests(
          orgId,
          existing.map((r) => (r.id === mapped.id ? mapped : r))
        );
        notifyInwardRequestsChanged(orgId);
        return mapped;
      }
    }

    const existing = getLocalInwardRequests(orgId);
    saveLocalInwardRequests(
      orgId,
      existing.map((r) => (r.id === updatedRecord.id ? updatedRecord : r))
    );
    notifyInwardRequestsChanged(orgId);
    return updatedRecord;
  },

  async deleteRequest(orgId: string, requestId: string): Promise<void> {
    if (!orgId || !requestId) return;
    const remaining = getLocalInwardRequests(orgId).filter((r) => r.id !== requestId);
    saveLocalInwardRequests(orgId, remaining);

    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from("inventory_inward_requests")
        .delete()
        .eq("id", requestId)
        .eq("org_id", orgId);
      if (error) throw new Error(error.message);
    }

    notifyInwardRequestsChanged(orgId);
  },
};
