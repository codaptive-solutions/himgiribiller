import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import type { BusinessDocument, DocumentType } from "@/types/documents";
import { STORE_METADATA } from "@/config/brand";
import { getTransModeLabel } from "@/utils/ewayBillValidation";
import {
  buildDocumentsExcelRows,
  buildEwayBillJsonPayload,
  type EwayBillSellerInfo,
} from "@/utils/gstExport";

export type GstReportType =
  | "gstr1"
  | "gstr2"
  | "gstr3b"
  | "hsn_summary"
  | "tax_rate_summary"
  | "party_gst_summary"
  | "document_register"
  | "eway_bill_register"
  | "all_in_one";

export type GstExportFormat = "xlsx" | "csv" | "json" | "pdf";
export type GstReportScope = "outward" | "inward" | "all";

export interface GstReportOptions {
  fromDate?: string;
  toDate?: string;
  includeCancelled?: boolean;
  includeDrafts?: boolean;
  scope?: GstReportScope;
  docTypes?: DocumentType[];
  seller?: EwayBillSellerInfo;
  fp?: string;
}

export interface GstReportDefinition {
  id: GstReportType;
  title: string;
  shortTitle: string;
  description: string;
  category: "filing" | "analytics" | "compliance";
  supportedFormats: GstExportFormat[];
  supportsScope?: boolean;
  defaultScope?: GstReportScope;
}

export const GST_REPORT_CATALOG: GstReportDefinition[] = [
  {
    id: "gstr1",
    title: "GSTR-1 (Outward Supplies)",
    shortTitle: "GSTR-1",
    description: "B2B, B2CL (>₹2.5L), B2CS, Credit/Debit Notes (CDNR/CDNUR), HSN & Doc Summary.",
    category: "filing",
    supportedFormats: ["xlsx", "json", "csv", "pdf"],
    defaultScope: "outward",
  },
  {
    id: "gstr2",
    title: "GSTR-2 / Purchase & ITC Register",
    shortTitle: "GSTR-2 / ITC",
    description: "Supplier B2B ITC eligible bills, unregistered purchases, debit notes & inward HSN.",
    category: "filing",
    supportedFormats: ["xlsx", "json", "csv", "pdf"],
    defaultScope: "inward",
  },
  {
    id: "gstr3b",
    title: "GSTR-3B Monthly Return Summary",
    shortTitle: "GSTR-3B",
    description: "Table 3.1 outward liability, Table 3.2 inter-state B2C, Table 4 ITC & net GST payable.",
    category: "filing",
    supportedFormats: ["xlsx", "json", "csv", "pdf"],
    defaultScope: "all",
  },
  {
    id: "hsn_summary",
    title: "HSN / SAC Tax Summary",
    shortTitle: "HSN Summary",
    description: "Item-level HSN/SAC aggregation by UQC unit and GST rate slab for portal filing.",
    category: "analytics",
    supportedFormats: ["xlsx", "csv", "json", "pdf"],
    supportsScope: true,
    defaultScope: "outward",
  },
  {
    id: "tax_rate_summary",
    title: "GST Rate-Wise Slab Summary",
    shortTitle: "Rate Slabs",
    description: "Taxable value, CGST, SGST & IGST broken down across 0%, 5%, 12%, 18% & 28% slabs.",
    category: "analytics",
    supportedFormats: ["xlsx", "csv", "json", "pdf"],
    supportsScope: true,
    defaultScope: "all",
  },
  {
    id: "party_gst_summary",
    title: "Party-Wise GST Summary",
    shortTitle: "Party GST",
    description: "Customer & supplier GST totals, registered vs unregistered status, and balance dues.",
    category: "analytics",
    supportedFormats: ["xlsx", "csv", "json", "pdf"],
    supportsScope: true,
    defaultScope: "all",
  },
  {
    id: "document_register",
    title: "Complete GST Document Register",
    shortTitle: "Doc Register",
    description: "Voucher-by-voucher register preserving 14-digit EWB & 11-digit Consolidated EWB numbers.",
    category: "compliance",
    supportedFormats: ["xlsx", "csv", "json", "pdf"],
    supportsScope: true,
    defaultScope: "all",
  },
  {
    id: "eway_bill_register",
    title: "e-Way Bill & Dispatch Register",
    shortTitle: "e-Way Bills",
    description: "NIC v1.0.0421 Bulk JSON and dispatch compliance register for eligible goods movement.",
    category: "compliance",
    supportedFormats: ["json", "xlsx", "csv", "pdf"],
    defaultScope: "outward",
  },
  {
    id: "all_in_one",
    title: "All-in-One CA / Accountant GST Pack",
    shortTitle: "CA Full Pack",
    description: "Complete multi-sheet workbook combining GSTR-3B, GSTR-1, GSTR-2, HSN, Slabs & Register.",
    category: "filing",
    supportedFormats: ["xlsx", "json"],
    defaultScope: "all",
  },
];

export interface GstReportSummaryItem {
  label: string;
  value: string | number;
  isCurrency?: boolean;
}

export interface GstReportSheet {
  name: string;
  rows: Record<string, string | number>[];
  textColumns?: string[];
}

export interface GstReportData {
  reportType: GstReportType;
  title: string;
  periodLabel: string;
  fp: string;
  sellerGstin: string;
  sellerName: string;
  docCount: number;
  summary: GstReportSummaryItem[];
  sheets: GstReportSheet[];
  jsonPayload: unknown;
  previewColumns: string[];
  previewRows: Record<string, string | number>[];
}

export interface GstExportResult {
  filename: string;
  reportType: GstReportType;
  format: GstExportFormat;
  docCount: number;
  sheetCount: number;
  rowCount: number;
}

const OUTWARD_DOC_TYPES: DocumentType[] = ["sales_invoice", "credit_note", "sales_return"];
const INWARD_DOC_TYPES: DocumentType[] = ["purchase_invoice", "debit_note", "purchase_return"];

