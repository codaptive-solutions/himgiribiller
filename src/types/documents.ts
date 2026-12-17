import type { EwayTransMode, EwayVehicleType } from "@/types/ewayBill";

export type SalesDocumentType =
  | "sales_invoice"
  | "quotation"
  | "proforma_invoice"
  | "delivery_challan"
  | "credit_note"
  | "sales_return"
  | "payment_in";

export type PurchaseDocumentType =
  | "purchase_invoice"
  | "debit_note"
  | "purchase_return"
  | "payment_out";

export type DocumentType = SalesDocumentType | PurchaseDocumentType;

export type DocumentStatus =
  | "paid"
  | "partial"
  | "unpaid"
  | "overdue"
  | "draft"
  | "cancelled"
  | "received"
  | "sent"
  | "converted";

export interface DocumentLineItem {
  id: string;
  productId?: string;
  productName: string;
  barcode?: string;
  sku?: string;
  hsn?: string;
  itemKind?: "finished" | "assembly" | "component" | "raw_material" | "general" | "service" | "tank";
  trackInStockflow?: boolean;
  steps?: number | null;
  stepRate?: number | null;
  litres?: number | null;
  litreRate?: number | null;
  pricingMode?: "manual" | "step_rate" | "litre_rate" | "party_price";
  quantity: number;
  unit: string;
  altUnit?: string;
  altQty?: number;
  altUnitConversion?: number;
  rate: number;
  taxType?: "exclusive" | "inclusive";
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface BusinessDocument {
  id: string;
  organizationId: string;
  docType: DocumentType;
  defaultTaxType?: "exclusive" | "inclusive";
  documentNumber: string;
  referenceNumber?: string;
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  returnReason?: string;
  partyId?: string;
  partyType?: "customer" | "supplier";
  partyName: string;
  partyPhone?: string;
  partyEmail?: string;
  partyGstin?: string;
  partyAddress?: string;
  billingAddress?: string;
  billingPincode?: string;
  placeOfSupply?: string;
  docDate: string;
  dueDate?: string;
  paymentTerms?: string;
  paymentMethod?: string;
  items: DocumentLineItem[];
  subtotal: number;
  discountTotal: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  roundOff: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  status: DocumentStatus;
  notes?: string;
  terms?: string;
  transportDetails?: {
    vehicleNumber?: string;
    transporterName?: string;
    transporterId?: string;
    lrNumber?: string;
    dispatchDate?: string;
    transMode?: EwayTransMode;
    distanceKm?: number;
    vehicleType?: EwayVehicleType;
    fromPincode?: string;
    toPincode?: string;
    ewayBillNo?: string;
    consolidatedEwayBillNo?: string;
  };
  martOrderId?: string;
  created_at: string;
  updated_at?: string;
}

export interface DocumentMetrics {
  totalAmount: number;
  paidAmount: number;
  unpaidAmount: number;
  cancelledAmount: number;
  totalCount: number;
}
