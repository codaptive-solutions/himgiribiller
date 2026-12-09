import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { STORE_METADATA } from "@/config/brand";
import type { BusinessDocument, DocumentType } from "@/types/documents";
import type { OrgData } from "@/hooks/useOrganization";
import { buildEwayBillJsonPayload } from "@/utils/gstExport";
import {
  resolveEwayBillStatus,
  validateOptionalConsolidatedEwbNumber,
  validateOptionalEwbNumber,
  validateTransportForMode,
} from "@/utils/ewayBillValidation";
import type {
  EwayBillRecord,
  EwayBillStatus,
  EwayDocType,
  EwaySubSupplyType,
  EwayTransMode,
  EwayVehicleHistory,
  EwayVehicleType,
} from "@/types/ewayBill";

const EWAY_STORAGE_PREFIX = "himgiri_biller_eway_bills_";

export function calculateEwayBillValidity(
  distanceKm: number,
  vehicleType: EwayVehicleType = "R",
  startDate: Date = new Date()
): { validDays: number; expiryDate: Date } {
  const safeDistance = Math.max(1, distanceKm || 1);
  const validDays =
    vehicleType === "O" ? Math.ceil(safeDistance / 20) : Math.ceil(safeDistance / 200);

  const expiry = new Date(startDate);
  expiry.setDate(expiry.getDate() + validDays);
  expiry.setHours(23, 59, 59, 999);
  return { validDays, expiryDate: expiry };
}

export function estimatePincodeDistance(fromPin: string, toPin: string): number {
  const cleanFrom = fromPin.trim().replace(/\D/g, "");
  const cleanTo = toPin.trim().replace(/\D/g, "");

  if (cleanFrom.length !== 6 || cleanTo.length !== 6) return 100;
  if (cleanFrom === cleanTo) return 15;

  const prefixFrom = cleanFrom.slice(0, 2);
  const prefixTo = cleanTo.slice(0, 2);

  if (prefixFrom === prefixTo) {
    const diff = Math.abs(parseInt(cleanFrom, 10) - parseInt(cleanTo, 10));
    return Math.min(280, Math.max(25, Math.round(diff * 0.15)));
  }

  const zoneDiff = Math.abs(parseInt(prefixFrom, 10) - parseInt(prefixTo, 10));
  return Math.min(2400, Math.max(180, zoneDiff * 95 + 120));
}

function mapDocType(docType: DocumentType): EwayDocType {
  if (docType === "delivery_challan") return "CHL";
  if (docType === "credit_note" || docType === "sales_return") return "CNT";
  return "INV";
}

function mapSubSupply(docType: DocumentType): EwaySubSupplyType {
  if (docType === "sales_return" || docType === "credit_note") return "7";
  if (docType === "delivery_challan") return "8";
  return "1";
}

function extractPin(raw?: string | null, fallback = "201306"): string {
  const match = (raw || "").match(/\b([1-9]\d{5})\b/);
  if (match) return match[1];
  const digits = (raw || "").replace(/\D/g, "");
  return digits.length === 6 ? digits : fallback;
}

