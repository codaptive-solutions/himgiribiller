export type EwaySupplyType = "O" | "I";

export type EwaySubSupplyType =
  | "1"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8";

export type EwayDocType = "INV" | "CHL" | "CNT" | "BIL";

/**
 * Official NIC e-Way Bill transport mode master codes:
 * - "1": Road
 * - "2": Rail
 * - "3": Air
 * - "4": Ship
 * - "5": In Transit
 * - "6": Metro Rail (Rule 138(2A) CGST Rules, effective Nov 1, 2026)
 */
export type EwayTransMode = "1" | "2" | "3" | "4" | "5" | "6";

export type EwayVehicleType = "R" | "O";

export type EwayBillStatus = "active" | "part_a_only" | "cancelled" | "expired";

export interface EwayItem {
  id?: string;
  productName: string;
  productDesc?: string;
  hsnCode: string;
  quantity: number;
  qtyUnit: string;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  cessRate?: number;
}

export interface EwayVehicleHistory {
  vehicleNo: string;
  fromPlace: string;
  fromState: string;
  transMode: EwayTransMode;
  transDocNo?: string;
  transDocDate?: string;
  reasonCode: string;
  reasonRemarks?: string;
  updatedAt: string;
}

export interface EwayBillRecord {
  id: string;
  organizationId: string;
  ewayBillNo: string;
  /** Consolidated EWB number (10-digit legacy or 11-digit from Jan 1, 2027) */
  consolidatedEwayBillNo?: string;
  isPortalVerified?: boolean;
  ewayBillDate: string;
  validUpto: string;
  status: EwayBillStatus;

  invoiceId?: string;
  docType: EwayDocType;
  docNo: string;
  docDate: string;
  supplyType: EwaySupplyType;
  subSupplyType: EwaySubSupplyType;
  subSupplyDesc?: string;

  fromGstin: string;
  fromTrdName: string;
  fromAddr1: string;
  fromPlace: string;
  fromPincode: string;
  fromStateCode: string;

  toGstin: string;
  toTrdName: string;
  toAddr1: string;
  toPlace: string;
  toPincode: string;
  toStateCode: string;

  totalValue: number;
  cgstValue: number;
  sgstValue: number;
  igstValue: number;
  cessValue: number;
  totInvValue: number;
  itemList: EwayItem[];

  transMode: EwayTransMode;
  transDistance: number;
  transporterId?: string;
  transporterName?: string;
  transDocNo?: string;
  transDocDate?: string;
  vehicleNo?: string;
  vehicleType: EwayVehicleType;

  vehicleHistory?: EwayVehicleHistory[];
  cancelReason?: string;
  cancelRemarks?: string;
  cancelledAt?: string;
  created_at: string;
  updated_at?: string;
}