const DEFAULT_TEXT_COLUMNS = new Set([
  "GSTIN",
  "Supplier_GSTIN",
  "Receiver_GSTIN",
  "HSN_SAC",
  "HSN",
  "Document_No",
  "Invoice_No",
  "Note_No",
  "Bill_No",
  "Ref_No",
  "Original_Inv_No",
  "EWay_Bill_No",
  "Consolidated_EWB_No",
  "Transport_Doc_No",
  "Sr_From",
  "Sr_To",
  "Place_Of_Supply",
  "POS_Code",
]);

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function normalizeIsoDate(raw?: string | null): string {
  const s = (raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return "";
}

function formatGstrDate(isoDate?: string | null): string {
  const clean = normalizeIsoDate(isoDate);
  const parts = clean.split("-");
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return isoDate || "";
}

function resolveFp(options?: GstReportOptions): string {
  if (options?.fp && /^\d{6}$/.test(options.fp)) return options.fp;
  const ref = normalizeIsoDate(options?.toDate) || normalizeIsoDate(options?.fromDate);
  if (ref) {
    const [year, month] = ref.split("-");
    return `${month}${year}`;
  }
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, "0")}${now.getFullYear()}`;
}

function buildPeriodLabel(options?: GstReportOptions): string {
  const from = normalizeIsoDate(options?.fromDate);
  const to = normalizeIsoDate(options?.toDate);
  if (from && to) return `${formatGstrDate(from)} to ${formatGstrDate(to)}`;
  if (from) return `From ${formatGstrDate(from)}`;
  if (to) return `Up to ${formatGstrDate(to)}`;
  return "All Periods";
}

function isValidGstin(gstin?: string | null): boolean {
  const clean = (gstin || "").trim().toUpperCase();
  return clean.length >= 15;
}

function normalizeGstin(gstin?: string | null): string {
  return (gstin || "").trim().toUpperCase();
}

function resolveSellerInfo(seller?: EwayBillSellerInfo) {
  const gstin = normalizeGstin(seller?.gstin || STORE_METADATA.gstNumber);
  const name = (seller?.legalName || seller?.name || STORE_METADATA.legalName).trim();
  const stateCode = (
    seller?.stateCode ||
    gstin.slice(0, 2) ||
    STORE_METADATA.stateCode
  )
    .trim()
    .slice(0, 2)
    .padStart(2, "0");
  return { gstin, name, stateCode };
}

function resolvePosCode(doc: BusinessDocument, fallbackStateCode: string): string {
  const pos = (doc.placeOfSupply || "").trim();
  const posMatch = pos.match(/^(\d{2})/);
  if (posMatch) return posMatch[1];
  const gstin = normalizeGstin(doc.partyGstin);
  const gstMatch = gstin.match(/^(\d{2})/);
  if (gstMatch) return gstMatch[1];
  return fallbackStateCode;
}

function resolvePosLabel(doc: BusinessDocument, fallbackStateCode: string): string {
  if (doc.placeOfSupply && doc.placeOfSupply.trim()) return doc.placeOfSupply.trim();
  const code = resolvePosCode(doc, fallbackStateCode);
  return code === STORE_METADATA.stateCode ? STORE_METADATA.placeOfSupply : code;
}

function isInterStateDoc(doc: BusinessDocument, sellerStateCode: string): boolean {
  if (doc.igstTotal > 0) return true;
  if (doc.cgstTotal > 0 || doc.sgstTotal > 0) return false;
  return resolvePosCode(doc, sellerStateCode) !== sellerStateCode;
}

interface RateBucket {
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
}

function splitDocumentByTaxRate(doc: BusinessDocument, sellerStateCode: string): RateBucket[] {
  const items = Array.isArray(doc.items) ? doc.items : [];
  if (items.length === 0) {
    const taxable = round2(doc.taxableTotal);
    const inferredRate =
      taxable > 0 && doc.taxTotal > 0 ? Math.round((doc.taxTotal / taxable) * 100) : 0;
    return [
      {
        rate: inferredRate,
        taxable,
        cgst: round2(doc.cgstTotal),
        sgst: round2(doc.sgstTotal),
        igst: round2(doc.igstTotal),
      },
    ];
  }

  const bucketMap = new Map<number, RateBucket>();
  let itemTaxableSum = 0;

  for (const item of items) {
    const rate = Number(item.taxRate ?? 0);
    const taxable = Number(item.taxableAmount || 0);
    const cgst = Number(item.cgstAmount || 0);
    const sgst = Number(item.sgstAmount || 0);
    const igst = Number(item.igstAmount || 0);
    itemTaxableSum += taxable;

    const existing = bucketMap.get(rate) || {
      rate,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
    };
    existing.taxable += taxable;
    existing.cgst += cgst;
    existing.sgst += sgst;
    existing.igst += igst;
    bucketMap.set(rate, existing);
  }

  // Reconcile if document-level overall discount or rounding changed totals relative to raw lines
  const docTaxable = Number(doc.taxableTotal || 0);
  const scale =
    itemTaxableSum > 0 && Math.abs(itemTaxableSum - docTaxable) > 0.05
      ? docTaxable / itemTaxableSum
      : 1;
  const interState = isInterStateDoc(doc, sellerStateCode);

  return Array.from(bucketMap.values())
    .map((b) => {
      const taxable = round2(b.taxable * scale);
      if (scale !== 1) {
        const tax = (taxable * b.rate) / 100;
        return {
          rate: b.rate,
          taxable,
          cgst: interState ? 0 : round2(tax / 2),
          sgst: interState ? 0 : round2(tax / 2),
          igst: interState ? round2(tax) : 0,
        };
      }
      return {
        rate: b.rate,
        taxable,
        cgst: round2(b.cgst),
        sgst: round2(b.sgst),
        igst: round2(b.igst),
      };
    })
    .sort((a, b) => a.rate - b.rate);
}

export function filterDocumentsForGstReport(
  docs: BusinessDocument[],
  options?: GstReportOptions
): BusinessDocument[] {
  const from = normalizeIsoDate(options?.fromDate);
  const to = normalizeIsoDate(options?.toDate);
  const includeCancelled = Boolean(options?.includeCancelled);
  const includeDrafts = Boolean(options?.includeDrafts);
  const allowedDocTypes = options?.docTypes ? new Set(options.docTypes) : null;

  return docs.filter((doc) => {
    if (!includeCancelled && doc.status === "cancelled") return false;
    if (!includeDrafts && doc.status === "draft") return false;
    if (allowedDocTypes && !allowedDocTypes.has(doc.docType)) return false;

    const d = normalizeIsoDate(doc.docDate);
    if (from && (!d || d < from)) return false;
    if (to && (!d || d > to)) return false;

    if (!options?.docTypes && options?.scope && options.scope !== "all") {
      if (options.scope === "outward" && !OUTWARD_DOC_TYPES.includes(doc.docType)) return false;
      if (options.scope === "inward" && !INWARD_DOC_TYPES.includes(doc.docType)) return false;
    }

    return true;
  });
}

function buildHsnRows(
  docs: BusinessDocument[],
  sellerStateCode: string,
  directionSignMode: "outward_net" | "absolute" = "absolute"
) {
  interface HsnAgg {
    hsn: string;
    description: string;
    uqc: string;
    rate: number;
    qty: number;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    totalValue: number;
  }

  const map = new Map<string, HsnAgg>();

  for (const doc of docs) {
    const isReduction =
      directionSignMode === "outward_net" &&
      (doc.docType === "credit_note" || doc.docType === "sales_return");
    const sign = isReduction ? -1 : 1;
    const inter = isInterStateDoc(doc, sellerStateCode);

    const items = Array.isArray(doc.items) ? doc.items : [];
    for (const item of items) {
      const hsn = (item.hsn || "").trim() || "UNSPECIFIED";
      const uqc = (item.unit || "PCS").trim().toUpperCase();
      const rate = Number(item.taxRate ?? 0);
      const key = `${hsn}|${uqc}|${rate}`;

      const taxable = Number(item.taxableAmount || 0) * sign;
      const cgst = (inter ? 0 : Number(item.cgstAmount || 0)) * sign;
      const sgst = (inter ? 0 : Number(item.sgstAmount || 0)) * sign;
      const igst = (inter ? Number(item.igstAmount || 0) : 0) * sign;
      const qty = Number(item.quantity || 0) * sign;
      const lineTotal = Number(item.lineTotal || taxable + cgst + sgst + igst) * (sign < 0 && Number(item.lineTotal) > 0 ? -1 : 1);

      const cur = map.get(key) || {
        hsn,
        description: item.productName || "Goods",
        uqc,
        rate,
        qty: 0,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalValue: 0,
      };
      cur.qty += qty;
      cur.taxable += taxable;
      cur.cgst += cgst;
      cur.sgst += sgst;
      cur.igst += igst;
      cur.totalValue += lineTotal;
      map.set(key, cur);
    }
  }

  return Array.from(map.values())
    .sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate)
    .map((r) => ({
      HSN_SAC: r.hsn,
      Description: r.description,
      UQC: r.uqc,
      Total_Qty: round2(r.qty),
      Rate_Pct: r.rate,
      Taxable_Value: round2(r.taxable),
      IGST: round2(r.igst),
      CGST: round2(r.cgst),
      SGST: round2(r.sgst),
      Total_Tax: round2(r.igst + r.cgst + r.sgst),
      Total_Value: round2(r.totalValue),
    }));
}

function buildGstr1Report(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);

  // Include all outward docs within date range for Doc_Issued audit, then filter active for tax tables
  const dateScopedAllOutward = filterDocumentsForGstReport(allDocs, {
    ...options,
    includeCancelled: true,
    includeDrafts: false,
    docTypes: ["sales_invoice", "credit_note", "sales_return", "delivery_challan"],
  });

  const activeOutward = dateScopedAllOutward.filter(
    (d) =>
      d.status !== "cancelled" &&
      (d.docType === "sales_invoice" || d.docType === "credit_note" || d.docType === "sales_return")
  );

  const sales = activeOutward.filter((d) => d.docType === "sales_invoice");
  const creditNotes = activeOutward.filter(
    (d) => d.docType === "credit_note" || d.docType === "sales_return"
  );

  const b2bRows: Record<string, string | number>[] = [];
  const b2clRows: Record<string, string | number>[] = [];
  const b2csAgg = new Map<
    string,
    {
      supplyType: "INTER" | "INTRA";
      pos: string;
      posLabel: string;
      rate: number;
      taxable: number;
      igst: number;
      cgst: number;
      sgst: number;
      invoiceCount: number;
    }
  >();
  const cdnRows: Record<string, string | number>[] = [];

  const b2bJsonMap = new Map<string, any[]>();
  const b2clJsonMap = new Map<string, any[]>();
  const cdnrJsonMap = new Map<string, any[]>();
  const cdnurJsonList: any[] = [];

  for (const inv of sales) {
    const posCode = resolvePosCode(inv, stateCode);
    const posLabel = resolvePosLabel(inv, stateCode);
    const inter = isInterStateDoc(inv, stateCode);
    const buckets = splitDocumentByTaxRate(inv, stateCode);
    const hasGstin = isValidGstin(inv.partyGstin);
    const ctin = normalizeGstin(inv.partyGstin);

    if (hasGstin) {
      for (const b of buckets) {
        b2bRows.push({
          Receiver_GSTIN: ctin,
          Receiver_Name: inv.partyName,
          Invoice_No: inv.documentNumber,
          Invoice_Date: formatGstrDate(inv.docDate),
          Invoice_Value: round2(inv.grandTotal),
          Place_Of_Supply: posLabel,
          Reverse_Charge: "N",
          Invoice_Type: "Regular B2B",
          Rate_Pct: b.rate,
          Taxable_Value: b.taxable,
          CGST: b.cgst,
          SGST: b.sgst,
          IGST: b.igst,
          Total_Tax: round2(b.cgst + b.sgst + b.igst),
        });
      }

      const existing = b2bJsonMap.get(ctin) || [];
      existing.push({
        inum: inv.documentNumber,
        idt: formatGstrDate(inv.docDate),
        val: round2(inv.grandTotal),
        pos: posCode,
        rchrg: "N",
        inv_typ: "R",
        itms: buckets.map((b, idx) => ({
          num: idx + 1,
          itm_det: {
            rt: b.rate,
            txval: b.taxable,
            iamt: b.igst,
            camt: b.cgst,
            samt: b.sgst,
            csamt: 0,
          },
        })),
      });
      b2bJsonMap.set(ctin, existing);
    } else if (inter && inv.grandTotal > 250000) {
      for (const b of buckets) {
        b2clRows.push({
          Invoice_No: inv.documentNumber,
          Invoice_Date: formatGstrDate(inv.docDate),
          Party_Name: inv.partyName,
          Invoice_Value: round2(inv.grandTotal),
          Place_Of_Supply: posLabel,
          Rate_Pct: b.rate,
          Taxable_Value: b.taxable,
          IGST: b.igst,
        });
      }
      const existing = b2clJsonMap.get(posCode) || [];
      existing.push({
        inum: inv.documentNumber,
        idt: formatGstrDate(inv.docDate),
        val: round2(inv.grandTotal),
        itms: buckets.map((b, idx) => ({
          num: idx + 1,
          itm_det: {
            rt: b.rate,
            txval: b.taxable,
            iamt: b.igst,
            csamt: 0,
          },
        })),
      });
      b2clJsonMap.set(posCode, existing);
    } else {
      const supplyType: "INTER" | "INTRA" = inter ? "INTER" : "INTRA";
      for (const b of buckets) {
        const key = `${supplyType}|${posCode}|${b.rate}`;
        const cur = b2csAgg.get(key) || {
          supplyType,
          pos: posCode,
          posLabel,
          rate: b.rate,
          taxable: 0,
          igst: 0,
          cgst: 0,
          sgst: 0,
          invoiceCount: 0,
        };
        cur.taxable += b.taxable;
        cur.igst += b.igst;
        cur.cgst += b.cgst;
        cur.sgst += b.sgst;
        cur.invoiceCount += 1;
        b2csAgg.set(key, cur);
      }
    }
  }

  const b2csRows = Array.from(b2csAgg.values())
    .sort((a, b) => a.pos.localeCompare(b.pos) || a.rate - b.rate)
    .map((r) => ({
      Supply_Type: r.supplyType,
      Place_Of_Supply: r.posLabel,
      POS_Code: r.pos,
      Type: "OE",
      Rate_Pct: r.rate,
      Line_Buckets: r.invoiceCount,
      Taxable_Value: round2(r.taxable),
      CGST: round2(r.cgst),
      SGST: round2(r.sgst),
      IGST: round2(r.igst),
      Total_Tax: round2(r.cgst + r.sgst + r.igst),
    }));

  for (const note of creditNotes) {
    const posCode = resolvePosCode(note, stateCode);
    const posLabel = resolvePosLabel(note, stateCode);
    const hasGstin = isValidGstin(note.partyGstin);
    const ctin = normalizeGstin(note.partyGstin);
    const buckets = splitDocumentByTaxRate(note, stateCode);

    for (const b of buckets) {
      cdnRows.push({
        Category: hasGstin ? "CDNR (Registered)" : "CDNUR (Unregistered)",
        Receiver_GSTIN: ctin || "UNREGISTERED",
        Party_Name: note.partyName,
        Note_No: note.documentNumber,
        Note_Date: formatGstrDate(note.docDate),
        Note_Type: "C (Credit Note)",
        Original_Inv_No: note.originalInvoiceNumber || "",
        Original_Inv_Date: note.originalInvoiceDate ? formatGstrDate(note.originalInvoiceDate) : "",
        Place_Of_Supply: posLabel,
        Note_Value: round2(note.grandTotal),
        Rate_Pct: b.rate,
        Taxable_Value: b.taxable,
        CGST: b.cgst,
        SGST: b.sgst,
        IGST: b.igst,
        Total_Tax: round2(b.cgst + b.sgst + b.igst),
      });
    }

    const noteJson = {
      ntty: "C",
      nt_num: note.documentNumber,
      nt_dt: formatGstrDate(note.docDate),
      val: round2(note.grandTotal),
      pos: posCode,
      rchrg: "N",
      inv_typ: "R",
      ...(note.originalInvoiceNumber ? { inum: note.originalInvoiceNumber } : {}),
      ...(note.originalInvoiceDate ? { idt: formatGstrDate(note.originalInvoiceDate) } : {}),
      itms: buckets.map((b, idx) => ({
        num: idx + 1,
        itm_det: {
          rt: b.rate,
          txval: b.taxable,
          iamt: b.igst,
          camt: b.cgst,
          samt: b.sgst,
          csamt: 0,
        },
      })),
    };

    if (hasGstin) {
      const existing = cdnrJsonMap.get(ctin) || [];
      existing.push(noteJson);
      cdnrJsonMap.set(ctin, existing);
    } else {
      cdnurJsonList.push({
        typ: isInterStateDoc(note, stateCode) && note.grandTotal > 250000 ? "B2CL" : "B2CS",
        ...noteJson,
      });
    }
  }

  const hsnRows = buildHsnRows(activeOutward, stateCode, "outward_net");

  // Doc_Issued summary
  const docGroups: Array<{ label: string; types: DocumentType[] }> = [
    { label: "Invoices for outward supply", types: ["sales_invoice"] },
    { label: "Credit Note / Sales Return", types: ["credit_note", "sales_return"] },
    { label: "Delivery Challan", types: ["delivery_challan"] },
  ];
  const docIssuedRows: Record<string, string | number>[] = [];
  const docIssueJsonList: any[] = [];

  docGroups.forEach((grp, idx) => {
    const matches = dateScopedAllOutward
      .filter((d) => grp.types.includes(d.docType))
      .sort((a, b) => a.documentNumber.localeCompare(b.documentNumber));
    if (matches.length === 0) return;
    const cancelledCount = matches.filter((d) => d.status === "cancelled").length;
    const fromNum = matches[0].documentNumber;
    const toNum = matches[matches.length - 1].documentNumber;
    docIssuedRows.push({
      Nature_Of_Document: grp.label,
      Sr_From: fromNum,
      Sr_To: toNum,
      Total_Number: matches.length,
      Cancelled: cancelledCount,
      Net_Issued: matches.length - cancelledCount,
    });
    docIssueJsonList.push({
      doc_num: idx + 1,
      doc_typ: grp.label,
      docs: [
        {
          num: 1,
          from: fromNum,
          to: toNum,
          totnum: matches.length,
          cancel: cancelledCount,
          net_issue: matches.length - cancelledCount,
        },
      ],
    });
  });

  const grossSalesTaxable = round2(sales.reduce((a, d) => a + d.taxableTotal, 0));
  const grossSalesTax = round2(sales.reduce((a, d) => a + d.taxTotal, 0));
  const creditTaxable = round2(creditNotes.reduce((a, d) => a + d.taxableTotal, 0));
  const creditTax = round2(creditNotes.reduce((a, d) => a + d.taxTotal, 0));
  const netTaxable = round2(grossSalesTaxable - creditTaxable);
  const netCgst = round2(
    sales.reduce((a, d) => a + d.cgstTotal, 0) - creditNotes.reduce((a, d) => a + d.cgstTotal, 0)
  );
  const netSgst = round2(
    sales.reduce((a, d) => a + d.sgstTotal, 0) - creditNotes.reduce((a, d) => a + d.sgstTotal, 0)
  );
  const netIgst = round2(
    sales.reduce((a, d) => a + d.igstTotal, 0) - creditNotes.reduce((a, d) => a + d.igstTotal, 0)
  );
  const netTax = round2(grossSalesTax - creditTax);

  const summaryRows: Record<string, string | number>[] = [
    {
      Section: "B2B (Registered Supplies)",
      Entries: b2bRows.length,
      Taxable_Value: round2(b2bRows.reduce((a, r) => a + Number(r.Taxable_Value || 0), 0)),
      CGST: round2(b2bRows.reduce((a, r) => a + Number(r.CGST || 0), 0)),
      SGST: round2(b2bRows.reduce((a, r) => a + Number(r.SGST || 0), 0)),
      IGST: round2(b2bRows.reduce((a, r) => a + Number(r.IGST || 0), 0)),
      Total_Tax: round2(b2bRows.reduce((a, r) => a + Number(r.Total_Tax || 0), 0)),
    },
    {
      Section: "B2CL (Unregistered Inter-State > ₹2.5L)",
      Entries: b2clRows.length,
      Taxable_Value: round2(b2clRows.reduce((a, r) => a + Number(r.Taxable_Value || 0), 0)),
      CGST: 0,
      SGST: 0,
      IGST: round2(b2clRows.reduce((a, r) => a + Number(r.IGST || 0), 0)),
      Total_Tax: round2(b2clRows.reduce((a, r) => a + Number(r.IGST || 0), 0)),
    },
    {
      Section: "B2CS (Other Unregistered Supplies)",
      Entries: b2csRows.length,
      Taxable_Value: round2(b2csRows.reduce((a, r) => a + Number(r.Taxable_Value || 0), 0)),
      CGST: round2(b2csRows.reduce((a, r) => a + Number(r.CGST || 0), 0)),
      SGST: round2(b2csRows.reduce((a, r) => a + Number(r.SGST || 0), 0)),
      IGST: round2(b2csRows.reduce((a, r) => a + Number(r.IGST || 0), 0)),
      Total_Tax: round2(b2csRows.reduce((a, r) => a + Number(r.Total_Tax || 0), 0)),
    },
    {
      Section: "CDNR / CDNUR (Less: Credit Notes & Returns)",
      Entries: cdnRows.length,
      Taxable_Value: round2(-creditTaxable),
      CGST: round2(-creditNotes.reduce((a, d) => a + d.cgstTotal, 0)),
      SGST: round2(-creditNotes.reduce((a, d) => a + d.sgstTotal, 0)),
      IGST: round2(-creditNotes.reduce((a, d) => a + d.igstTotal, 0)),
      Total_Tax: round2(-creditTax),
    },
    {
      Section: "NET OUTWARD LIABILITY",
      Entries: activeOutward.length,
      Taxable_Value: netTaxable,
      CGST: netCgst,
      SGST: netSgst,
      IGST: netIgst,
      Total_Tax: netTax,
    },
  ];

  const jsonPayload = {
    gstin,
    fp,
    version: "GST3.1.2",
    gt: round2(sales.reduce((a, d) => a + d.grandTotal, 0)),
    cur_gt: round2(sales.reduce((a, d) => a + d.grandTotal, 0)),
    b2b: Array.from(b2bJsonMap.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cl: Array.from(b2clJsonMap.entries()).map(([pos, inv]) => ({ pos, inv })),
    b2cs: Array.from(b2csAgg.values()).map((r) => ({
      sply_ty: r.supplyType,
      pos: r.pos,
      typ: "OE",
      rt: r.rate,
      txval: round2(r.taxable),
      iamt: round2(r.igst),
      camt: round2(r.cgst),
      samt: round2(r.sgst),
      csamt: 0,
    })),
    cdnr: Array.from(cdnrJsonMap.entries()).map(([ctin, nt]) => ({ ctin, nt })),
    cdnur: cdnurJsonList,
    hsn: {
      data: hsnRows.map((h, idx) => ({
        num: idx + 1,
        hsn_sc: h.HSN_SAC,
        desc: h.Description,
        uqc: h.UQC,
        qty: h.Total_Qty,
        rt: h.Rate_Pct,
        txval: h.Taxable_Value,
        iamt: h.IGST,
        camt: h.CGST,
        samt: h.SGST,
        csamt: 0,
        val: h.Total_Value,
      })),
    },
    doc_issue: {
      doc_det: docIssueJsonList,
    },
  };

  return {
    reportType: "gstr1",
    title: "GSTR-1 Outward Supplies Return",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: activeOutward.length,
    summary: [
      { label: "Outward Docs", value: activeOutward.length },
      { label: "B2B Invoices", value: b2bRows.length },
      { label: "Net Taxable", value: netTaxable, isCurrency: true },
      { label: "Net Output GST", value: netTax, isCurrency: true },
    ],
    sheets: [
      { name: "GSTR1_Summary", rows: summaryRows },
      { name: "B2B", rows: b2bRows },
      { name: "B2CL", rows: b2clRows },
      { name: "B2CS", rows: b2csRows },
      { name: "CDNR_CDNUR", rows: cdnRows },
      { name: "HSN_Summary", rows: hsnRows },
      { name: "Doc_Issued", rows: docIssuedRows },
    ],
    jsonPayload,
    previewColumns: ["Section", "Entries", "Taxable_Value", "CGST", "SGST", "IGST", "Total_Tax"],
    previewRows: summaryRows,
  };
}

function buildGstr2Report(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);

  const inwardDocs = filterDocumentsForGstReport(allDocs, {
    ...options,
    docTypes: ["purchase_invoice", "debit_note", "purchase_return"],
  });

  const purchases = inwardDocs.filter((d) => d.docType === "purchase_invoice");
  const debitNotes = inwardDocs.filter(
    (d) => d.docType === "debit_note" || d.docType === "purchase_return"
  );

  const b2bPurchaseRows: Record<string, string | number>[] = [];
  const unregisteredRows: Record<string, string | number>[] = [];
  const debitNoteRows: Record<string, string | number>[] = [];

  for (const bill of purchases) {
    const row = {
      Supplier_GSTIN: normalizeGstin(bill.partyGstin) || "UNREGISTERED",
      Supplier_Name: bill.partyName,
      Bill_No: bill.documentNumber,
      Ref_No: bill.referenceNumber || "",
      Bill_Date: formatGstrDate(bill.docDate),
      Place_Of_Supply: resolvePosLabel(bill, stateCode),
      Taxable_Value: round2(bill.taxableTotal),
      CGST: round2(bill.cgstTotal),
      SGST: round2(bill.sgstTotal),
      IGST: round2(bill.igstTotal),
      Total_ITC: round2(bill.taxTotal),
      Grand_Total: round2(bill.grandTotal),
      ITC_Eligibility: isValidGstin(bill.partyGstin) ? "Eligible (B2B)" : "Ineligible (Unregistered)",
      Status: bill.status,
    };

    if (isValidGstin(bill.partyGstin)) {
      b2bPurchaseRows.push(row);
    } else {
      unregisteredRows.push(row);
    }
  }

  for (const dn of debitNotes) {
    debitNoteRows.push({
      Supplier_GSTIN: normalizeGstin(dn.partyGstin) || "UNREGISTERED",
      Supplier_Name: dn.partyName,
      Note_No: dn.documentNumber,
      Original_Inv_No: dn.originalInvoiceNumber || dn.referenceNumber || "",
      Note_Date: formatGstrDate(dn.docDate),
      Type: dn.docType === "debit_note" ? "Debit Note" : "Purchase Return",
      Taxable_Value: round2(dn.taxableTotal),
      CGST: round2(dn.cgstTotal),
      SGST: round2(dn.sgstTotal),
      IGST: round2(dn.igstTotal),
      ITC_Reversal: round2(dn.taxTotal),
      Grand_Total: round2(dn.grandTotal),
    });
  }

  const hsnInwardRows = buildHsnRows(purchases, stateCode, "absolute");

  const b2bTaxable = round2(b2bPurchaseRows.reduce((a, r) => a + Number(r.Taxable_Value || 0), 0));
  const b2bCgst = round2(b2bPurchaseRows.reduce((a, r) => a + Number(r.CGST || 0), 0));
  const b2bSgst = round2(b2bPurchaseRows.reduce((a, r) => a + Number(r.SGST || 0), 0));
  const b2bIgst = round2(b2bPurchaseRows.reduce((a, r) => a + Number(r.IGST || 0), 0));
  const b2bTax = round2(b2bCgst + b2bSgst + b2bIgst);

  const unregTaxable = round2(unregisteredRows.reduce((a, r) => a + Number(r.Taxable_Value || 0), 0));
  const unregTax = round2(unregisteredRows.reduce((a, r) => a + Number(r.Total_ITC || 0), 0));

  const regDebitNotes = debitNotes.filter((d) => isValidGstin(d.partyGstin));
  const dnCgst = round2(regDebitNotes.reduce((a, d) => a + d.cgstTotal, 0));
  const dnSgst = round2(regDebitNotes.reduce((a, d) => a + d.sgstTotal, 0));
  const dnIgst = round2(regDebitNotes.reduce((a, d) => a + d.igstTotal, 0));
  const dnTaxable = round2(regDebitNotes.reduce((a, d) => a + d.taxableTotal, 0));
  const dnTax = round2(dnCgst + dnSgst + dnIgst);

  const netEligibleItc = round2(b2bTax - dnTax);

  const summaryRows: Record<string, string | number>[] = [
    {
      Category: "B2B Registered Purchases (Eligible ITC)",
      Bills: b2bPurchaseRows.length,
      Taxable_Value: b2bTaxable,
      CGST: b2bCgst,
      SGST: b2bSgst,
      IGST: b2bIgst,
      Total_Tax: b2bTax,
    },
    {
      Category: "Unregistered Purchases (Non-ITC)",
      Bills: unregisteredRows.length,
      Taxable_Value: unregTaxable,
      CGST: round2(unregisteredRows.reduce((a, r) => a + Number(r.CGST || 0), 0)),
      SGST: round2(unregisteredRows.reduce((a, r) => a + Number(r.SGST || 0), 0)),
      IGST: round2(unregisteredRows.reduce((a, r) => a + Number(r.IGST || 0), 0)),
      Total_Tax: unregTax,
    },
    {
      Category: "Less: Registered Debit Notes & Purchase Returns",
      Bills: regDebitNotes.length,
      Taxable_Value: round2(-dnTaxable),
      CGST: round2(-dnCgst),
      SGST: round2(-dnSgst),
      IGST: round2(-dnIgst),
      Total_Tax: round2(-dnTax),
    },
    {
      Category: "NET ELIGIBLE INPUT TAX CREDIT (ITC)",
      Bills: b2bPurchaseRows.length + regDebitNotes.length,
      Taxable_Value: round2(b2bTaxable - dnTaxable),
      CGST: round2(b2bCgst - dnCgst),
      SGST: round2(b2bSgst - dnSgst),
      IGST: round2(b2bIgst - dnIgst),
      Total_Tax: netEligibleItc,
    },
  ];

  return {
    reportType: "gstr2",
    title: "GSTR-2 / Purchase & ITC Register",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: inwardDocs.length,
    summary: [
      { label: "Purchase Bills", value: purchases.length },
      { label: "B2B Taxable", value: b2bTaxable, isCurrency: true },
      { label: "Eligible Net ITC", value: netEligibleItc, isCurrency: true },
      { label: "Unregistered Bills", value: unregisteredRows.length },
    ],
    sheets: [
      { name: "GSTR2_Summary", rows: summaryRows },
      { name: "B2B_Purchases", rows: b2bPurchaseRows },
      { name: "Unregistered_Purchases", rows: unregisteredRows },
      { name: "Debit_Notes_Returns", rows: debitNoteRows },
      { name: "HSN_Inward", rows: hsnInwardRows },
    ],
    jsonPayload: {
      reportType: "gstr2_purchase_itc",
      gstin,
      legalName: name,
      fp,
      period: periodLabel,
      summary: {
        b2bBills: b2bPurchaseRows.length,
        unregisteredBills: unregisteredRows.length,
        debitNotes: debitNoteRows.length,
        netEligibleItc: {
          cgst: round2(b2bCgst - dnCgst),
          sgst: round2(b2bSgst - dnSgst),
          igst: round2(b2bIgst - dnIgst),
          total: netEligibleItc,
        },
      },
      b2bPurchases: b2bPurchaseRows,
      unregisteredPurchases: unregisteredRows,
      debitNotes: debitNoteRows,
      hsnInward: hsnInwardRows,
    },
    previewColumns: ["Category", "Bills", "Taxable_Value", "CGST", "SGST", "IGST", "Total_Tax"],
    previewRows: summaryRows,
  };
}

function buildGstr3bReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);

  const outwardDocs = filterDocumentsForGstReport(allDocs, {
    ...options,
    docTypes: ["sales_invoice", "credit_note", "sales_return"],
  });
  const inwardDocs = filterDocumentsForGstReport(allDocs, {
    ...options,
    docTypes: ["purchase_invoice", "debit_note", "purchase_return"],
  });

  // Table 3.1: Outward supplies (taxable vs nil/exempt)
  let taxableOutward = 0;
  let nilOutward = 0;
  let outIgst = 0;
  let outCgst = 0;
  let outSgst = 0;

  const interStateUnregMap = new Map<string, { pos: string; taxable: number; igst: number }>();

  for (const doc of outwardDocs) {
    const sign = doc.docType === "credit_note" || doc.docType === "sales_return" ? -1 : 1;
    const buckets = splitDocumentByTaxRate(doc, stateCode);

    for (const b of buckets) {
      if (b.rate > 0) {
        taxableOutward += b.taxable * sign;
        outIgst += b.igst * sign;
        outCgst += b.cgst * sign;
        outSgst += b.sgst * sign;
      } else {
        nilOutward += b.taxable * sign;
      }
    }

    // Table 3.2: Inter-state supplies to unregistered persons
    if (!isValidGstin(doc.partyGstin) && isInterStateDoc(doc, stateCode)) {
      const posLabel = resolvePosLabel(doc, stateCode);
      const cur = interStateUnregMap.get(posLabel) || { pos: posLabel, taxable: 0, igst: 0 };
      cur.taxable += doc.taxableTotal * sign;
      cur.igst += doc.igstTotal * sign;
      interStateUnregMap.set(posLabel, cur);
    }
  }

  // Table 4: Eligible ITC from registered inward purchases minus registered debit notes/returns
  let itcIgst = 0;
  let itcCgst = 0;
  let itcSgst = 0;
  let itcTaxable = 0;

  for (const doc of inwardDocs) {
    if (!isValidGstin(doc.partyGstin)) continue;
    const sign = doc.docType === "debit_note" || doc.docType === "purchase_return" ? -1 : 1;
    itcTaxable += doc.taxableTotal * sign;
    itcIgst += doc.igstTotal * sign;
    itcCgst += doc.cgstTotal * sign;
    itcSgst += doc.sgstTotal * sign;
  }

  const netIgst = round2(outIgst - itcIgst);
  const netCgst = round2(outCgst - itcCgst);
  const netSgst = round2(outSgst - itcSgst);
  const totalOutTax = round2(outIgst + outCgst + outSgst);
  const totalItc = round2(itcIgst + itcCgst + itcSgst);
  const totalNetPayable = round2(totalOutTax - totalItc);

  const summaryRows: Record<string, string | number>[] = [
    {
      GSTR3B_Table: "3.1(a) Outward Taxable Supplies (Net of Credit Notes)",
      Taxable_Value: round2(taxableOutward),
      IGST: round2(outIgst),
      CGST: round2(outCgst),
      SGST: round2(outSgst),
      Total_Tax: totalOutTax,
    },
    {
      GSTR3B_Table: "3.1(c) Other Outward Supplies (Nil Rated / Exempted)",
      Taxable_Value: round2(nilOutward),
      IGST: 0,
      CGST: 0,
      SGST: 0,
      Total_Tax: 0,
    },
    {
      GSTR3B_Table: "4(A)(5) Eligible Input Tax Credit (All Other ITC)",
      Taxable_Value: round2(itcTaxable),
      IGST: round2(itcIgst),
      CGST: round2(itcCgst),
      SGST: round2(itcSgst),
      Total_Tax: totalItc,
    },
    {
      GSTR3B_Table: "6.1 Net Tax Liability (Output Tax - Eligible ITC)",
      Taxable_Value: round2(taxableOutward - itcTaxable),
      IGST: netIgst,
      CGST: netCgst,
      SGST: netSgst,
      Total_Tax: totalNetPayable,
    },
  ];

  const table32Rows = Array.from(interStateUnregMap.values()).map((r) => ({
    Place_Of_Supply: r.pos,
    Taxable_Value: round2(r.taxable),
    IGST: round2(r.igst),
  }));

  return {
    reportType: "gstr3b",
    title: "GSTR-3B Monthly Return Summary",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: outwardDocs.length + inwardDocs.length,
    summary: [
      { label: "Output Tax", value: totalOutTax, isCurrency: true },
      { label: "Eligible ITC", value: totalItc, isCurrency: true },
      { label: "Net GST Payable", value: totalNetPayable, isCurrency: true },
      { label: "Outward Taxable", value: round2(taxableOutward), isCurrency: true },
    ],
    sheets: [
      { name: "GSTR3B_Summary", rows: summaryRows },
      { name: "Table_3_2_InterState_B2C", rows: table32Rows },
    ],
    jsonPayload: {
      gstin,
      ret_period: fp,
      legalName: name,
      sup_details: {
        osup_det: {
          txval: round2(taxableOutward),
          iamt: round2(outIgst),
          camt: round2(outCgst),
          samt: round2(outSgst),
          csamt: 0,
        },
        osup_nil_exmp: {
          txval: round2(nilOutward),
        },
      },
      inter_sup: {
        unreg_details: table32Rows.map((r) => ({
          pos: String(r.Place_Of_Supply).slice(0, 2),
          txval: r.Taxable_Value,
          iamt: r.IGST,
        })),
      },
      itc_elg: {
        itc_avl: [
          {
            ty: "OTH",
            iamt: round2(itcIgst),
            camt: round2(itcCgst),
            samt: round2(itcSgst),
            csamt: 0,
          },
        ],
        itc_net: {
          iamt: round2(itcIgst),
          camt: round2(itcCgst),
          samt: round2(itcSgst),
          csamt: 0,
        },
      },
      net_payable: {
        igst: netIgst,
        cgst: netCgst,
        sgst: netSgst,
        total: totalNetPayable,
      },
    },
    previewColumns: ["GSTR3B_Table", "Taxable_Value", "IGST", "CGST", "SGST", "Total_Tax"],
    previewRows: summaryRows,
  };
}

function buildHsnSummaryReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);
  const scope: GstReportScope = options?.scope || "outward";

  const scoped = filterDocumentsForGstReport(allDocs, { ...options, scope });
  const rows = buildHsnRows(scoped, stateCode, scope === "outward" ? "outward_net" : "absolute");

  const totalTaxable = round2(rows.reduce((a, r) => a + Number(r.Taxable_Value || 0), 0));
  const totalTax = round2(rows.reduce((a, r) => a + Number(r.Total_Tax || 0), 0));
  const totalQty = round2(rows.reduce((a, r) => a + Number(r.Total_Qty || 0), 0));

  return {
    reportType: "hsn_summary",
    title: `HSN / SAC Tax Summary (${scope.toUpperCase()})`,
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: scoped.length,
    summary: [
      { label: "Unique HSN Buckets", value: rows.length },
      { label: "Total Quantity", value: totalQty },
      { label: "Taxable Value", value: totalTaxable, isCurrency: true },
      { label: "Total GST", value: totalTax, isCurrency: true },
    ],
    sheets: [{ name: "HSN_Summary", rows }],
    jsonPayload: {
      reportType: "hsn_summary",
      scope,
      gstin,
      fp,
      period: periodLabel,
      data: rows,
    },
    previewColumns: [
      "HSN_SAC",
      "Description",
      "UQC",
      "Total_Qty",
      "Rate_Pct",
      "Taxable_Value",
      "Total_Tax",
    ],
    previewRows: rows,
  };
}

function buildTaxRateSummaryReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);
  const scope: GstReportScope = options?.scope || "all";

  const scoped = filterDocumentsForGstReport(allDocs, {
    ...options,
    scope,
    docTypes: options?.docTypes || [...OUTWARD_DOC_TYPES, ...INWARD_DOC_TYPES],
  });

  interface SlabAgg {
    direction: "Outward" | "Inward";
    rate: number;
    docs: Set<string>;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
  }

  const map = new Map<string, SlabAgg>();

  for (const doc of scoped) {
    const isInward = INWARD_DOC_TYPES.includes(doc.docType);
    const direction: "Outward" | "Inward" = isInward ? "Inward" : "Outward";
    const isReduction =
      doc.docType === "credit_note" ||
      doc.docType === "sales_return" ||
      doc.docType === "debit_note" ||
      doc.docType === "purchase_return";
    const sign = isReduction ? -1 : 1;

    for (const b of splitDocumentByTaxRate(doc, stateCode)) {
      const key = `${direction}|${b.rate}`;
      const cur = map.get(key) || {
        direction,
        rate: b.rate,
        docs: new Set<string>(),
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
      };
      cur.docs.add(doc.id);
      cur.taxable += b.taxable * sign;
      cur.cgst += b.cgst * sign;
      cur.sgst += b.sgst * sign;
      cur.igst += b.igst * sign;
      map.set(key, cur);
    }
  }

  const rows = Array.from(map.values())
    .sort((a, b) => a.direction.localeCompare(b.direction) || a.rate - b.rate)
    .map((r) => {
      const totalTax = round2(r.cgst + r.sgst + r.igst);
      const taxable = round2(r.taxable);
      return {
        Direction: r.direction,
        GST_Rate_Pct: r.rate,
        Doc_Count: r.docs.size,
        Taxable_Value: taxable,
        CGST: round2(r.cgst),
        SGST: round2(r.sgst),
        IGST: round2(r.igst),
        Total_Tax: totalTax,
        Gross_Value: round2(taxable + totalTax),
      };
    });

  const outTax = round2(
    rows.filter((r) => r.Direction === "Outward").reduce((a, r) => a + Number(r.Total_Tax), 0)
  );
  const inTax = round2(
    rows.filter((r) => r.Direction === "Inward").reduce((a, r) => a + Number(r.Total_Tax), 0)
  );

  return {
    reportType: "tax_rate_summary",
    title: "GST Rate-Wise Slab Summary",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: scoped.length,
    summary: [
      { label: "Rate Slabs", value: rows.length },
      { label: "Documents", value: scoped.length },
      { label: "Outward Tax", value: outTax, isCurrency: true },
      { label: "Inward Tax", value: inTax, isCurrency: true },
    ],
    sheets: [{ name: "Rate_Slab_Summary", rows }],
    jsonPayload: {
      reportType: "tax_rate_summary",
      scope,
      gstin,
      fp,
      period: periodLabel,
      slabs: rows,
    },
    previewColumns: [
      "Direction",
      "GST_Rate_Pct",
      "Doc_Count",
      "Taxable_Value",
      "CGST",
      "SGST",
      "IGST",
      "Total_Tax",
    ],
    previewRows: rows,
  };
}

function buildPartyGstSummaryReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);
  const scope: GstReportScope = options?.scope || "all";

  const scoped = filterDocumentsForGstReport(allDocs, {
    ...options,
    scope,
    docTypes: options?.docTypes || [...OUTWARD_DOC_TYPES, ...INWARD_DOC_TYPES],
  });

  interface PartyAgg {
    partyName: string;
    partyGstin: string;
    direction: "Customer (Outward)" | "Supplier (Inward)";
    pos: string;
    count: number;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    totalTax: number;
    grandTotal: number;
    paid: number;
    balance: number;
  }

  const map = new Map<string, PartyAgg>();

  for (const doc of scoped) {
    const isInward = INWARD_DOC_TYPES.includes(doc.docType);
    const direction = isInward ? "Supplier (Inward)" : "Customer (Outward)";
    const partyGstin = normalizeGstin(doc.partyGstin) || "UNREGISTERED";
    const key = `${direction}|${doc.partyName.trim().toLowerCase()}|${partyGstin}`;
    const isReduction =
      doc.docType === "credit_note" ||
      doc.docType === "sales_return" ||
      doc.docType === "debit_note" ||
      doc.docType === "purchase_return";
    const sign = isReduction ? -1 : 1;

    const cur = map.get(key) || {
      partyName: doc.partyName,
      partyGstin,
      direction,
      pos: resolvePosLabel(doc, stateCode),
      count: 0,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      totalTax: 0,
      grandTotal: 0,
      paid: 0,
      balance: 0,
    };

    cur.count += 1;
    cur.taxable += doc.taxableTotal * sign;
    cur.cgst += doc.cgstTotal * sign;
    cur.sgst += doc.sgstTotal * sign;
    cur.igst += doc.igstTotal * sign;
    cur.totalTax += doc.taxTotal * sign;
    cur.grandTotal += doc.grandTotal * sign;
    cur.paid += doc.paidAmount * sign;
    cur.balance += doc.balanceDue * sign;
    map.set(key, cur);
  }

  const rows = Array.from(map.values())
    .sort((a, b) => b.grandTotal - a.grandTotal)
    .map((r) => ({
      Party_Name: r.partyName,
      GSTIN: r.partyGstin,
      Registration: r.partyGstin === "UNREGISTERED" ? "Unregistered" : "Registered (B2B)",
      Direction: r.direction,
      Place_Of_Supply: r.pos,
      Docs: r.count,
      Taxable_Value: round2(r.taxable),
      CGST: round2(r.cgst),
      SGST: round2(r.sgst),
      IGST: round2(r.igst),
      Total_Tax: round2(r.totalTax),
      Grand_Total: round2(r.grandTotal),
      Paid: round2(r.paid),
      Balance_Due: round2(r.balance),
    }));

  const registeredCount = rows.filter((r) => r.Registration === "Registered (B2B)").length;
  const totalTax = round2(rows.reduce((a, r) => a + Number(r.Total_Tax || 0), 0));
  const totalTurnover = round2(rows.reduce((a, r) => a + Number(r.Grand_Total || 0), 0));

  return {
    reportType: "party_gst_summary",
    title: "Party-Wise GST Summary",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: scoped.length,
    summary: [
      { label: "Total Parties", value: rows.length },
      { label: "Registered B2B", value: registeredCount },
      { label: "Total Tax", value: totalTax, isCurrency: true },
      { label: "Net Turnover", value: totalTurnover, isCurrency: true },
    ],
    sheets: [{ name: "Party_GST_Summary", rows }],
    jsonPayload: {
      reportType: "party_gst_summary",
      scope,
      gstin,
      fp,
      period: periodLabel,
      parties: rows,
    },
    previewColumns: [
      "Party_Name",
      "GSTIN",
      "Direction",
      "Docs",
      "Taxable_Value",
      "Total_Tax",
      "Grand_Total",
    ],
    previewRows: rows,
  };
}

function buildDocumentRegisterReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);
  const scope: GstReportScope = options?.scope || "all";

  const scoped = filterDocumentsForGstReport(allDocs, { ...options, scope });
  const rows = buildDocumentsExcelRows(scoped);
  const totalTaxable = round2(scoped.reduce((a, d) => a + d.taxableTotal, 0));
  const totalTax = round2(scoped.reduce((a, d) => a + d.taxTotal, 0));
  const totalGrand = round2(scoped.reduce((a, d) => a + d.grandTotal, 0));

  return {
    reportType: "document_register",
    title: "Complete GST Document Register",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: scoped.length,
    summary: [
      { label: "Documents", value: scoped.length },
      { label: "Taxable Total", value: totalTaxable, isCurrency: true },
      { label: "Total GST", value: totalTax, isCurrency: true },
      { label: "Grand Total", value: totalGrand, isCurrency: true },
    ],
    sheets: [
      {
        name: "GST_Register",
        rows,
        textColumns: ["EWay_Bill_No", "Consolidated_EWB_No", "Transport_Doc_No", "GSTIN", "Document_No"],
      },
    ],
    jsonPayload: {
      reportType: "document_register",
      scope,
      gstin,
      fp,
      period: periodLabel,
      documents: rows,
    },
    previewColumns: [
      "Document_No",
      "Type",
      "Date",
      "Party",
      "Taxable",
      "Grand_Total",
      "Status",
    ],
    previewRows: rows,
  };
}

function buildEwayBillRegisterReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const { gstin, name, stateCode } = resolveSellerInfo(options?.seller);
  const fp = resolveFp(options);
  const periodLabel = buildPeriodLabel(options);

  const eligible = filterDocumentsForGstReport(allDocs, {
    ...options,
    includeCancelled: false,
    docTypes: ["sales_invoice", "delivery_challan", "sales_return", "credit_note"],
  });

  const rows = eligible.map((d) => ({
    Document_No: d.documentNumber,
    Type: d.docType,
    Date: formatGstrDate(d.docDate),
    Party: d.partyName,
    GSTIN: normalizeGstin(d.partyGstin) || "URP",
    Place_Of_Supply: resolvePosLabel(d, stateCode),
    Taxable_Value: round2(d.taxableTotal),
    Total_Tax: round2(d.taxTotal),
    Grand_Total: round2(d.grandTotal),
    EWay_Bill_No: String(d.transportDetails?.ewayBillNo || ""),
    Consolidated_EWB_No: String(d.transportDetails?.consolidatedEwayBillNo || ""),
    Transport_Mode: d.transportDetails?.transMode
      ? getTransModeLabel(d.transportDetails.transMode)
      : "Road",
    Distance_KM: Number(d.transportDetails?.distanceKm || 100),
    Vehicle_No: String(d.transportDetails?.vehicleNumber || ""),
    Transport_Doc_No: String(d.transportDetails?.lrNumber || ""),
    From_Pincode: String(d.transportDetails?.fromPincode || STORE_METADATA.addressDetails.pincode),
    To_Pincode: String(d.transportDetails?.toPincode || d.billingPincode || ""),
  }));

  let jsonPayload: unknown;
  let validationWarning: string | undefined;
  try {
    jsonPayload = buildEwayBillJsonPayload(options?.seller || {}, eligible);
  } catch (err) {
    validationWarning = err instanceof Error ? err.message : "NIC validation warning";
    jsonPayload = {
      error: validationWarning,
      version: "1.0.0421",
      billLists: [],
      register: rows,
    };
  }

  const withEwbCount = rows.filter((r) => Boolean(r.EWay_Bill_No)).length;
  const totalValue = round2(eligible.reduce((a, d) => a + d.grandTotal, 0));

  return {
    reportType: "eway_bill_register",
    title: "e-Way Bill & Dispatch Register",
    periodLabel,
    fp,
    sellerGstin: gstin,
    sellerName: name,
    docCount: eligible.length,
    summary: [
      { label: "Eligible Docs", value: eligible.length },
      { label: "With EWB No.", value: withEwbCount },
      { label: "Pending EWB", value: eligible.length - withEwbCount },
      { label: "Consignment Value", value: totalValue, isCurrency: true },
    ],
    sheets: [
      {
        name: "EWay_Bill_Register",
        rows,
        textColumns: ["EWay_Bill_No", "Consolidated_EWB_No", "Transport_Doc_No", "GSTIN", "Document_No"],
      },
    ],
    jsonPayload,
    previewColumns: [
      "Document_No",
      "Date",
      "Party",
      "Grand_Total",
      "EWay_Bill_No",
      "Transport_Mode",
      "Vehicle_No",
    ],
    previewRows: rows,
  };
}

function buildAllInOneReport(
  allDocs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  const gstr3b = buildGstr3bReport(allDocs, options);
  const gstr1 = buildGstr1Report(allDocs, options);
  const gstr2 = buildGstr2Report(allDocs, options);
  const rates = buildTaxRateSummaryReport(allDocs, { ...options, scope: "all" });
  const parties = buildPartyGstSummaryReport(allDocs, { ...options, scope: "all" });
  const register = buildDocumentRegisterReport(allDocs, { ...options, scope: "all" });

  const sheets: GstReportSheet[] = [
    ...gstr3b.sheets,
    ...gstr1.sheets.filter((s) => s.name !== "GSTR1_Summary"),
    ...gstr2.sheets.filter((s) => s.name !== "GSTR2_Summary" && s.name !== "HSN_Inward"),
    ...rates.sheets,
    ...parties.sheets,
    ...register.sheets,
  ];

  // Deduplicate sheet names safely (Excel max 31 chars)
  const seen = new Set<string>();
  const uniqueSheets = sheets.map((s) => {
    let base = s.name.slice(0, 31);
    let candidate = base;
    let i = 2;
    while (seen.has(candidate)) {
      const suffix = `_${i}`;
      candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
      i += 1;
    }
    seen.add(candidate);
    return { ...s, name: candidate };
  });

  return {
    reportType: "all_in_one",
    title: "All-in-One CA / Accountant GST Pack",
    periodLabel: gstr3b.periodLabel,
    fp: gstr3b.fp,
    sellerGstin: gstr3b.sellerGstin,
    sellerName: gstr3b.sellerName,
    docCount: register.docCount,
    summary: gstr3b.summary,
    sheets: uniqueSheets,
    jsonPayload: {
      reportType: "all_in_one_gst_pack",
      gstin: gstr3b.sellerGstin,
      legalName: gstr3b.sellerName,
      fp: gstr3b.fp,
      period: gstr3b.periodLabel,
      gstr3b: gstr3b.jsonPayload,
      gstr1: gstr1.jsonPayload,
      gstr2: gstr2.jsonPayload,
      rateSlabs: rates.previewRows,
      partySummary: parties.previewRows,
    },
    previewColumns: gstr3b.previewColumns,
    previewRows: gstr3b.previewRows,
  };
}

export function buildGstReportData(
  reportType: GstReportType,
  docs: BusinessDocument[],
  options?: GstReportOptions
): GstReportData {
  switch (reportType) {
    case "gstr1":
      return buildGstr1Report(docs, options);
    case "gstr2":
      return buildGstr2Report(docs, options);
    case "gstr3b":
      return buildGstr3bReport(docs, options);
    case "hsn_summary":
      return buildHsnSummaryReport(docs, options);
    case "tax_rate_summary":
      return buildTaxRateSummaryReport(docs, options);
    case "party_gst_summary":
      return buildPartyGstSummaryReport(docs, options);
    case "document_register":
      return buildDocumentRegisterReport(docs, options);
    case "eway_bill_register":
      return buildEwayBillRegisterReport(docs, options);
    case "all_in_one":
      return buildAllInOneReport(docs, options);
    default:
      return buildGstr1Report(docs, options);
  }
}

function applyTextColumnFormatting(ws: XLSX.WorkSheet, textColumns?: string[]) {
  const headersToForce = new Set([...DEFAULT_TEXT_COLUMNS, ...(textColumns || [])]);
  const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
  if (!range) return;

  for (let c = range.s.c; c <= range.e.c; c++) {
    const headerCell = ws[XLSX.utils.encode_cell({ r: 0, c })];
    if (!headerCell || !headersToForce.has(String(headerCell.v))) continue;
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

export function buildGstReportWorkbook(report: GstReportData): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const sheet of report.sheets) {
    const safeName = sheet.name.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet1";
    const rows =
      sheet.rows.length > 0
        ? sheet.rows
        : [{ Info: `No records for ${sheet.name} (${report.periodLabel})` }];
    const ws = XLSX.utils.json_to_sheet(rows);
    applyTextColumnFormatting(ws, sheet.textColumns);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  return wb;
}

function escapeCsvCell(value: string | number | undefined | null): string {
  const s = value === undefined || value === null ? "" : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildGstReportCsv(report: GstReportData): string {
  const nonEmptySheets = report.sheets.filter((s) => s.rows.length > 0);
  if (nonEmptySheets.length === 0) {
    return `\uFEFFReport,GSTIN,Period,Status\r\n${escapeCsvCell(report.title)},${escapeCsvCell(
      report.sellerGstin
    )},${escapeCsvCell(report.periodLabel)},No matching records\r\n`;
  }

  if (nonEmptySheets.length === 1) {
    const rows = nonEmptySheets[0].rows;
    const headers = Object.keys(rows[0]);
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(",")),
    ];
    return `\uFEFF${lines.join("\r\n")}\r\n`;
  }

  // Multi-sheet CSV: emit clear section blocks so every table remains cleanly parseable
  const chunks: string[] = [];
  for (const sheet of nonEmptySheets) {
    const headers = Object.keys(sheet.rows[0]);
    chunks.push(`# ${sheet.name}`);
    chunks.push(headers.map(escapeCsvCell).join(","));
    for (const row of sheet.rows) {
      chunks.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
    }
    chunks.push("");
  }
  return `\uFEFF${chunks.join("\r\n")}`;
}