export function buildDraftFromDocument(
  doc: BusinessDocument,
  org?: OrgData | null
): Omit<EwayBillRecord, "id" | "created_at"> {
  const fromGstin = (org?.gstin || STORE_METADATA.gstNumber).trim().toUpperCase();
  const fromStateCode =
    org?.state_code || (/^\d{2}/.test(fromGstin) ? fromGstin.slice(0, 2) : STORE_METADATA.stateCode);
  const fromPincode =
    doc.transportDetails?.fromPincode ||
    org?.pincode ||
    extractPin(org?.address, STORE_METADATA.addressDetails.pincode);

  const cleanToGstin = (doc.partyGstin || "").trim().toUpperCase();
  const toGstin = cleanToGstin.length >= 15 ? cleanToGstin : "URP";
  const toStateCode = /^\d{2}/.test(cleanToGstin)
    ? cleanToGstin.slice(0, 2)
    : (doc.placeOfSupply || "").slice(0, 2) || fromStateCode;
  const toPincode =
    doc.transportDetails?.toPincode ||
    doc.billingPincode ||
    extractPin(doc.partyAddress, fromPincode);

  const distanceKm =
    doc.transportDetails?.distanceKm || estimatePincodeDistance(fromPincode, toPincode);
  const vehicleType: EwayVehicleType = doc.transportDetails?.vehicleType || "R";
  const { expiryDate } = calculateEwayBillValidity(distanceKm, vehicleType);
  const vehicleNo = (doc.transportDetails?.vehicleNumber || "").replace(/\s+/g, "").toUpperCase();
  const transMode: EwayTransMode = doc.transportDetails?.transMode || "1";
  const transDocNo = doc.transportDetails?.lrNumber?.trim() || undefined;
  const ebn = (doc.transportDetails?.ewayBillNo || "").trim();
  const cewb = (doc.transportDetails?.consolidatedEwayBillNo || "").trim() || undefined;
  const isInterState = doc.igstTotal > 0 || toStateCode !== fromStateCode;

  return {
    organizationId: doc.organizationId,
    ewayBillNo: ebn || `DRAFT-${doc.documentNumber.replace(/[^A-Za-z0-9]/g, "")}`,
    consolidatedEwayBillNo: cewb,
    isPortalVerified: Boolean(ebn),
    ewayBillDate: new Date().toISOString(),
    validUpto: expiryDate.toISOString(),
    status: resolveEwayBillStatus({ transMode, vehicleNo, transDocNo }),
    invoiceId: doc.id,
    docType: mapDocType(doc.docType),
    docNo: doc.documentNumber,
    docDate: doc.docDate,
    supplyType: "O",
    subSupplyType: mapSubSupply(doc.docType),
    subSupplyDesc: doc.docType === "delivery_challan" ? "Challan Supply" : "",
    fromGstin,
    fromTrdName: org?.legal_name || org?.name || STORE_METADATA.legalName,
    fromAddr1: org?.address || STORE_METADATA.address,
    fromPlace: org?.city || STORE_METADATA.addressDetails.city,
    fromPincode,
    fromStateCode,
    toGstin,
    toTrdName: doc.partyName || "Buyer",
    toAddr1: doc.billingAddress || doc.partyAddress || "Customer Address",
    toPlace: (doc.placeOfSupply || "").split("-")[1]?.trim() || "Destination",
    toPincode,
    toStateCode,
    totalValue: Number(doc.taxableTotal || 0),
    cgstValue: Number(doc.cgstTotal || 0),
    sgstValue: Number(doc.sgstTotal || 0),
    igstValue: Number(doc.igstTotal || 0),
    cessValue: 0,
    totInvValue: Number(doc.grandTotal || 0),
    itemList: doc.items.map((it) => {
      const rate = Number(it.taxRate || 18);
      return {
        id: it.id,
        productName: it.productName,
        productDesc: it.productName,
        hsnCode: it.hsn || STORE_METADATA.hsnDefaults.aluminium,
        quantity: Number(it.quantity || 1),
        qtyUnit: (it.unit || "PCS").toUpperCase(),
        taxableAmount: Number(it.taxableAmount || 0),
        cgstRate: isInterState ? 0 : Number((rate / 2).toFixed(2)),
        cgstAmount: Number(it.cgstAmount || 0),
        sgstRate: isInterState ? 0 : Number((rate / 2).toFixed(2)),
        sgstAmount: Number(it.sgstAmount || 0),
        igstRate: isInterState ? rate : 0,
        igstAmount: Number(it.igstAmount || 0),
        cessRate: 0,
      };
    }),
    transMode,
    transDistance: distanceKm,
    transporterId: doc.transportDetails?.transporterId,
    transporterName: doc.transportDetails?.transporterName,
    transDocNo,
    transDocDate: doc.transportDetails?.dispatchDate || doc.docDate,
    vehicleNo: vehicleNo || undefined,
    vehicleType,
  };
}

export function buildNicJsonFromEwayRecords(records: EwayBillRecord[]) {
  if (records.length === 0) return { version: "1.0.0421" as const, billLists: [] };

  const asDocs: BusinessDocument[] = records.map((r) => ({
    id: r.invoiceId || r.id,
    organizationId: r.organizationId,
    docType:
      r.docType === "CHL"
        ? "delivery_challan"
        : r.docType === "CNT"
        ? "credit_note"
        : "sales_invoice",
    documentNumber: r.docNo,
    partyName: r.toTrdName,
    partyGstin: r.toGstin === "URP" ? "" : r.toGstin,
    partyAddress: r.toAddr1,
    billingAddress: r.toAddr1,
    billingPincode: r.toPincode,
    placeOfSupply: `${r.toStateCode.padStart(2, "0")}-${r.toPlace}`,
    docDate: r.docDate,
    items: r.itemList.map((it, idx) => ({
      id: it.id || `ewb-item-${idx}`,
      productName: it.productName,
      hsn: it.hsnCode,
      quantity: it.quantity,
      unit: it.qtyUnit,
      rate: it.quantity > 0 ? it.taxableAmount / it.quantity : it.taxableAmount,
      discountPercent: 0,
      discountAmount: 0,
      taxRate: it.igstRate > 0 ? it.igstRate : it.cgstRate + it.sgstRate,
      taxableAmount: it.taxableAmount,
      cgstAmount: it.cgstAmount,
      sgstAmount: it.sgstAmount,
      igstAmount: it.igstAmount,
      lineTotal: it.taxableAmount + it.cgstAmount + it.sgstAmount + it.igstAmount,
    })),
    subtotal: r.totalValue,
    discountTotal: 0,
    taxableTotal: r.totalValue,
    cgstTotal: r.cgstValue,
    sgstTotal: r.sgstValue,
    igstTotal: r.igstValue,
    taxTotal: r.cgstValue + r.sgstValue + r.igstValue,
    roundOff: 0,
    grandTotal: r.totInvValue,
    paidAmount: 0,
    balanceDue: r.totInvValue,
    status: r.status === "cancelled" ? "cancelled" : "unpaid",
    transportDetails: {
      vehicleNumber: r.vehicleNo,
      transporterName: r.transporterName,
      transporterId: r.transporterId,
      lrNumber: r.transDocNo,
      dispatchDate: r.transDocDate,
      transMode: r.transMode,
      distanceKm: r.transDistance,
      vehicleType: r.vehicleType,
      fromPincode: r.fromPincode,
      toPincode: r.toPincode,
      ewayBillNo: r.isPortalVerified ? r.ewayBillNo : undefined,
      consolidatedEwayBillNo: r.consolidatedEwayBillNo,
    },
    created_at: r.created_at,
  }));

  const first = records[0];
  return buildEwayBillJsonPayload(
    {
      gstin: first.fromGstin,
      legalName: first.fromTrdName,
      address: first.fromAddr1,
      city: first.fromPlace,
      stateCode: first.fromStateCode,
      pincode: first.fromPincode,
    },
    asDocs
  );
}

