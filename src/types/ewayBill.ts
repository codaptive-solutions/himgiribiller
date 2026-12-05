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

export type EwayTransMode = "1" | "2" | "3" | "4";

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
