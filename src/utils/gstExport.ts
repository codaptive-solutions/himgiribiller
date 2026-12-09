import * as XLSX from "xlsx";
import type { BusinessDocument, DocumentType } from "@/types/documents";
import type { EwayTransMode } from "@/types/ewayBill";
import { STORE_METADATA } from "@/config/brand";
import {
  getTransModeLabel,
  validateOptionalConsolidatedEwbNumber,
  validateOptionalEwbNumber,
  validateTransportForMode,
} from "@/utils/ewayBillValidation";

export interface EwayBillSellerInfo {
  gstin?: string;
  name?: string;
  legalName?: string;
  address?: string;
  city?: string;
  stateCode?: string;
  pincode?: string;
}

function formatGstrDate(isoDate: string): string {
  const parts = (isoDate || "").split("-");
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return isoDate;
}

function formatEwbDate(isoDate?: string): string {
  if (!isoDate) return "";
  const clean = isoDate.split("T")[0];
  const parts = clean.split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function extractPincode(raw?: string | null, fallback = 201306): number {
  const match = (raw || "").match(/\b([1-9]\d{5})\b/);
  if (match) return parseInt(match[1], 10);
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 6) return parseInt(digits, 10);
  return fallback;
}

function mapEwbDocType(docType: DocumentType): "INV" | "CHL" | "CNT" | "BIL" {
  switch (docType) {
    case "delivery_challan":
      return "CHL";
    case "credit_note":
    case "sales_return":
      return "CNT";
    default:
      return "INV";
  }
}

function mapEwbSubSupplyType(docType: DocumentType): string {
  switch (docType) {
    case "sales_return":
    case "credit_note":
      return "7"; // Sales Return
    case "delivery_challan":
      return "8"; // Others / Challan
    default:
      return "1"; // Supply
  }
}

function parseStateCode(value?: string | null, fallback = 9): number {
  const match = (value || "").trim().match(/^(\d{2})/);
  return match ? parseInt(match[1], 10) : fallback;
}