export function downloadEwayRecordsJson(records: EwayBillRecord[], filename?: string): number {
  const payload = buildNicJsonFromEwayRecords(records);
  if (payload.billLists.length === 0) return 0;

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download =
    filename ||
    (records.length === 1
      ? `EWayBill_${records[0].docNo.replace(/[^A-Za-z0-9_-]/g, "_")}.json`
      : `EWayBill_Bulk_${new Date().toISOString().split("T")[0]}.json`);
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return payload.billLists.length;
}

export const ewayBillService = {
  getEwayBills(orgId: string): EwayBillRecord[] {
    if (!orgId) return [];
    try {
      const raw = localStorage.getItem(`${EWAY_STORAGE_PREFIX}${orgId}`);
      if (!raw) return [];
      const list: EwayBillRecord[] = JSON.parse(raw);
      const now = Date.now();
      return list.map((b) => {
        if (b.status === "active" && b.validUpto && now > new Date(b.validUpto).getTime()) {
          return { ...b, status: "expired" as EwayBillStatus };
        }
        return b;
      });
    } catch {
      return [];
    }
  },

  async saveEwayBill(record: EwayBillRecord): Promise<EwayBillRecord> {
    if (record.isPortalVerified) {
      const ebnErr = validateOptionalEwbNumber(record.ewayBillNo);
      if (ebnErr) throw new Error(ebnErr);
    }
    const cewbErr = validateOptionalConsolidatedEwbNumber(record.consolidatedEwayBillNo);
    if (cewbErr) throw new Error(cewbErr);

    const modeErr = validateTransportForMode({
      transMode: record.transMode,
      transDocNo: record.transDocNo,
      transDocDate: record.transDocDate || record.docDate,
      contextLabel: record.docNo,
    });
    if (modeErr) throw new Error(modeErr);

    const orgId = record.organizationId;
    const current = this.getEwayBills(orgId);
    const index = current.findIndex((b) => b.id === record.id);
    const updatedRecord: EwayBillRecord = {
      ...record,
      updated_at: new Date().toISOString(),
    };

    const nextList =
      index >= 0
        ? current.map((b, i) => (i === index ? updatedRecord : b))
        : [updatedRecord, ...current];

    try {
      localStorage.setItem(`${EWAY_STORAGE_PREFIX}${orgId}`, JSON.stringify(nextList));
    } catch {
      // ignore storage quota
    }

    if (
      isSupabaseConfigured &&
      record.invoiceId &&
      !record.invoiceId.startsWith("offline_") &&
      typeof navigator !== "undefined" &&
      navigator.onLine
    ) {
      await supabase
        .from("documents")
        .update({
          reference_number: record.isPortalVerified ? record.ewayBillNo : "",
          billing_pincode: record.toPincode,
          transport_details: {
            vehicleNumber: record.vehicleNo,
            transporterName: record.transporterName,
            transporterId: record.transporterId,
            lrNumber: record.transDocNo,
            dispatchDate: record.transDocDate,
            transMode: record.transMode,
            distanceKm: record.transDistance,
            vehicleType: record.vehicleType,
            fromPincode: record.fromPincode,
            toPincode: record.toPincode,
            ewayBillNo: record.isPortalVerified ? record.ewayBillNo : undefined,
            consolidatedEwayBillNo: record.consolidatedEwayBillNo,
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", record.invoiceId)
        .eq("org_id", orgId);
    }

    return updatedRecord;
  },

  async updatePartB(
    orgId: string,
    billId: string,
    params: {
      ewayBillNo?: string;
      consolidatedEwayBillNo?: string;
      vehicleNo?: string;
      fromPlace: string;
      fromState: string;
      transMode: EwayTransMode;
      transDocNo?: string;
      transDocDate?: string;
      reasonCode: string;
      reasonRemarks?: string;
    }
  ): Promise<EwayBillRecord> {
    const bill = this.getEwayBills(orgId).find((b) => b.id === billId);
    if (!bill) throw new Error("e-Way Bill record not found");

    const cleanEbn = params.ewayBillNo?.trim();
    const ebnErr = validateOptionalEwbNumber(cleanEbn);
    if (ebnErr) throw new Error(ebnErr);

    const cleanCewb = params.consolidatedEwayBillNo?.trim();
    const cewbErr = validateOptionalConsolidatedEwbNumber(cleanCewb);
    if (cewbErr) throw new Error(cewbErr);

    const cleanVehicle = (params.vehicleNo || "").replace(/\s+/g, "").toUpperCase();
    const nextTransDocNo =
      params.transDocNo !== undefined ? params.transDocNo.trim() || undefined : bill.transDocNo;
    const nextTransDocDate = params.transDocDate ?? bill.transDocDate ?? bill.docDate;

    const modeErr = validateTransportForMode({
      transMode: params.transMode,
      transDocNo: nextTransDocNo,
      transDocDate: nextTransDocDate,
      contextLabel: bill.docNo,
    });
    if (modeErr) throw new Error(modeErr);

    const historyEntry: EwayVehicleHistory = {
      vehicleNo: cleanVehicle || nextTransDocNo || "",
      fromPlace: params.fromPlace,
      fromState: params.fromState,
      transMode: params.transMode,
      transDocNo: nextTransDocNo,
      transDocDate: nextTransDocDate,
      reasonCode: params.reasonCode,
      reasonRemarks: params.reasonRemarks,
      updatedAt: new Date().toISOString(),
    };

    const nextVehicleNo = cleanVehicle || bill.vehicleNo;
    const updated: EwayBillRecord = {
      ...bill,
      ewayBillNo: cleanEbn || bill.ewayBillNo,
      consolidatedEwayBillNo:
        params.consolidatedEwayBillNo !== undefined
          ? cleanCewb || undefined
          : bill.consolidatedEwayBillNo,
      isPortalVerified: cleanEbn ? true : bill.isPortalVerified,
      vehicleNo: nextVehicleNo,
      transMode: params.transMode,
      transDocNo: nextTransDocNo,
      transDocDate: nextTransDocDate,
      status: resolveEwayBillStatus({
        transMode: params.transMode,
        vehicleNo: nextVehicleNo,
        transDocNo: nextTransDocNo,
      }),
      vehicleHistory:
        cleanVehicle || nextTransDocNo
          ? [historyEntry, ...(bill.vehicleHistory || [])]
          : bill.vehicleHistory,
    };

    return this.saveEwayBill(updated);
  },

  async extendValidity(
    orgId: string,
    billId: string,
    extraKm: number,
    reason: string
  ): Promise<EwayBillRecord> {
    const bill = this.getEwayBills(orgId).find((b) => b.id === billId);
    if (!bill) throw new Error("e-Way Bill record not found");

    const safeExtra = Math.max(1, extraKm);
    const extraDays = bill.vehicleType === "O" ? Math.ceil(safeExtra / 20) : Math.ceil(safeExtra / 200);
    const exp = new Date(bill.validUpto || Date.now());
    exp.setDate(exp.getDate() + extraDays);

    return this.saveEwayBill({
      ...bill,
      transDistance: bill.transDistance + safeExtra,
      validUpto: exp.toISOString(),
      status: resolveEwayBillStatus({
        transMode: bill.transMode,
        vehicleNo: bill.vehicleNo,
        transDocNo: bill.transDocNo,
      }),
      subSupplyDesc: `${bill.subSupplyDesc || ""} [Extended: ${reason}]`.trim(),
    });
  },

  async cancelEwayBill(
    orgId: string,
    billId: string,
    reason: string,
    remarks?: string
  ): Promise<EwayBillRecord> {
    const bill = this.getEwayBills(orgId).find((b) => b.id === billId);
    if (!bill) throw new Error("e-Way Bill record not found");

    return this.saveEwayBill({
      ...bill,
      status: "cancelled",
      cancelReason: reason,
      cancelRemarks: remarks,
      cancelledAt: new Date().toISOString(),
    });
  },
};
