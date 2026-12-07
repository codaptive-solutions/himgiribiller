import type { ProductItemKind } from "@/services/productsService";

export type InwardRequestSourceType =
  | "purchase_invoice"
  | "manual_inward"
  | "non_ladder_inward";

export type InwardRequestDestination = "biller_local" | "stockflow_warehouse";

export type InwardRequestStatus = "pending" | "approved" | "partial" | "rejected";

export interface InwardRequestLineItem {
  id: string;
  productId?: string;
  stockflowItemId?: string | null;
  productName: string;
  sku?: string;
  hsn?: string;
  unit: string;
  itemKind: ProductItemKind;
  requestedQty: number;
  approvedQty: number;
  damagedQty?: number;
  unitPrice: number;
  gstRate: number;
  trackInStockflow?: boolean;
  remarks?: string;
}

export interface InwardRequestRecord {
  id: string;
  org_id: string;
  request_number: string;
  source_type: InwardRequestSourceType;
  destination: InwardRequestDestination;
  document_id?: string | null;
  document_number?: string;
  supplier_id?: string | null;
  supplier_name?: string;
  items: InwardRequestLineItem[];
  notes?: string;
  status: InwardRequestStatus;
  stockflow_synced: boolean;
  stockflow_sync_error?: string;
  reviewed_by?: string | null;
  reviewed_by_name?: string;
  reviewed_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}