function triggerJsonDownload(payload: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function buildGstr1JsonPayload(
  sellerGstin: string,
  fp: string,
  docs: BusinessDocument[]
) {
  const sales = docs.filter(
    (d) => d.docType === "sales_invoice" && d.status !== "cancelled"
  );

  const b2bMap = new Map<string, any[]>();
  const b2cs: any[] = [];

  for (const inv of sales) {
    const pos = (inv.placeOfSupply || "09-Uttar Pradesh").slice(0, 2);
    const rate = inv.items[0]?.taxRate ?? 18;
    if (inv.partyGstin && inv.partyGstin.trim().length >= 15) {
      const ctin = inv.partyGstin.trim().toUpperCase();
      const existing = b2bMap.get(ctin) || [];
      existing.push({
        inum: inv.documentNumber,
        idt: formatGstrDate(inv.docDate),
        val: inv.grandTotal,
        pos,
        rchrg: "N",
        inv_typ: "R",
        itms: [
          {
            num: 1,
            itm_det: {
              rt: rate,
              txval: inv.taxableTotal,
              iamt: inv.igstTotal,
              camt: inv.cgstTotal,
              samt: inv.sgstTotal,
              csamt: 0,
            },
          },
        ],
      });
      b2bMap.set(ctin, existing);
    } else {
      b2cs.push({
        sply_ty: inv.igstTotal > 0 ? "INTER" : "INTRA",
        pos,
        typ: "OE",
        rt: rate,
        txval: inv.taxableTotal,
        iamt: inv.igstTotal,
        camt: inv.cgstTotal,
        samt: inv.sgstTotal,
        csamt: 0,
      });
    }
  }

  return {
    gstin: sellerGstin,
    fp,
    b2b: Array.from(b2bMap.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cs,
  };
}

export function downloadGstr1Json(sellerGstin: string, docs: BusinessDocument[]) {
  const now = new Date();
  const fp = `${String(now.getMonth() + 1).padStart(2, "0")}${now.getFullYear()}`;
  const payload = buildGstr1JsonPayload(sellerGstin, fp, docs);
  triggerJsonDownload(payload, `GSTR1_${sellerGstin}_${fp}.json`);
}

export function buildEwayBillJsonPayload(
  seller: EwayBillSellerInfo,
  docs: BusinessDocument[]
) {
  const fromGstin = (seller.gstin || STORE_METADATA.gstNumber).trim().toUpperCase();
  const fromTrdName = (seller.legalName || seller.name || STORE_METADATA.legalName).trim();
  const fromAddr1 = (seller.address || STORE_METADATA.address).trim();
  const fromPlace = (seller.city || STORE_METADATA.addressDetails.city).trim();
  const defaultFromPin = extractPincode(
    seller.pincode || seller.address,
    parseInt(STORE_METADATA.addressDetails.pincode, 10)
  );
  const fromStateCode = parseStateCode(
    seller.stateCode || fromGstin,
    parseInt(STORE_METADATA.stateCode, 10)
  );

  const eligible = docs.filter(
    (d) =>
      d.status !== "cancelled" &&
      (d.docType === "sales_invoice" ||
        d.docType === "delivery_challan" ||
        d.docType === "sales_return" ||
        d.docType === "credit_note")
  );

  const billLists = eligible.map((doc) => {
    const cleanToGstin = (doc.partyGstin || "").trim().toUpperCase();
    const toGstin = cleanToGstin.length >= 15 ? cleanToGstin : "URP";
    const toStateCode = parseStateCode(
      cleanToGstin.length >= 2 ? cleanToGstin : doc.placeOfSupply,
      fromStateCode
    );
    const toPlace =
      (doc.placeOfSupply || "").split("-")[1]?.trim() ||
      (toStateCode === fromStateCode ? fromPlace : "Destination");
    const fromPin = extractPincode(doc.transportDetails?.fromPincode, defaultFromPin);
    const toPin = extractPincode(
      doc.transportDetails?.toPincode || doc.billingPincode || doc.partyAddress,
      fromPin
    );
    const isInterState = doc.igstTotal > 0 || toStateCode !== fromStateCode;
    const cleanVehicle = (doc.transportDetails?.vehicleNumber || "")
      .replace(/\s+/g, "")
      .toUpperCase();
    const transMode: EwayTransMode = doc.transportDetails?.transMode || "1";
    const transDocNo = doc.transportDetails?.lrNumber?.trim() || "";
    const rawTransDocDate = doc.transportDetails?.dispatchDate || doc.docDate;

    const modeErr = validateTransportForMode({
      transMode,
      transDocNo,
      transDocDate: rawTransDocDate,
      contextLabel: doc.documentNumber,
    });
    if (modeErr) throw new Error(modeErr);

    const ebnErr = validateOptionalEwbNumber(doc.transportDetails?.ewayBillNo);
    if (ebnErr) throw new Error(`${ebnErr} (Document ${doc.documentNumber})`);

    const cewbErr = validateOptionalConsolidatedEwbNumber(
      doc.transportDetails?.consolidatedEwayBillNo
    );
    if (cewbErr) throw new Error(`${cewbErr} (Document ${doc.documentNumber})`);

    return {
      userGstin: fromGstin,
      supplyType: "O",
      subSupplyType: mapEwbSubSupplyType(doc.docType),
      subSupplyDesc: doc.docType === "delivery_challan" ? "Challan Supply" : "",
      docType: mapEwbDocType(doc.docType),
      docNo: doc.documentNumber,
      docDate: formatEwbDate(doc.docDate),
      fromGstin,
      fromTrdName,
      fromAddr1,
      fromPlace,
      fromPincode: fromPin,
      actFromStateCode: fromStateCode,
      fromStateCode,
      toGstin,
      toTrdName: doc.partyName || "Buyer",
      toAddr1: (doc.billingAddress || doc.partyAddress || toPlace).trim(),
      toPlace,
      toPincode: toPin,
      actToStateCode: toStateCode,
      toStateCode,
      transactionType: 1,
      totalValue: Number(doc.taxableTotal.toFixed(2)),
      cgstValue: Number(doc.cgstTotal.toFixed(2)),
      sgstValue: Number(doc.sgstTotal.toFixed(2)),
      igstValue: Number(doc.igstTotal.toFixed(2)),
      cessValue: 0,
      totInvValue: Number(doc.grandTotal.toFixed(2)),
      transMode,
      transDistance: Math.max(1, Math.round(Number(doc.transportDetails?.distanceKm || 100))),
      ...(doc.transportDetails?.transporterId?.trim()
        ? { transporterId: doc.transportDetails.transporterId.trim().toUpperCase() }
        : {}),
      ...(doc.transportDetails?.transporterName?.trim()
        ? { transporterName: doc.transportDetails.transporterName.trim() }
        : {}),
      ...(transDocNo ? { transDocNo } : {}),
      ...(rawTransDocDate ? { transDocDate: formatEwbDate(rawTransDocDate) } : {}),
      ...(cleanVehicle ? { vehicleNo: cleanVehicle } : {}),
      vehicleType: doc.transportDetails?.vehicleType || "R",
      itemList: doc.items.map((it, idx) => {
        const rate = Number(it.taxRate || 18);
        return {
          itemNo: idx + 1,
          productName: it.productName,
          productDesc: it.productName,
          hsnCode: parseInt((it.hsn || STORE_METADATA.hsnDefaults.aluminium).replace(/\D/g, ""), 10) || 76169990,
          quantity: Number(it.quantity || 1),
          qtyUnit: (it.unit || "PCS").toUpperCase(),
          cgstRate: isInterState ? 0 : Number((rate / 2).toFixed(2)),
          sgstRate: isInterState ? 0 : Number((rate / 2).toFixed(2)),
          igstRate: isInterState ? rate : 0,
          cessRate: 0,
          taxableAmount: Number((it.taxableAmount || 0).toFixed(2)),
        };
      }),
    };
  });

  return {
    version: "1.0.0421",
    billLists,
  };
}

export function downloadEwayBillJson(
  seller: EwayBillSellerInfo,
  docs: BusinessDocument[],
  filename?: string
) {
  const payload = buildEwayBillJsonPayload(seller, docs);
  if (payload.billLists.length === 0) {
    return 0;
  }
  const gstin = (seller.gstin || STORE_METADATA.gstNumber).trim().toUpperCase();
  const dateStr = new Date().toISOString().split("T")[0];
  const outName =
    filename ||
    (docs.length === 1
      ? `EWayBill_${docs[0].documentNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.json`
      : `EWayBill_Bulk_${gstin}_${dateStr}.json`);
  triggerJsonDownload(payload, outName);
  return payload.billLists.length;
}

export function buildDocumentsExcelRows(docs: BusinessDocument[]) {
  return docs.map((d) => ({
    Document_No: d.documentNumber,
    Type: d.docType,
    Date: d.docDate,
    Party: d.partyName,
    GSTIN: d.partyGstin || "",
    Taxable: d.taxableTotal,
    CGST: d.cgstTotal,
    SGST: d.sgstTotal,
    IGST: d.igstTotal,
    Grand_Total: d.grandTotal,
    Paid: d.paidAmount,
    Balance_Due: d.balanceDue,
    Status: d.status,
    EWay_Bill_No: String(d.transportDetails?.ewayBillNo || ""),
    Consolidated_EWB_No: String(d.transportDetails?.consolidatedEwayBillNo || ""),
    Transport_Mode: d.transportDetails?.transMode
      ? getTransModeLabel(d.transportDetails.transMode)
      : "",
    Transport_Doc_No: String(d.transportDetails?.lrNumber || ""),
    Vehicle_No: String(d.transportDetails?.vehicleNumber || ""),
  }));
}

export function buildDocumentsExcelWorksheet(docs: BusinessDocument[]) {
  const rows = buildDocumentsExcelRows(docs);
  const ws = XLSX.utils.json_to_sheet(rows);
  // Keep 12/14-digit EWB and 10/11-digit Consolidated EWB cells formatted as text
  // so Excel does not render them in scientific notation or drop precision.
  const textHeaders = new Set(["EWay_Bill_No", "Consolidated_EWB_No", "Transport_Doc_No"]);
  const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
  if (range) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const headerCell = ws[XLSX.utils.encode_cell({ r: 0, c })];
      if (!headerCell || !textHeaders.has(String(headerCell.v))) continue;
      for (let r = 1; r <= range.e.r; r++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr];
        if (cell) {
          cell.t = "s";
          cell.v = String(cell.v ?? "");
          cell.z = "@";
        }
      }
    }
  }
  return ws;
}

export function downloadDocumentsExcel(docs: BusinessDocument[], filename = "Himgiri_GST_Register.xlsx") {
  const ws = buildDocumentsExcelWorksheet(docs);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "GST Register");
  XLSX.writeFile(wb, filename);
}