export function buildGstReportPdf(report: GstReportData): jsPDF {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const usableWidth = pageWidth - margin * 2;

  const drawHeader = (yStart: number) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.text(report.title, margin, yStart);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(
      `${report.sellerName}  |  GSTIN: ${report.sellerGstin}  |  Period: ${report.periodLabel}`,
      margin,
      yStart + 5.5
    );
    pdf.text(
      `Generated: ${new Date().toISOString().slice(0, 10)}  |  Documents: ${report.docCount}`,
      pageWidth - margin,
      yStart + 5.5,
      { align: "right" }
    );
    pdf.setDrawColor(210);
    pdf.line(margin, yStart + 8, pageWidth - margin, yStart + 8);
    return yStart + 13;
  };

  let y = drawHeader(14);

  // Summary strip
  if (report.summary.length > 0) {
    const boxW = usableWidth / report.summary.length;
    report.summary.forEach((item, idx) => {
      const x = margin + idx * boxW;
      pdf.setFillColor(246, 247, 249);
      pdf.roundedRect(x, y, boxW - 2, 12, 1.5, 1.5, "F");
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.5);
      pdf.text(String(item.label), x + 2.5, y + 4.5);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9.5);
      const valStr = item.isCurrency
        ? `INR ${Number(item.value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : String(item.value);
      pdf.text(valStr, x + 2.5, y + 9.8);
    });
    y += 17;
  }

  for (const sheet of report.sheets) {
    if (y > pageHeight - 28) {
      pdf.addPage();
      y = drawHeader(14);
    }

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(sheet.name.replace(/_/g, " "), margin, y);
    y += 4.5;

    if (sheet.rows.length === 0) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(8);
      pdf.text("No records in this section for the selected period.", margin, y);
      y += 7;
      continue;
    }

    const headers = Object.keys(sheet.rows[0]);
    const colCount = headers.length;
    const colWidth = usableWidth / colCount;

    const drawTableHeader = () => {
      pdf.setFillColor(235, 238, 243);
      pdf.rect(margin, y, usableWidth, 6.5, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7);
      headers.forEach((h, idx) => {
        const label = h.replace(/_/g, " ").slice(0, Math.max(6, Math.floor(colWidth / 1.7)));
        pdf.text(label, margin + idx * colWidth + 1.5, y + 4.3);
      });
      y += 6.5;
    };

    drawTableHeader();

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);

    for (const row of sheet.rows) {
      if (y > pageHeight - 16) {
        pdf.addPage();
        y = drawHeader(14);
        drawTableHeader();
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7);
      }

      headers.forEach((h, idx) => {
        const raw = row[h];
        const formatted =
          typeof raw === "number"
            ? Number.isInteger(raw)
              ? String(raw)
              : raw.toFixed(2)
            : String(raw ?? "");
        const maxChars = Math.max(6, Math.floor(colWidth / 1.65));
        const clipped =
          formatted.length > maxChars ? `${formatted.slice(0, maxChars - 1)}…` : formatted;
        pdf.text(clipped, margin + idx * colWidth + 1.5, y + 4.2);
      });
      pdf.setDrawColor(235);
      pdf.line(margin, y + 5.6, pageWidth - margin, y + 5.6);
      y += 5.8;
    }

    y += 5;
  }

  return pdf;
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function buildGstExportFilename(
  report: GstReportData,
  format: GstExportFormat
): string {
  const prefixMap: Record<GstReportType, string> = {
    gstr1: "GSTR1",
    gstr2: "GSTR2_ITC",
    gstr3b: "GSTR3B",
    hsn_summary: "GST_HSN_Summary",
    tax_rate_summary: "GST_Rate_Summary",
    party_gst_summary: "GST_Party_Summary",
    document_register: "GST_Register",
    eway_bill_register: "EWayBill",
    all_in_one: "GST_Complete_Pack",
  };
  const safeGstin = report.sellerGstin.replace(/[^A-Za-z0-9]/g, "") || "GST";
  return `${prefixMap[report.reportType]}_${safeGstin}_${report.fp}.${format}`;
}

export function exportGstReport(
  reportType: GstReportType,
  format: GstExportFormat,
  docs: BusinessDocument[],
  options?: GstReportOptions
): GstExportResult {
  if (reportType === "eway_bill_register" && format === "json") {
    const eligible = filterDocumentsForGstReport(docs, {
      ...options,
      includeCancelled: false,
      docTypes: ["sales_invoice", "delivery_challan", "sales_return", "credit_note"],
    });
    // Validate with strict NIC builder so transport errors surface clearly to the user
    const payload = buildEwayBillJsonPayload(options?.seller || {}, eligible);
    const report = buildGstReportData(reportType, docs, options);
    const filename = buildGstExportFilename(report, "json");
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    triggerFileDownload(blob, filename);
    return {
      filename,
      reportType,
      format,
      docCount: payload.billLists.length,
      sheetCount: 1,
      rowCount: payload.billLists.length,
    };
  }

  const report = buildGstReportData(reportType, docs, options);
  const filename = buildGstExportFilename(report, format);
  const totalRows = report.sheets.reduce((acc, s) => acc + s.rows.length, 0);

  if (format === "xlsx") {
    const wb = buildGstReportWorkbook(report);
    XLSX.writeFile(wb, filename);
  } else if (format === "csv") {
    const csv = buildGstReportCsv(report);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerFileDownload(blob, filename);
  } else if (format === "json") {
    const blob = new Blob([JSON.stringify(report.jsonPayload, null, 2)], {
      type: "application/json",
    });
    triggerFileDownload(blob, filename);
  } else if (format === "pdf") {
    const pdf = buildGstReportPdf(report);
    pdf.save(filename);
  }

  return {
    filename,
    reportType,
    format,
    docCount: report.docCount,
    sheetCount: report.sheets.length,
    rowCount: totalRows,
  };
}
