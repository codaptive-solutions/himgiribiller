import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import { isHimgiriOrganization, STORE_METADATA } from "@/config/brand";
import {
  encodeUtf8Base64,
  extractPdfStructuredInput,
  HIMGIRI_PDF_META_PREFIX,
  type PdfExtractedPayload,
} from "@/utils/pdfBulkParser";
import { inferLadderHsn } from "@/utils/bundlePricing";
import { getTransModeLabel } from "@/utils/ewayBillValidation";
import { isValidGSTIN, STATE_CODE_MAP } from "@/utils/gstinLookup";
import {
  calculateInvoiceBreakdown,
  extractStateCode,
  isInterStateSupply,
} from "@/utils/invoiceCalculations";
import { reconcilePartyLedger } from "@/utils/ledgerReconciliation";
import { resolveStepsCount, resolveTankLitres } from "@/utils/stepPricing";
import {
  PRODUCT_ITEM_KIND_LABELS,
  resolveProductItemKind,
  type ProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import type {
  CreditTransactionRecord,
  PartyRecord,
  PartyType,
} from "@/services/partiesService";
import type {
  BusinessDocument,
  DocumentLineItem,
  DocumentStatus,
  DocumentType,
} from "@/types/documents";
import type { EwayBillRecord } from "@/types/ewayBill";
import type { InwardRequestRecord } from "@/types/inwardRequests";

export type BulkEntityType =
  | "products"
  | "sales_invoices"
  | "purchase_invoices"
  | "parties"
  | "party_balances"
  | "khata_transactions"
  | "other_documents"
  | "inward_requests"
  | "eway_bills"
  | "full_backup";

export type BulkFileFormat = "xlsx" | "csv" | "json" | "pdf";
export type BulkDuplicateMode = "upsert" | "skip" | "create_new";

export interface BulkEntityDefinition {
  id: BulkEntityType;
  title: string;
  shortTitle: string;
  description: string;
  category: "masters" | "transactions" | "balances" | "operations";
  supportsImport: boolean;
  exportFormats: BulkFileFormat[];
  templateFormats: Array<"xlsx" | "csv">;
}

export const BULK_ENTITY_CATALOG: BulkEntityDefinition[] = [
  {
    id: "products",
    title: "Products & Inventory Catalog",
    shortTitle: "Products",
    description:
      "Ladders, assemblies, components, raw materials, general items & services with HSN, GST%, prices and stock.",
    category: "masters",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "sales_invoices",
    title: "Sales Invoices",
    shortTitle: "Sales Invoices",
    description:
      "B2B/B2C GST sales invoices with multi-line items, taxes, payment status, transport & e-Way Bill fields.",
    category: "transactions",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "purchase_invoices",
    title: "Purchase Invoices",
    shortTitle: "Purchase Invoices",
    description:
      "Supplier bills with ITC tax breakup, reference bill numbers, due dates, payment tracking & stock inward.",
    category: "transactions",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "parties",
    title: "Parties (Customers & Suppliers)",
    shortTitle: "Parties",
    description:
      "Customer and supplier directory with GSTIN, PAN, addresses, credit limits, opening balances & step rates.",
    category: "masters",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "party_balances",
    title: "Party Opening & Closing Balances",
    shortTitle: "Party Balances",
    description:
      "Receivable/payable balances, credit limits, and reconciled closing dues across all customers & suppliers.",
    category: "balances",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "khata_transactions",
    title: "Khata / Balance Transactions",
    shortTitle: "Khata Entries",
    description:
      "Udhar Khata ledger entries: payments received/paid, debit/credit adjustments, UTRs & payment modes.",
    category: "balances",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "other_documents",
    title: "Quotations, Challans, Returns & Notes",
    shortTitle: "Other Vouchers",
    description:
      "Quotations, proforma invoices, delivery challans, sales/purchase returns, credit/debit notes & payments.",
    category: "transactions",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: ["xlsx", "csv"],
  },
  {
    id: "inward_requests",
    title: "Inventory Inward QC Requests",
    shortTitle: "Inward Requests",
    description:
      "Export warehouse/store QC verification queue, requested vs approved quantities & StockFlow sync status.",
    category: "operations",
    supportsImport: false,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: [],
  },
  {
    id: "eway_bills",
    title: "e-Way Bills Register",
    shortTitle: "e-Way Bills",
    description:
      "Export Part-A/Part-B e-Way Bills, vehicle numbers, transport modes, distances & validity timestamps.",
    category: "operations",
    supportsImport: false,
    exportFormats: ["xlsx", "pdf", "csv", "json"],
    templateFormats: [],
  },
  {
    id: "full_backup",
    title: "Complete Workspace Backup / Restore",
    shortTitle: "Full Backup",
    description:
      "All-in-one multi-sheet Excel, PDF or JSON archive of products, parties, balances, Khata, invoices & operations.",
    category: "operations",
    supportsImport: true,
    exportFormats: ["xlsx", "pdf", "json"],
    templateFormats: [],
  },
];

export interface BulkWorkspaceDataset {
  orgName?: string;
  sellerGstin?: string;
  sellerStateCode?: string;
  products?: ProductRecord[];
  customers?: PartyRecord[];
  suppliers?: PartyRecord[];
  transactions?: CreditTransactionRecord[];
  documents?: BusinessDocument[];
  inwardRequests?: InwardRequestRecord[];
  ewayBills?: EwayBillRecord[];
}

export interface BulkExportOptions {
  fromDate?: string;
  toDate?: string;
  partyTypeFilter?: "all" | PartyType;
  productKindFilter?: "all" | ProductItemKind;
  docTypes?: DocumentType[];
  filename?: string;
  isHimgiri?: boolean;
  enableStepRate?: boolean;
  enableLitreRate?: boolean;
}

export interface BulkExportSheet {
  name: string;
  rows: Record<string, string | number>[];
  textColumns?: string[];
}

export interface BulkExportPackage {
  entityType: BulkEntityType;
  title: string;
  filenameBase: string;
  sheets: BulkExportSheet[];
  jsonPayload: unknown;
  recordCount: number;
}

export interface BulkRowIssue {
  rowNumber: number;
  severity: "error" | "warning";
  field?: string;
  message: string;
  identifier?: string;
}

export interface ParsedBulkProductRow {
  rowNumber: number;
  data: Partial<ProductRecord> & { name: string };
  issues: BulkRowIssue[];
}

export interface ParsedBulkPartyRow {
  rowNumber: number;
  partyType: PartyType;
  data: Partial<PartyRecord> & { name: string };
  issues: BulkRowIssue[];
}

export interface ParsedBulkBalanceRow {
  rowNumber: number;
  partyType: PartyType;
  partyName: string;
  phone: string;
  gstin: string;
  openingBalance: number;
  balanceType: "receivable" | "payable";
  creditLimit?: number;
  stepRate?: number;
  litreRate?: number;
  issues: BulkRowIssue[];
}

export interface ParsedBulkKhataRow {
  rowNumber: number;
  partyType?: PartyType;
  partyName: string;
  phone: string;
  gstin: string;
  type: "credit" | "debit" | "payment";
  amount: number;
  paymentMode: string;
  date: string;
  description: string;
  referenceId: string;
  referenceType: string;
  issues: BulkRowIssue[];
}

export interface ParsedBulkDocumentRow {
  rowNumber: number;
  autoGenerateNumber: boolean;
  document: Omit<BusinessDocument, "id" | "organizationId">;
  issues: BulkRowIssue[];
}

export interface BulkImportParseResult {
  entityType: BulkEntityType;
  sourceFormat: BulkFileFormat;
  totalRows: number;
  validCount: number;
  errorCount: number;
  warningCount: number;
  issues: BulkRowIssue[];
  products: ParsedBulkProductRow[];
  parties: ParsedBulkPartyRow[];
  balances: ParsedBulkBalanceRow[];
  khataTransactions: ParsedBulkKhataRow[];
  documents: ParsedBulkDocumentRow[];
}

export interface BulkParseOptions {
  defaultPartyType?: PartyType;
  defaultDocType?: DocumentType;
  sellerGstin?: string;
  sellerStateCode?: string;
  isHimgiri?: boolean;
  enableStepRate?: boolean;
  enableLitreRate?: boolean;
}

const DEFAULT_TEXT_COLUMNS = new Set([
  "SKU",
  "Barcode",
  "HSN",
  "HSN_Code",
  "HSN_SAC",
  "GSTIN",
  "Party_GSTIN",
  "From_GSTIN",
  "To_GSTIN",
  "PAN",
  "Phone",
  "Party_Phone",
  "State_Code",
  "Pincode",
  "Billing_Pincode",
  "From_Pincode",
  "To_Pincode",
  "Document_No",
  "Reference_No",
  "Original_Invoice_No",
  "EWay_Bill_No",
  "Consolidated_EWB_No",
  "Transport_Doc_No",
  "Trans_Doc_No",
  "Vehicle_No",
  "Transaction_ID",
  "Request_No",
]);

const VALID_ITEM_KINDS = new Set<ProductItemKind>([
  "finished",
  "assembly",
  "tank",
  "component",
  "raw_material",
  "general",
  "service",
]);

const VALID_DOC_TYPES = new Set<DocumentType>([
  "sales_invoice",
  "quotation",
  "proforma_invoice",
  "delivery_challan",
  "credit_note",
  "sales_return",
  "payment_in",
  "purchase_invoice",
  "debit_note",
  "purchase_return",
  "payment_out",
]);

const VALID_DOC_STATUSES = new Set<DocumentStatus>([
  "paid",
  "partial",
  "unpaid",
  "overdue",
  "draft",
  "cancelled",
  "received",
  "sent",
  "converted",
]);

function round2(val: number): number {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

function cleanStr(val: unknown): string {
  if (val === undefined || val === null) return "";
  return String(val).trim();
}

export function normalizeHeaderKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[₹%()[\]{}]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeRowKeys(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const norm = normalizeHeaderKey(k);
    if (norm && out[norm] === undefined) {
      out[norm] = v;
    }
  }
  return out;
}

function pickField(normRow: Record<string, unknown>, aliases: string[]): unknown {
  for (const alias of aliases) {
    const val = normRow[alias];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return val;
    }
  }
  return undefined;
}

function parseNum(val: unknown, fallback = 0): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  const s = cleanStr(val)
    .replace(/^(?:INR|Rs\.?)\s*/i, "")
    .replace(/[₹,\s%]/g, "");
  if (!s) return fallback;
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

function parseQtyAndUnit(rawQty: unknown, rawUnit: unknown): { quantity: number; unit: string } {
  const unitStr = cleanStr(rawUnit).toUpperCase();
  if (typeof rawQty === "number") {
    return { quantity: Number.isFinite(rawQty) ? rawQty : 0, unit: unitStr || "PCS" };
  }
  const s = cleanStr(rawQty);
  const combined = s.match(/^(\d+(?:\.\d+)?)\s*([A-Za-z]+)$/);
  if (combined) {
    return {
      quantity: Number(combined[1]) || 0,
      unit: unitStr || combined[2].toUpperCase(),
    };
  }
  return { quantity: parseNum(rawQty, 0), unit: unitStr || "PCS" };
}

function parseOptionalNum(val: unknown): number | undefined {
  if (val === undefined || val === null || cleanStr(val) === "") return undefined;
  const n = parseNum(val, Number.NaN);
  return Number.isFinite(n) ? n : undefined;
}

function parseBool(val: unknown, fallback = false): boolean {
  if (typeof val === "boolean") return val;
  const s = cleanStr(val).toLowerCase();
  if (!s) return fallback;
  if (["true", "yes", "y", "1", "enabled", "active"].includes(s)) return true;
  if (["false", "no", "n", "0", "disabled", "inactive"].includes(s)) return false;
  return fallback;
}

export function normalizeDateInput(val: unknown, fallbackIso = ""): string {
  if (typeof val === "number" && Number.isFinite(val) && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF?.parse_date_code?.(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, "0")}-${String(parsed.m).padStart(2, "0")}-${String(
        parsed.d
      ).padStart(2, "0")}`;
    }
  }
  const s = cleanStr(val);
  if (!s) return fallbackIso;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const mo = Number(m);
    const dy = Number(d);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${y}-${String(mo).padStart(2, "0")}-${String(dy).padStart(2, "0")}`;
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY (Indian GST standard)
  const inMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (inMatch) {
    const [, d, m, y] = inMatch;
    const mo = Number(m);
    const dy = Number(d);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${y}-${String(mo).padStart(2, "0")}-${String(dy).padStart(2, "0")}`;
    }
  }

  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toISOString().slice(0, 10);
  }
  return fallbackIso;
}

export function normalizePhoneDigits(phone?: string | null): string {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function parseItemKind(
  raw: unknown,
  category?: string,
  steps?: number | null,
  litres?: number | null
): ProductItemKind {
  const s = cleanStr(raw).toLowerCase().replace(/[\s/-]+/g, "_");
  if (VALID_ITEM_KINDS.has(s as ProductItemKind)) return s as ProductItemKind;
  if (s.includes("tank")) return "tank";
  if (s.includes("finished") || s === "ladder" || s === "ladders") return "finished";
  if (s.includes("assembly")) return "assembly";
  if (s.includes("component") || s.includes("spare") || s.includes("fitting")) return "component";
  if (s.includes("raw")) return "raw_material";
  if (s.includes("service")) return "service";
  if (s.includes("non_ladder") || s.includes("general")) return "general";
  return resolveProductItemKind({ category, steps, litres });
}

function parsePartyType(raw: unknown, fallback: PartyType = "customer"): PartyType {
  const s = cleanStr(raw).toLowerCase();
  if (!s) return fallback;
  if (
    ["supplier", "vendor", "seller", "creditor", "suppliers", "vendors"].includes(s) ||
    s.includes("supplier") ||
    s.includes("vendor")
  ) {
    return "supplier";
  }
  if (
    ["customer", "buyer", "client", "dealer", "debtor", "customers", "buyers"].includes(s) ||
    s.includes("customer") ||
    s.includes("buyer")
  ) {
    return "customer";
  }
  return fallback;
}

function parseBalanceType(
  raw: unknown,
  fallback: "receivable" | "payable"
): "receivable" | "payable" {
  const s = cleanStr(raw).toLowerCase();
  if (!s) return fallback;
  if (["payable", "pay", "cr", "credit", "to_pay", "to pay", "liability"].includes(s) || s.includes("pay")) {
    return "payable";
  }
  if (
    ["receivable", "collect", "dr", "debit", "to_collect", "to collect", "due"].includes(s) ||
    s.includes("receiv") ||
    s.includes("collect")
  ) {
    return "receivable";
  }
  return fallback;
}

function parseDocType(raw: unknown, fallback: DocumentType = "sales_invoice"): DocumentType {
  const s = cleanStr(raw).toLowerCase().replace(/[\s-]+/g, "_");
  if (VALID_DOC_TYPES.has(s as DocumentType)) return s as DocumentType;
  if (s.includes("purchase_return")) return "purchase_return";
  if (s.includes("purchase")) return "purchase_invoice";
  if (s.includes("sales_return")) return "sales_return";
  if (s.includes("quotation") || s.includes("quote") || s.includes("estimate")) return "quotation";
  if (s.includes("proforma")) return "proforma_invoice";
  if (s.includes("challan") || s === "dc") return "delivery_challan";
  if (s.includes("credit_note")) return "credit_note";
  if (s.includes("debit_note")) return "debit_note";
  if (s.includes("payment_in") || s === "receipt") return "payment_in";
  if (s.includes("payment_out") || s === "payout") return "payment_out";
  if (s.includes("sales") || s.includes("invoice")) return "sales_invoice";
  return fallback;
}

function parseKhataType(raw: unknown): "credit" | "debit" | "payment" | null {
  const s = cleanStr(raw).toLowerCase();
  if (!s) return null;
  if (["payment", "paid", "receipt", "received", "pay", "settlement"].includes(s)) return "payment";
  if (["debit", "dr", "sale", "due", "receivable"].includes(s)) return "debit";
  if (["credit", "cr", "purchase", "payable"].includes(s)) return "credit";
  return null;
}

function isRowEmpty(row: Record<string, unknown>): boolean {
  return Object.values(row).every((v) => cleanStr(v) === "");
}

function filterByDateRange<T>(
  items: T[],
  getDate: (item: T) => string | undefined,
  fromDate?: string,
  toDate?: string
): T[] {
  const from = normalizeDateInput(fromDate);
  const to = normalizeDateInput(toDate);
  if (!from && !to) return items;
  return items.filter((item) => {
    const d = normalizeDateInput(getDate(item));
    if (!d) return false;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  });
}

// =============================================================================
// EXPORT ROW BUILDERS
// =============================================================================

export function buildProductsExportRows(
  products: ProductRecord[],
  includeTankLitres = false
): Record<string, string | number>[] {
  return products.map((p) => {
    const kind = resolveProductItemKind(p);
    return {
      Name: p.name,
      SKU: p.sku || "",
      Barcode: p.barcode || "",
      HSN_Code: p.hsn_code || "",
      Category: p.category || "",
      Item_Kind: kind,
      Kind_Label: PRODUCT_ITEM_KIND_LABELS[kind] || kind,
      Material: p.material || "",
      Steps: p.steps ?? "",
      ...(includeTankLitres ? { Litres: p.litres ?? "" } : {}),
      Unit: p.unit || "PCS",
      Alt_Unit: p.alt_unit || "",
      Alt_Unit_Conversion: p.alt_unit_conversion ?? "",
      Purchase_Price: round2(p.purchase_price),
      Selling_Price: round2(p.selling_price),
      MRP: round2(p.mrp),
      GST_Rate: round2(p.gst_rate),
      Stock_Quantity: Number(p.stock_quantity || 0),
      Low_Stock_Alert: Number(p.low_stock_alert ?? 5),
      Track_In_Stockflow: p.track_in_stockflow ? "Yes" : "No",
    };
  });
}

export function buildPartiesExportRows(
  customers: PartyRecord[],
  suppliers: PartyRecord[],
  filterType: "all" | PartyType = "all",
  includeTankLitreRate = false,
  includeStepRate = true
): Record<string, string | number>[] {
  const list = [
    ...(filterType === "all" || filterType === "customer" ? customers : []),
    ...(filterType === "all" || filterType === "supplier" ? suppliers : []),
  ];
  return list.map((p) => ({
    Party_Type: p.party_type,
    Name: p.name,
    Company_Name: p.company_name || p.name,
    Phone: p.phone || "",
    Email: p.email || "",
    GSTIN: p.gstin || "",
    PAN: p.pan || "",
    Address: p.address || "",
    City: p.city || "",
    State: p.state || "",
    State_Code: p.state_code || "",
    Pincode: p.pincode || "",
    Opening_Balance: round2(p.opening_balance),
    Balance_Type: p.balance_type || (p.party_type === "supplier" ? "payable" : "receivable"),
    Credit_Limit: round2(p.credit_limit || 0),
    ...(includeStepRate ? { Step_Rate: round2(p.step_rate || 0) } : {}),
    ...(includeTankLitreRate ? { Litre_Rate: round2(p.litre_rate || 0) } : {}),
    Volume_Tier_Discount: p.apply_volume_tier_discount === false ? "No" : "Yes",
  }));
}

export function buildPartyBalancesExportRows(
  customers: PartyRecord[],
  suppliers: PartyRecord[],
  transactions: CreditTransactionRecord[],
  filterType: "all" | PartyType = "all",
  includeTankLitreRate = false,
  includeStepRate = true
): Record<string, string | number>[] {
  const parties = [
    ...(filterType === "all" || filterType === "customer" ? customers : []),
    ...(filterType === "all" || filterType === "supplier" ? suppliers : []),
  ];

  const txnsByParty = new Map<string, CreditTransactionRecord[]>();
  for (const t of transactions) {
    const key = `${t.party_type}:${t.party_id}`;
    const arr = txnsByParty.get(key) || [];
    arr.push(t);
    txnsByParty.set(key, arr);
  }

  return parties.map((p) => {
    const partyTxns = txnsByParty.get(`${p.party_type}:${p.id}`) || [];
    const totalDebit = round2(
      partyTxns.reduce((acc, t) => acc + (t.type === "debit" ? Number(t.amount || 0) : 0), 0)
    );
    const totalCreditPaid = round2(
      partyTxns.reduce(
        (acc, t) => acc + (t.type === "credit" || t.type === "payment" ? Number(t.amount || 0) : 0),
        0
      )
    );
    const reconciled = reconcilePartyLedger(
      p.opening_balance,
      p.balance_type,
      partyTxns.map((t) => ({
        id: t.id,
        date: (t.created_at || "").slice(0, 10),
        kind: t.type === "payment" ? "payment" : "invoice",
        reference: t.reference_type || t.type,
        description: t.description || t.payment_mode,
        debit: t.type === "debit" ? Number(t.amount) : 0,
        credit: t.type === "credit" || t.type === "payment" ? Number(t.amount) : 0,
      }))
    );
    const closingSigned = reconciled.closingBalance;
    const netStatus =
      closingSigned > 0 ? "Receivable" : closingSigned < 0 ? "Payable" : "Settled";
    const latestTxn = [...partyTxns].sort((a, b) =>
      String(b.created_at || "").localeCompare(String(a.created_at || ""))
    )[0];

    return {
      Party_Type: p.party_type,
      Party_Name: p.name,
      Phone: p.phone || "",
      GSTIN: p.gstin || "",
      Opening_Balance: round2(p.opening_balance),
      Balance_Type: p.balance_type,
      Total_Debit: totalDebit,
      Total_Credit_Paid: totalCreditPaid,
      Closing_Balance_Signed: closingSigned,
      Closing_Balance: round2(Math.abs(closingSigned)),
      Net_Status: netStatus,
      Credit_Limit: round2(p.credit_limit || 0),
      ...(includeStepRate ? { Step_Rate: round2(p.step_rate || 0) } : {}),
      ...(includeTankLitreRate ? { Litre_Rate: round2(p.litre_rate || 0) } : {}),
      Last_Transaction_Date: latestTxn ? normalizeDateInput(latestTxn.created_at) : "",
    };
  });
}

export function buildKhataTransactionsExportRows(
  transactions: CreditTransactionRecord[],
  customers: PartyRecord[],
  suppliers: PartyRecord[],
  filterType: "all" | PartyType = "all"
): Record<string, string | number>[] {
  const partyMap = new Map<string, PartyRecord>();
  for (const c of customers) partyMap.set(`customer:${c.id}`, c);
  for (const s of suppliers) partyMap.set(`supplier:${s.id}`, s);

  return transactions
    .filter((t) => filterType === "all" || t.party_type === filterType)
    .map((t) => {
      const party = partyMap.get(`${t.party_type}:${t.party_id}`);
      return {
        Transaction_ID: t.id,
        Date: normalizeDateInput(t.created_at),
        Party_Type: t.party_type,
        Party_Name: party?.name || t.party_id,
        Phone: party?.phone || "",
        GSTIN: party?.gstin || "",
        Entry_Type: t.type,
        Amount: round2(t.amount),
        Payment_Mode: t.payment_mode || "Cash",
        Description: t.description || "",
        Reference_No: t.reference_id || "",
        Reference_Type: t.reference_type || "",
      };
    });
}

export function buildDocumentSummaryExportRows(
  docs: BusinessDocument[]
): Record<string, string | number>[] {
  return docs.map((d) => ({
    Document_No: d.documentNumber,
    Doc_Type: d.docType,
    Doc_Date: normalizeDateInput(d.docDate),
    Due_Date: normalizeDateInput(d.dueDate),
    Reference_No: d.referenceNumber || "",
    Party_Type: d.partyType || (d.docType.startsWith("purchase") ? "supplier" : "customer"),
    Party_Name: d.partyName,
    Party_Phone: d.partyPhone || "",
    Party_Email: d.partyEmail || "",
    Party_GSTIN: d.partyGstin || "",
    Party_Address: d.partyAddress || "",
    Billing_Address: d.billingAddress || "",
    Billing_Pincode: d.billingPincode || "",
    Place_Of_Supply: d.placeOfSupply || "",
    Tax_Mode: d.defaultTaxType || "exclusive",
    Payment_Terms: d.paymentTerms || "",
    Payment_Method: d.paymentMethod || "",
    Subtotal: round2(d.subtotal),
    Discount_Total: round2(d.discountTotal),
    Taxable_Total: round2(d.taxableTotal),
    CGST: round2(d.cgstTotal),
    SGST: round2(d.sgstTotal),
    IGST: round2(d.igstTotal),
    Tax_Total: round2(d.taxTotal),
    Round_Off: round2(d.roundOff),
    Grand_Total: round2(d.grandTotal),
    Paid_Amount: round2(d.paidAmount),
    Balance_Due: round2(d.balanceDue),
    Status: d.status,
    Original_Invoice_No: d.originalInvoiceNumber || "",
    Original_Invoice_Date: normalizeDateInput(d.originalInvoiceDate),
    Return_Reason: d.returnReason || "",
    EWay_Bill_No: String(d.transportDetails?.ewayBillNo || ""),
    Consolidated_EWB_No: String(d.transportDetails?.consolidatedEwayBillNo || ""),
    Transport_Mode: d.transportDetails?.transMode
      ? getTransModeLabel(d.transportDetails.transMode)
      : "",
    Vehicle_No: String(d.transportDetails?.vehicleNumber || ""),
    Transport_Doc_No: String(d.transportDetails?.lrNumber || ""),
    Transporter_Name: String(d.transportDetails?.transporterName || ""),
    Transporter_ID: String(d.transportDetails?.transporterId || ""),
    Distance_Km: d.transportDetails?.distanceKm ?? "",
    From_Pincode: String(d.transportDetails?.fromPincode || ""),
    To_Pincode: String(d.transportDetails?.toPincode || ""),
    Dispatch_Date: normalizeDateInput(d.transportDetails?.dispatchDate),
    Notes: d.notes || "",
    Terms: d.terms || "",
    Item_Count: d.items.length,
  }));
}

export function buildDocumentLineItemExportRows(
  docs: BusinessDocument[],
  includeTankLitres = false,
  includeStepRate = true
): Record<string, string | number>[] {
  const rows: Record<string, string | number>[] = [];

  for (const d of docs) {
    const baseHeader = {
      Document_No: d.documentNumber,
      Doc_Type: d.docType,
      Doc_Date: normalizeDateInput(d.docDate),
      Due_Date: normalizeDateInput(d.dueDate),
      Reference_No: d.referenceNumber || "",
      Party_Type: d.partyType || (d.docType.startsWith("purchase") ? "supplier" : "customer"),
      Party_Name: d.partyName,
      Party_Phone: d.partyPhone || "",
      Party_Email: d.partyEmail || "",
      Party_GSTIN: d.partyGstin || "",
      Party_Address: d.partyAddress || "",
      Billing_Pincode: d.billingPincode || "",
      Place_Of_Supply: d.placeOfSupply || "",
      Tax_Mode: d.defaultTaxType || "exclusive",
      Payment_Method: d.paymentMethod || "",
      Paid_Amount: round2(d.paidAmount),
      Status: d.status,
      Round_Off: round2(d.roundOff),
      EWay_Bill_No: String(d.transportDetails?.ewayBillNo || ""),
      Vehicle_No: String(d.transportDetails?.vehicleNumber || ""),
      Notes: d.notes || "",
    };

    if (d.items.length === 0) {
      rows.push({
        ...baseHeader,
        Item_No: 0,
        Product_Name: "",
        SKU: "",
        Barcode: "",
        HSN: "",
        Item_Kind: "",
        Quantity: 0,
        Unit: "",
        Steps: "",
        ...(includeStepRate ? { Step_Rate: "" } : {}),
        ...(includeTankLitres ? { Litres: "", Litre_Rate: "" } : {}),
        Rate: 0,
        Discount_Percent: 0,
        Discount_Amount: 0,
        Tax_Rate: 0,
        Tax_Type: d.defaultTaxType || "exclusive",
        Taxable_Amount: round2(d.taxableTotal),
        CGST: round2(d.cgstTotal),
        SGST: round2(d.sgstTotal),
        IGST: round2(d.igstTotal),
        Line_Total: round2(d.grandTotal),
      });
      continue;
    }

    d.items.forEach((it, idx) => {
      rows.push({
        ...baseHeader,
        Item_No: idx + 1,
        Product_Name: it.productName,
        SKU: it.sku || "",
        Barcode: it.barcode || "",
        HSN: it.hsn || "",
        Item_Kind: it.itemKind || "",
        Quantity: Number(it.quantity || 0),
        Unit: it.unit || "PCS",
        Steps: it.steps ?? "",
        ...(includeStepRate ? { Step_Rate: it.stepRate ?? "" } : {}),
        ...(includeTankLitres ? { Litres: it.litres ?? "", Litre_Rate: it.litreRate ?? "" } : {}),
        Rate: round2(it.rate),
        Discount_Percent: round2(it.discountPercent),
        Discount_Amount: round2(it.discountAmount),
        Tax_Rate: round2(it.taxRate),
        Tax_Type: it.taxType || d.defaultTaxType || "exclusive",
        Taxable_Amount: round2(it.taxableAmount),
        CGST: round2(it.cgstAmount),
        SGST: round2(it.sgstAmount),
        IGST: round2(it.igstAmount),
        Line_Total: round2(it.lineTotal),
      });
    });
  }

  return rows;
}

export function buildInwardRequestsExportRows(
  requests: InwardRequestRecord[]
): Record<string, string | number>[] {
  const rows: Record<string, string | number>[] = [];
  for (const req of requests) {
    if (req.items.length === 0) {
      rows.push({
        Request_No: req.request_number,
        Date: normalizeDateInput(req.created_at),
        Status: req.status,
        Source_Type: req.source_type,
        Destination: req.destination,
        Document_No: req.document_number || "",
        Supplier_Name: req.supplier_name || "",
        Product_Name: "",
        SKU: "",
        HSN: "",
        Item_Kind: "",
        Unit: "",
        Requested_Qty: 0,
        Approved_Qty: 0,
        Damaged_Qty: 0,
        StockFlow_Synced: req.stockflow_synced ? "Yes" : "No",
        Notes: req.notes || "",
      });
      continue;
    }
    for (const it of req.items) {
      rows.push({
        Request_No: req.request_number,
        Date: normalizeDateInput(req.created_at),
        Status: req.status,
        Source_Type: req.source_type,
        Destination: req.destination,
        Document_No: req.document_number || "",
        Supplier_Name: req.supplier_name || "",
        Product_Name: it.productName,
        SKU: it.sku || "",
        HSN: it.hsn || "",
        Item_Kind: it.itemKind || "",
        Unit: it.unit || "PCS",
        Requested_Qty: Number(it.requestedQty || 0),
        Approved_Qty: Number(it.approvedQty || 0),
        Damaged_Qty: Number(it.damagedQty || 0),
        StockFlow_Synced: req.stockflow_synced ? "Yes" : "No",
        Notes: req.notes || "",
      });
    }
  }
  return rows;
}

export function buildEwayBillsExportRows(
  records: EwayBillRecord[]
): Record<string, string | number>[] {
  return records.map((r) => ({
    EWay_Bill_No: String(r.ewayBillNo || ""),
    Portal_Verified: r.isPortalVerified ? "Yes" : "No",
    Doc_Type: r.docType,
    Doc_No: r.docNo,
    Doc_Date: r.docDate,
    From_GSTIN: r.fromGstin,
    From_Place: r.fromPlace,
    From_Pincode: r.fromPincode,
    To_GSTIN: r.toGstin,
    To_Party: r.toTrdName,
    To_Place: r.toPlace,
    To_Pincode: r.toPincode,
    Transport_Mode: getTransModeLabel(r.transMode),
    Vehicle_No: r.vehicleNo || "",
    Trans_Doc_No: r.transDocNo || "",
    Transporter_Name: r.transporterName || "",
    Distance_Km: Number(r.transDistance || 0),
    Total_Value: round2(r.totalValue),
    Tax_Value: round2(r.cgstValue + r.sgstValue + r.igstValue),
    Total_Invoice_Value: round2(r.totInvValue),
    Valid_Upto: r.validUpto,
    Status: r.status,
  }));
}

// =============================================================================
// EXPORT PACKAGE & WORKBOOK / CSV GENERATORS
// =============================================================================

export function buildBulkExportData(
  entityType: BulkEntityType,
  dataset: BulkWorkspaceDataset,
  options?: BulkExportOptions
): BulkExportPackage {
  const products = dataset.products || [];
  const customers = dataset.customers || [];
  const suppliers = dataset.suppliers || [];
  const transactions = dataset.transactions || [];
  const documents = dataset.documents || [];
  const inwardRequests = dataset.inwardRequests || [];
  const ewayBills = dataset.ewayBills || [];
  const isHimgiriStore =
    options?.enableLitreRate ??
    options?.isHimgiri ??
    Boolean(
      (dataset.orgName || dataset.sellerGstin) &&
        isHimgiriOrganization({
          name: dataset.orgName,
          gstin: dataset.sellerGstin,
        })
    );
  const includeStepRate = options?.enableStepRate ?? true;

  const filteredDocs = filterByDateRange(
    documents,
    (d) => d.docDate,
    options?.fromDate,
    options?.toDate
  );
  const filteredTxns = filterByDateRange(
    transactions,
    (t) => t.created_at,
    options?.fromDate,
    options?.toDate
  );

  switch (entityType) {
    case "products": {
      const filteredProducts =
        options?.productKindFilter && options.productKindFilter !== "all"
          ? products.filter((p) => resolveProductItemKind(p) === options.productKindFilter)
          : products;
      const rows = buildProductsExportRows(filteredProducts, isHimgiriStore);
      return {
        entityType,
        title: "Products & Inventory Catalog",
        filenameBase: "Himgiri_Products",
        sheets: [{ name: "Products", rows }],
        jsonPayload: filteredProducts,
        recordCount: filteredProducts.length,
      };
    }

    case "parties": {
      const filterType = options?.partyTypeFilter || "all";
      const rows = buildPartiesExportRows(
        customers,
        suppliers,
        filterType,
        isHimgiriStore,
        includeStepRate
      );
      const filteredParties = [
        ...(filterType === "all" || filterType === "customer" ? customers : []),
        ...(filterType === "all" || filterType === "supplier" ? suppliers : []),
      ];
      return {
        entityType,
        title: "Parties (Customers & Suppliers)",
        filenameBase: "Himgiri_Parties",
        sheets: [{ name: "Parties", rows }],
        jsonPayload: filteredParties,
        recordCount: filteredParties.length,
      };
    }

    case "party_balances": {
      const filterType = options?.partyTypeFilter || "all";
      const rows = buildPartyBalancesExportRows(
        customers,
        suppliers,
        transactions,
        filterType,
        isHimgiriStore,
        includeStepRate
      );
      return {
        entityType,
        title: "Party Opening & Closing Balances",
        filenameBase: "Himgiri_Party_Balances",
        sheets: [{ name: "Party_Balances", rows }],
        jsonPayload: rows,
        recordCount: rows.length,
      };
    }

    case "khata_transactions": {
      const filterType = options?.partyTypeFilter || "all";
      const rows = buildKhataTransactionsExportRows(filteredTxns, customers, suppliers, filterType);
      return {
        entityType,
        title: "Khata / Balance Transactions",
        filenameBase: "Himgiri_Khata_Transactions",
        sheets: [{ name: "Khata_Transactions", rows }],
        jsonPayload: rows,
        recordCount: rows.length,
      };
    }

    case "sales_invoices": {
      const salesDocs = filteredDocs.filter((d) => d.docType === "sales_invoice");
      return {
        entityType,
        title: "Sales Invoices",
        filenameBase: "Himgiri_Sales_Invoices",
        sheets: [
          {
            name: "Sales_Line_Items",
            rows: buildDocumentLineItemExportRows(salesDocs, isHimgiriStore, includeStepRate),
          },
          { name: "Sales_Summary", rows: buildDocumentSummaryExportRows(salesDocs) },
        ],
        jsonPayload: salesDocs,
        recordCount: salesDocs.length,
      };
    }

    case "purchase_invoices": {
      const purchaseDocs = filteredDocs.filter((d) => d.docType === "purchase_invoice");
      return {
        entityType,
        title: "Purchase Invoices",
        filenameBase: "Himgiri_Purchase_Invoices",
        sheets: [
          { name: "Purchase_Line_Items", rows: buildDocumentLineItemExportRows(purchaseDocs) },
          { name: "Purchase_Summary", rows: buildDocumentSummaryExportRows(purchaseDocs) },
        ],
        jsonPayload: purchaseDocs,
        recordCount: purchaseDocs.length,
      };
    }

    case "other_documents": {
      const defaultOtherTypes: DocumentType[] = [
        "quotation",
        "proforma_invoice",
        "delivery_challan",
        "sales_return",
        "credit_note",
        "purchase_return",
        "debit_note",
        "payment_in",
        "payment_out",
      ];
      const allowed = new Set(
        options?.docTypes && options.docTypes.length > 0 ? options.docTypes : defaultOtherTypes
      );
      const otherDocs = filteredDocs.filter((d) => allowed.has(d.docType));
      return {
        entityType,
        title: "Quotations, Challans, Returns & Notes",
        filenameBase: "Himgiri_Other_Vouchers",
        sheets: [
          {
            name: "Voucher_Line_Items",
            rows: buildDocumentLineItemExportRows(otherDocs, isHimgiriStore, includeStepRate),
          },
          { name: "Voucher_Summary", rows: buildDocumentSummaryExportRows(otherDocs) },
        ],
        jsonPayload: otherDocs,
        recordCount: otherDocs.length,
      };
    }

    case "inward_requests": {
      const filteredInward = filterByDateRange(
        inwardRequests,
        (r) => r.created_at,
        options?.fromDate,
        options?.toDate
      );
      const rows = buildInwardRequestsExportRows(filteredInward);
      return {
        entityType,
        title: "Inventory Inward QC Requests",
        filenameBase: "Himgiri_Inward_Requests",
        sheets: [{ name: "Inward_Requests", rows }],
        jsonPayload: filteredInward,
        recordCount: filteredInward.length,
      };
    }

    case "eway_bills": {
      const filteredEwb = filterByDateRange(
        ewayBills,
        (r) => r.docDate,
        options?.fromDate,
        options?.toDate
      );
      const rows = buildEwayBillsExportRows(filteredEwb);
      return {
        entityType,
        title: "e-Way Bills Register",
        filenameBase: "Himgiri_EWay_Bills",
        sheets: [{ name: "EWay_Bills", rows }],
        jsonPayload: filteredEwb,
        recordCount: filteredEwb.length,
      };
    }

    case "full_backup":
    default: {
      const salesDocs = filteredDocs.filter((d) => d.docType === "sales_invoice");
      const purchaseDocs = filteredDocs.filter((d) => d.docType === "purchase_invoice");
      const otherDocs = filteredDocs.filter(
        (d) => d.docType !== "sales_invoice" && d.docType !== "purchase_invoice"
      );

      const sheets: BulkExportSheet[] = [
        { name: "Products", rows: buildProductsExportRows(products, isHimgiriStore) },
        {
          name: "Customers",
          rows: buildPartiesExportRows(customers, [], "customer", isHimgiriStore, includeStepRate),
        },
        { name: "Suppliers", rows: buildPartiesExportRows([], suppliers, "supplier", false, includeStepRate) },
        {
          name: "Party_Balances",
          rows: buildPartyBalancesExportRows(
            customers,
            suppliers,
            transactions,
            "all",
            isHimgiriStore,
            includeStepRate
          ),
        },
        {
          name: "Khata_Transactions",
          rows: buildKhataTransactionsExportRows(filteredTxns, customers, suppliers, "all"),
        },
        {
          name: "Sales_Invoices",
          rows: buildDocumentLineItemExportRows(salesDocs, isHimgiriStore, includeStepRate),
        },
        { name: "Sales_Summary", rows: buildDocumentSummaryExportRows(salesDocs) },
        { name: "Purchase_Invoices", rows: buildDocumentLineItemExportRows(purchaseDocs) },
        { name: "Purchase_Summary", rows: buildDocumentSummaryExportRows(purchaseDocs) },
        { name: "Other_Vouchers", rows: buildDocumentLineItemExportRows(otherDocs) },
        { name: "Inward_Requests", rows: buildInwardRequestsExportRows(inwardRequests) },
        { name: "EWay_Bills", rows: buildEwayBillsExportRows(ewayBills) },
      ];

      return {
        entityType: "full_backup",
        title: "Complete Workspace Backup",
        filenameBase: "Himgiri_Full_Backup",
        sheets,
        jsonPayload: {
          backupVersion: "1.0",
          exportedAt: new Date().toISOString(),
          orgName: dataset.orgName || STORE_METADATA.name,
          sellerGstin: dataset.sellerGstin || STORE_METADATA.gstNumber,
          products,
          customers,
          suppliers,
          creditTransactions: filteredTxns,
          documents: filteredDocs,
          inwardRequests,
          ewayBills,
        },
        recordCount:
          products.length +
          customers.length +
          suppliers.length +
          filteredTxns.length +
          filteredDocs.length +
          inwardRequests.length +
          ewayBills.length,
      };
    }
  }
}

function applyTextColumnFormatting(ws: XLSX.WorkSheet, textColumns?: string[]) {
  const headersToForce = new Set([...DEFAULT_TEXT_COLUMNS, ...(textColumns || [])]);
  const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
  if (!range) return;

  const colWidths: Array<{ wch: number }> = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const headerCell = ws[XLSX.utils.encode_cell({ r: 0, c })];
    const headerText = headerCell ? String(headerCell.v ?? "") : "";
    let maxLen = Math.max(10, headerText.length + 2);
    const forceText = headersToForce.has(headerText);

    for (let r = 1; r <= range.e.r; r++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell) continue;
      const valStr = String(cell.v ?? "");
      if (valStr.length + 2 > maxLen) {
        maxLen = Math.min(42, valStr.length + 2);
      }
      if (forceText) {
        cell.t = "s";
        cell.v = valStr;
        cell.z = "@";
      }
    }
    colWidths.push({ wch: maxLen });
  }
  ws["!cols"] = colWidths;
}

export function buildBulkWorkbook(pkg: BulkExportPackage): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const sheet of pkg.sheets) {
    const base = sheet.name.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet";
    let safeName = base;
    let suffix = 2;
    while (usedNames.has(safeName)) {
      const tag = `_${suffix}`;
      safeName = `${base.slice(0, 31 - tag.length)}${tag}`;
      suffix++;
    }
    usedNames.add(safeName);

    const rows =
      sheet.rows.length > 0
        ? sheet.rows
        : [{ Info: `No ${sheet.name.replace(/_/g, " ")} records found` }];
    const ws = XLSX.utils.json_to_sheet(rows);
    applyTextColumnFormatting(ws, sheet.textColumns);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  return wb;
}

function escapeCsvCell(value: unknown): string {
  const s = value === undefined || value === null ? "" : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildBulkCsv(pkg: BulkExportPackage): string {
  // For documents & single-entity packages, sheet[0] is the flat lossless importable table!
  const primary = pkg.sheets[0];
  if (!primary || primary.rows.length === 0) {
    const template = buildBulkTemplateSheets(pkg.entityType)[0];
    if (template && template.rows.length > 0) {
      const headers = Object.keys(template.rows[0]);
      return `\uFEFF${headers.map(escapeCsvCell).join(",")}\r\n`;
    }
    return `\uFEFFStatus\r\nNo records found\r\n`;
  }

  const headers = Object.keys(primary.rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...primary.rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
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

const PDF_SKIP_LOW_PRIORITY_COLS = new Set([
  "Kind_Label",
  "Company_Name",
  "Billing_Address",
  "Terms",
  "Original_Invoice_Date",
  "Return_Reason",
  "Alt_Unit",
  "Alt_Unit_Conversion",
  "Closing_Balance_Signed",
  "Track_In_Stockflow",
  "Volume_Tier_Discount",
  "Consolidated_EWB_No",
  "Transporter_ID",
  "From_Pincode",
  "To_Pincode",
  "Dispatch_Date",
  "Notes",
]);

function selectPdfDisplayHeaders(rows: Record<string, string | number>[]): string[] {
  const allHeaders = Object.keys(rows[0] || {});
  if (allHeaders.length <= 12) return allHeaders;

  const nonEmptyHeaders = allHeaders.filter((h) =>
    rows.some((r) => String(r[h] ?? "").trim() !== "")
  );
  const candidates = nonEmptyHeaders.length >= 6 ? nonEmptyHeaders : allHeaders;
  if (candidates.length <= 12) return candidates;

  const prioritized = candidates.filter((h) => !PDF_SKIP_LOW_PRIORITY_COLS.has(h));
  return (prioritized.length >= 6 ? prioritized : candidates).slice(0, 12);
}

function computePdfColumnWidths(
  headers: string[],
  rows: Record<string, string | number>[],
  usableWidth: number
): number[] {
  const weights = headers.map((h) => {
    const headerLen = h.replace(/_/g, " ").length;
    let sampleMax = headerLen;
    for (const r of rows.slice(0, 25)) {
      const len = String(r[h] ?? "").length;
      if (len > sampleMax) sampleMax = len;
    }
    return Math.min(36, Math.max(8, sampleMax));
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => (w / totalWeight) * usableWidth);
}

export function buildBulkPdf(
  pkg: BulkExportPackage,
  dataset?: BulkWorkspaceDataset
): jsPDF {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const usableWidth = pageWidth - margin * 2;

  try {
    const serialized = JSON.stringify({
      entityType: pkg.entityType,
      jsonPayload: pkg.jsonPayload,
    });
    const b64 = encodeUtf8Base64(serialized);
    if (b64.length <= 350_000) {
      pdf.setProperties({
        title: pkg.title,
        subject: "Himgiri Biller Bulk Export",
        creator: "Himgiri Biller",
        keywords: `${HIMGIRI_PDF_META_PREFIX}${b64}`,
      });
    } else {
      pdf.setProperties({
        title: pkg.title,
        subject: "Himgiri Biller Bulk Export",
        creator: "Himgiri Biller",
      });
    }
  } catch {
    pdf.setProperties({ title: pkg.title, creator: "Himgiri Biller" });
  }

  const orgName = dataset?.orgName || STORE_METADATA.name;
  const sellerGstin = dataset?.sellerGstin || STORE_METADATA.gstNumber;
  const exportedDate = new Date().toISOString().slice(0, 10);

  const drawHeader = (yStart: number) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.text(pkg.title, margin, yStart);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(`${orgName}  |  GSTIN: ${sellerGstin}`, margin, yStart + 5.5);
    pdf.text(
      `Exported: ${exportedDate}  |  Records: ${pkg.recordCount}`,
      pageWidth - margin,
      yStart + 5.5,
      { align: "right" }
    );
    pdf.setDrawColor(210);
    pdf.line(margin, yStart + 8, pageWidth - margin, yStart + 8);
    return yStart + 13;
  };

  let y = drawHeader(14);

  for (const sheet of pkg.sheets) {
    if (y > pageHeight - 28) {
      pdf.addPage();
      y = drawHeader(14);
    }

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text(`${sheet.name.replace(/_/g, " ")} (${sheet.rows.length})`, margin, y);
    y += 4.5;

    if (sheet.rows.length === 0) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(8);
      pdf.text("No records in this section.", margin, y);
      y += 7;
      continue;
    }

    const headers = selectPdfDisplayHeaders(sheet.rows);
    const colWidths = computePdfColumnWidths(headers, sheet.rows, usableWidth);
    const colXs: number[] = [];
    let cursorX = margin;
    for (const w of colWidths) {
      colXs.push(cursorX);
      cursorX += w;
    }

    const drawTableHeader = () => {
      pdf.setFillColor(235, 238, 243);
      pdf.rect(margin, y, usableWidth, 6.8, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7);
      headers.forEach((h, idx) => {
        const label = h.replace(/_/g, " ");
        const lines = pdf.splitTextToSize(label, Math.max(8, colWidths[idx] - 2.5)) as string[];
        pdf.text(lines[0] || label, colXs[idx] + 1.2, y + 4.4);
      });
      y += 6.8;
    };

    drawTableHeader();
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);

    for (const row of sheet.rows) {
      const cellLinesList = headers.map((h, idx) => {
        const raw = row[h];
        const formatted =
          typeof raw === "number"
            ? Number.isInteger(raw)
              ? String(raw)
              : raw.toFixed(2)
            : String(raw ?? "");
        const wrapped = pdf.splitTextToSize(
          formatted,
          Math.max(8, colWidths[idx] - 2.5)
        ) as string[];
        return wrapped.slice(0, 2);
      });
      const maxLines = Math.max(1, ...cellLinesList.map((l) => l.length));
      const rowHeight = maxLines * 3.6 + 2.4;

      if (y + rowHeight > pageHeight - 14) {
        pdf.addPage();
        y = drawHeader(14);
        drawTableHeader();
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7);
      }

      cellLinesList.forEach((lines, idx) => {
        lines.forEach((line, lineIdx) => {
          pdf.text(line, colXs[idx] + 1.2, y + 3.8 + lineIdx * 3.6);
        });
      });

      pdf.setDrawColor(235);
      pdf.line(margin, y + rowHeight - 0.3, pageWidth - margin, y + rowHeight - 0.3);
      y += rowHeight;
    }

    y += 5;
  }

  return pdf;
}

export function downloadBulkExport(
  entityType: BulkEntityType,
  format: BulkFileFormat,
  dataset: BulkWorkspaceDataset,
  options?: BulkExportOptions
): { filename: string; recordCount: number } {
  const pkg = buildBulkExportData(entityType, dataset, options);
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = options?.filename || `${pkg.filenameBase}_${dateTag}.${format}`;

  if (format === "xlsx") {
    const wb = buildBulkWorkbook(pkg);
    XLSX.writeFile(wb, filename);
  } else if (format === "csv") {
    const csv = buildBulkCsv(pkg);
    triggerFileDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), filename);
  } else if (format === "pdf") {
    const pdf = buildBulkPdf(pkg, dataset);
    pdf.save(filename);
  } else {
    triggerFileDownload(
      new Blob([JSON.stringify(pkg.jsonPayload, null, 2)], { type: "application/json" }),
      filename
    );
  }

  return { filename, recordCount: pkg.recordCount };
}

// =============================================================================
// SAMPLE TEMPLATES
// =============================================================================

export function buildBulkTemplateSheets(entityType: BulkEntityType): BulkExportSheet[] {
  const today = new Date().toISOString().slice(0, 10);

  switch (entityType) {
    case "products":
      return [
        {
          name: "Products",
          rows: [
            {
              Name: "Himgiri 6-Step Aluminium Heavy-Duty Ladder",
              SKU: "HL-ALU-6",
              Barcode: "8901234560012",
              HSN_Code: "76169990",
              Category: "Ladders",
              Item_Kind: "finished",
              Material: "High-Grade Aluminium Alloy",
              Steps: 6,
              Unit: "PCS",
              Alt_Unit: "BOX",
              Alt_Unit_Conversion: 1,
              Purchase_Price: 3100,
              Selling_Price: 3950,
              MRP: 5299,
              GST_Rate: 18,
              Stock_Quantity: 25,
              Low_Stock_Alert: 5,
              Track_In_Stockflow: "Yes",
            },
            {
              Name: "Anti-Skid Rubber Shoe Cap (Set of 4)",
              SKU: "CMP-SHOE-4",
              Barcode: "",
              HSN_Code: "40169990",
              Category: "Components & Parts",
              Item_Kind: "component",
              Material: "EPDM Rubber",
              Steps: "",
              Unit: "SET",
              Alt_Unit: "",
              Alt_Unit_Conversion: "",
              Purchase_Price: 65,
              Selling_Price: 120,
              MRP: 150,
              GST_Rate: 18,
              Stock_Quantity: 200,
              Low_Stock_Alert: 25,
              Track_In_Stockflow: "No",
            },
          ],
        },
        {
          name: "Instructions",
          rows: [
            { Column: "Name", Required: "Yes", Notes: "Product or service display name" },
            { Column: "SKU / Barcode", Required: "No", Notes: "Used to match existing products on update; auto-generated if empty" },
            { Column: "Item_Kind", Required: "No", Notes: "finished, assembly, component, raw_material, general, service" },
            { Column: "GST_Rate", Required: "No", Notes: "0, 5, 12, 18, 28 (defaults to 18)" },
            { Column: "Stock_Quantity", Required: "No", Notes: "Opening/current stock (always 0 for services)" },
          ],
        },
      ];

    case "parties":
      return [
        {
          name: "Parties",
          rows: [
            {
              Party_Type: "customer",
              Name: "Apex Hardware Distributors",
              Company_Name: "Apex Hardware Pvt Ltd",
              Phone: "9811223344",
              Email: "accounts@apexhardware.in",
              GSTIN: "09ABCDE1234F1Z5",
              PAN: "ABCDE1234F",
              Address: "Plot 14, Sector 62",
              City: "Noida",
              State: "Uttar Pradesh",
              State_Code: "09",
              Pincode: "201309",
              Opening_Balance: 15000,
              Balance_Type: "receivable",
              Credit_Limit: 200000,
              Step_Rate: 520,
              Volume_Tier_Discount: "Yes",
            },
            {
              Party_Type: "supplier",
              Name: "Jindal Aluminium Extrusions",
              Company_Name: "Jindal Aluminium Extrusions",
              Phone: "9820011223",
              Email: "billing@jindalextrusions.in",
              GSTIN: "27AACFJ1234K1Z2",
              PAN: "AACFJ1234K",
              Address: "MIDC Industrial Area",
              City: "Pune",
              State: "Maharashtra",
              State_Code: "27",
              Pincode: "411019",
              Opening_Balance: 42000,
              Balance_Type: "payable",
              Credit_Limit: 0,
              Step_Rate: 0,
              Volume_Tier_Discount: "No",
            },
          ],
        },
        {
          name: "Instructions",
          rows: [
            { Column: "Party_Type", Required: "No", Notes: "customer or supplier (defaults to selected tab)" },
            { Column: "Name", Required: "Yes", Notes: "Customer or Supplier name" },
            { Column: "GSTIN", Required: "No", Notes: "15-char GSTIN; automatically extracts PAN and State Code" },
            { Column: "Balance_Type", Required: "No", Notes: "receivable (To Collect / Dr) or payable (To Pay / Cr)" },
          ],
        },
      ];

    case "party_balances":
      return [
        {
          name: "Party_Balances",
          rows: [
            {
              Party_Type: "customer",
              Party_Name: "Apex Hardware Distributors",
              Phone: "9811223344",
              GSTIN: "09ABCDE1234F1Z5",
              Opening_Balance: 25000,
              Balance_Type: "receivable",
              Credit_Limit: 250000,
              Step_Rate: 520,
            },
            {
              Party_Type: "supplier",
              Party_Name: "Jindal Aluminium Extrusions",
              Phone: "9820011223",
              GSTIN: "27AACFJ1234K1Z2",
              Opening_Balance: 48000,
              Balance_Type: "payable",
              Credit_Limit: 0,
              Step_Rate: 0,
            },
          ],
        },
      ];

    case "khata_transactions":
      return [
        {
          name: "Khata_Transactions",
          rows: [
            {
              Date: today,
              Party_Type: "customer",
              Party_Name: "Apex Hardware Distributors",
              Phone: "9811223344",
              GSTIN: "09ABCDE1234F1Z5",
              Entry_Type: "payment",
              Amount: 10000,
              Payment_Mode: "UPI",
              Description: "Advance payment received via UPI",
              Reference_No: "UTR6349812345",
              Reference_Type: "khata_payment",
            },
            {
              Date: today,
              Party_Type: "supplier",
              Party_Name: "Jindal Aluminium Extrusions",
              Phone: "9820011223",
              GSTIN: "27AACFJ1234K1Z2",
              Entry_Type: "debit",
              Amount: 15000,
              Payment_Mode: "NEFT",
              Description: "Supplier payment settled",
              Reference_No: "NEFT-88921",
              Reference_Type: "supplier_payment",
            },
          ],
        },
      ];

    case "sales_invoices":
      return [
        {
          name: "Sales_Invoices",
          rows: [
            {
              Document_No: "INV-2026-101",
              Doc_Type: "sales_invoice",
              Doc_Date: today,
              Due_Date: today,
              Reference_No: "PO-442",
              Party_Name: "Apex Hardware Distributors",
              Party_Phone: "9811223344",
              Party_GSTIN: "09ABCDE1234F1Z5",
              Party_Address: "Plot 14, Sector 62, Noida",
              Billing_Pincode: "201309",
              Place_Of_Supply: "09-Uttar Pradesh",
              Tax_Mode: "exclusive",
              Payment_Method: "Credit",
              Paid_Amount: 5000,
              Status: "partial",
              Product_Name: "Himgiri 6-Step Aluminium Heavy-Duty Ladder",
              SKU: "HL-ALU-6",
              HSN: "76169990",
              Quantity: 5,
              Unit: "PCS",
              Rate: 3950,
              Discount_Percent: 0,
              Discount_Amount: 0,
              Tax_Rate: 18,
              Vehicle_No: "UP16AB1234",
              EWay_Bill_No: "",
              Notes: "Deliver at ground floor",
            },
            {
              Document_No: "INV-2026-101",
              Doc_Type: "sales_invoice",
              Doc_Date: today,
              Due_Date: today,
              Reference_No: "PO-442",
              Party_Name: "Apex Hardware Distributors",
              Party_Phone: "9811223344",
              Party_GSTIN: "09ABCDE1234F1Z5",
              Party_Address: "Plot 14, Sector 62, Noida",
              Billing_Pincode: "201309",
              Place_Of_Supply: "09-Uttar Pradesh",
              Tax_Mode: "exclusive",
              Payment_Method: "Credit",
              Paid_Amount: 5000,
              Status: "partial",
              Product_Name: "Anti-Skid Rubber Shoe Cap (Set of 4)",
              SKU: "CMP-SHOE-4",
              HSN: "40169990",
              Quantity: 10,
              Unit: "SET",
              Rate: 120,
              Discount_Percent: 5,
              Discount_Amount: 0,
              Tax_Rate: 18,
              Vehicle_No: "UP16AB1234",
              EWay_Bill_No: "",
              Notes: "Deliver at ground floor",
            },
          ],
        },
        {
          name: "Instructions",
          rows: [
            {
              Rule: "Multi-Item Invoices",
              Detail: "Repeat the same Document_No on multiple rows to add multiple line items to one invoice.",
            },
            {
              Rule: "GST Calculation",
              Detail: "CGST/SGST vs IGST is calculated automatically from Place_Of_Supply / Party_GSTIN vs your org state.",
            },
          ],
        },
      ];

    case "purchase_invoices":
      return [
        {
          name: "Purchase_Invoices",
          rows: [
            {
              Document_No: "PI-2026-101",
              Doc_Type: "purchase_invoice",
              Doc_Date: today,
              Due_Date: today,
              Reference_No: "SUP-INV-8821",
              Party_Name: "Jindal Aluminium Extrusions",
              Party_Phone: "9820011223",
              Party_GSTIN: "27AACFJ1234K1Z2",
              Party_Address: "MIDC Industrial Area, Pune",
              Billing_Pincode: "411019",
              Place_Of_Supply: "27-Maharashtra",
              Tax_Mode: "exclusive",
              Payment_Method: "Credit",
              Paid_Amount: 0,
              Status: "unpaid",
              Product_Name: "6063-T5 Aluminium Ladder Channel (12 ft)",
              SKU: "RAW-ALU-12",
              HSN: "76042990",
              Quantity: 100,
              Unit: "PCS",
              Rate: 480,
              Discount_Percent: 0,
              Discount_Amount: 0,
              Tax_Rate: 18,
              Notes: "Purchase inward batch",
            },
          ],
        },
      ];

    case "other_documents":
    default:
      return [
        {
          name: "Other_Vouchers",
          rows: [
            {
              Document_No: "QTN-2026-101",
              Doc_Type: "quotation",
              Doc_Date: today,
              Due_Date: today,
              Reference_No: "",
              Party_Name: "Apex Hardware Distributors",
              Party_Phone: "9811223344",
              Party_GSTIN: "09ABCDE1234F1Z5",
              Place_Of_Supply: "09-Uttar Pradesh",
              Tax_Mode: "exclusive",
              Payment_Method: "Credit",
              Paid_Amount: 0,
              Status: "sent",
              Product_Name: "Himgiri 6-Step Aluminium Heavy-Duty Ladder",
              SKU: "HL-ALU-6",
              HSN: "76169990",
              Quantity: 10,
              Unit: "PCS",
              Rate: 3950,
              Discount_Percent: 5,
              Discount_Amount: 0,
              Tax_Rate: 18,
              Notes: "Valid for 15 days",
            },
          ],
        },
      ];
  }
}

export function downloadBulkTemplate(
  entityType: BulkEntityType,
  format: "xlsx" | "csv" = "xlsx"
): string {
  const sheets = buildBulkTemplateSheets(entityType);
  const pkg: BulkExportPackage = {
    entityType,
    title: `${entityType} Import Template`,
    filenameBase: `Template_${entityType}`,
    sheets,
    jsonPayload: sheets[0]?.rows || [],
    recordCount: sheets[0]?.rows.length || 0,
  };
  const filename = `Template_${entityType}.${format}`;
  if (format === "xlsx") {
    const wb = buildBulkWorkbook(pkg);
    XLSX.writeFile(wb, filename);
  } else {
    const csv = buildBulkCsv(pkg);
    triggerFileDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), filename);
  }
  return filename;
}

export function downloadImportErrorsCsv(
  issues: BulkRowIssue[],
  entityType: BulkEntityType
): string {
  const rows = issues.map((iss) => ({
    Row_Number: iss.rowNumber,
    Severity: iss.severity,
    Record_Identifier: iss.identifier || "",
    Field: iss.field || "",
    Message: iss.message,
  }));
  const pkg: BulkExportPackage = {
    entityType,
    title: "Import Validation Issues",
    filenameBase: `Import_Issues_${entityType}`,
    sheets: [{ name: "Issues", rows }],
    jsonPayload: rows,
    recordCount: rows.length,
  };
  const filename = `Import_Issues_${entityType}_${new Date().toISOString().slice(0, 10)}.csv`;
  const csv = buildBulkCsv(pkg);
  triggerFileDownload(new Blob([csv], { type: "text/csv;charset=utf-8;" }), filename);
  return filename;
}

// =============================================================================
// FILE PARSING & VALIDATION
// =============================================================================

export interface BulkRawFileInput {
  fileName: string;
  buffer?: ArrayBuffer;
  text?: string;
  pdfExtracted?: PdfExtractedPayload;
}

export async function readBrowserFileForBulkImport(
  file: File,
  options?: { entityType?: BulkEntityType; sellerGstin?: string }
): Promise<BulkRawFileInput> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".json") || lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const text =
      typeof file.text === "function"
        ? await file.text()
        : await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
            reader.readAsText(file);
          });
    return { fileName: file.name, text };
  }
  const buffer =
    typeof file.arrayBuffer === "function"
      ? await file.arrayBuffer()
      : await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
          reader.readAsArrayBuffer(file);
        });
  if (lower.endsWith(".pdf")) {
    const pdfExtracted = await extractPdfStructuredInput(buffer, options);
    return { fileName: file.name, buffer, pdfExtracted };
  }
  return { fileName: file.name, buffer };
}

function readSheetsFromRawInput(
  input: BulkRawFileInput
): { format: BulkFileFormat; sheets: Record<string, Record<string, unknown>[]>; json?: unknown } {
  const lower = input.fileName.toLowerCase();

  if (lower.endsWith(".pdf") || input.pdfExtracted) {
    if (!input.pdfExtracted) {
      throw new Error(
        "PDF content must be extracted first via readBrowserFileForBulkImport or parseBulkImportFileAsync."
      );
    }
    if (input.pdfExtracted.mode === "embedded_json" && input.pdfExtracted.json !== undefined) {
      return {
        format: "pdf",
        sheets: input.pdfExtracted.sheets || {},
        json: input.pdfExtracted.json,
      };
    }
    return {
      format: "pdf",
      sheets: input.pdfExtracted.sheets || {},
    };
  }

  if (lower.endsWith(".json")) {
    const text =
      input.text ??
      (input.buffer ? new TextDecoder("utf-8").decode(input.buffer) : "[]");
    const trimmed = text.replace(/^\uFEFF/, "").trim();
    const parsed = trimmed ? JSON.parse(trimmed) : [];
    return { format: "json", sheets: {}, json: parsed };
  }

  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const text =
      input.text ??
      (input.buffer ? new TextDecoder("utf-8").decode(input.buffer) : "");
    const cleanText = text.replace(/^\uFEFF/, "");
    const wb = XLSX.read(cleanText, { type: "string", raw: true });
    const firstSheetName = wb.SheetNames[0];
    const rows = firstSheetName
      ? (XLSX.utils.sheet_to_json(wb.Sheets[firstSheetName], {
          defval: "",
          raw: true,
        }) as Record<string, unknown>[])
      : [];
    return { format: "csv", sheets: { [firstSheetName || "Sheet1"]: rows } };
  }

  if (!input.buffer && !input.text) {
    throw new Error("Empty file provided.");
  }

  const wb = input.buffer
    ? XLSX.read(input.buffer, { type: "array", raw: true })
    : XLSX.read(input.text || "", { type: "string", raw: true });

  const sheets: Record<string, Record<string, unknown>[]> = {};
  for (const name of wb.SheetNames) {
    sheets[name] = XLSX.utils.sheet_to_json(wb.Sheets[name], {
      defval: "",
      raw: true,
    }) as Record<string, unknown>[];
  }
  return { format: "xlsx", sheets };
}

function findSheetByPatterns(
  sheets: Record<string, Record<string, unknown>[]>,
  patterns: string[]
): Record<string, unknown>[] | null {
  const entries = Object.entries(sheets);
  for (const pat of patterns) {
    const exact = entries.find(([name]) => normalizeHeaderKey(name) === pat);
    if (exact) return exact[1];
  }
  for (const pat of patterns) {
    const partial = entries.find(([name]) => normalizeHeaderKey(name).includes(pat));
    if (partial) return partial[1];
  }
  return null;
}

function getPrimarySheetRows(sheets: Record<string, Record<string, unknown>[]>): Record<string, unknown>[] {
  const entries = Object.entries(sheets).filter(
    ([name]) => !normalizeHeaderKey(name).includes("instruction") && !normalizeHeaderKey(name).includes("readme")
  );
  return entries[0]?.[1] || [];
}

function parseProductRows(rawRows: Record<string, unknown>[]): ParsedBulkProductRow[] {
  const results: ParsedBulkProductRow[] = [];

  rawRows.forEach((raw, idx) => {
    if (isRowEmpty(raw)) return;
    const r = normalizeRowKeys(raw);
    const rowNumber = idx + 2;
    const issues: BulkRowIssue[] = [];

    const name = cleanStr(
      pickField(r, ["name", "product_name", "item_name", "title", "item", "product"])
    );
    const sku = cleanStr(pickField(r, ["sku", "item_code", "code", "part_no", "product_code"]));
    const barcode = cleanStr(pickField(r, ["barcode", "ean", "upc", "gtin"]));
    const material = cleanStr(pickField(r, ["material", "grade"]));
    const category = cleanStr(pickField(r, ["category", "group", "item_category"]));
    const stepsRaw = pickField(r, ["steps", "step_count", "no_of_steps"]);
    const explicitSteps = stepsRaw !== undefined ? Math.round(parseNum(stepsRaw, 0)) : undefined;
    const steps =
      explicitSteps && explicitSteps > 0
        ? explicitSteps
        : resolveStepsCount(name, null, material) ?? null;

    const litresRaw = pickField(r, ["litres", "liters", "litre", "capacity", "tank_litres", "tank_capacity"]);
    const explicitLitres = litresRaw !== undefined ? round2(parseNum(litresRaw, 0)) : undefined;
    const rawKindField = pickField(r, ["item_kind", "kind", "type", "item_type", "kind_label"]);
    const preLitres = explicitLitres && explicitLitres > 0 ? explicitLitres : null;

    const itemKind = parseItemKind(
      rawKindField,
      category,
      steps,
      preLitres
    );
    const litres =
      explicitLitres && explicitLitres > 0
        ? explicitLitres
        : resolveTankLitres(name, null, material, category, itemKind) ?? null;
    const hsn =
      cleanStr(pickField(r, ["hsn_code", "hsn", "sac", "hsn_sac"])) ||
      (itemKind === "service" ? "9987" : inferLadderHsn(name, material));

    const unit = (cleanStr(pickField(r, ["unit", "uom", "primary_unit"])) || "PCS").toUpperCase();
    const altUnit = cleanStr(pickField(r, ["alt_unit", "secondary_unit"])) || null;
    const altConv = parseOptionalNum(
      pickField(r, ["alt_unit_conversion", "conversion_rate", "alt_conversion"])
    );

    const purchasePrice = parseNum(
      pickField(r, ["purchase_price", "buy_price", "cost_price", "purchase_rate", "cost"]),
      0
    );
    const sellingPrice = parseNum(
      pickField(r, ["selling_price", "sale_price", "sales_price", "rate", "price", "selling_rate"]),
      0
    );
    const mrp = parseNum(pickField(r, ["mrp", "list_price"]), sellingPrice);
    const gstRate = parseNum(
      pickField(r, ["gst_rate", "gst", "tax_rate", "tax", "gst_percent"]),
      18
    );
    const stockQty =
      itemKind === "service"
        ? 0
        : parseNum(
            pickField(r, ["stock_quantity", "stock", "qty", "quantity", "opening_stock", "current_stock"]),
            0
          );
    const lowStockAlert = parseNum(
      pickField(r, ["low_stock_alert", "min_stock", "reorder_level"]),
      5
    );
    const trackInStockflow = parseBool(
      pickField(r, ["track_in_stockflow", "stockflow", "sync_stockflow"]),
      false
    );

    if (!name) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Name",
        message: "Product Name is required.",
      });
    }
    if (purchasePrice < 0 || sellingPrice < 0 || mrp < 0) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Price",
        identifier: name || sku,
        message: "Prices cannot be negative.",
      });
    }
    if (gstRate < 0 || gstRate > 100) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "GST_Rate",
        identifier: name || sku,
        message: "GST rate must be between 0 and 100.",
      });
    }
    if (stockQty < 0) {
      issues.push({
        rowNumber,
        severity: "warning",
        field: "Stock_Quantity",
        identifier: name || sku,
        message: "Negative stock quantity normalized or may fail DB checks.",
      });
    }

    results.push({
      rowNumber,
      data: {
        name: name || `Row ${rowNumber}`,
        sku,
        barcode,
        hsn_code: hsn,
        category:
          category ||
          (itemKind === "service"
            ? "Services"
            : itemKind === "tank"
            ? "Water Tanks"
            : itemKind === "finished" || itemKind === "assembly"
            ? "Ladders"
            : "General"),
        item_kind: itemKind,
        track_in_stockflow: itemKind === "service" ? false : trackInStockflow,
        material,
        steps: itemKind === "finished" || itemKind === "assembly" ? steps : explicitSteps ?? null,
        ...(litres != null && litres > 0 ? { litres } : {}),
        unit,
        alt_unit: altUnit ? altUnit.toUpperCase() : null,
        alt_unit_conversion: altConv ?? null,
        purchase_price: round2(Math.max(0, purchasePrice)),
        selling_price: round2(Math.max(0, sellingPrice)),
        mrp: round2(Math.max(0, mrp || sellingPrice)),
        gst_rate: round2(gstRate),
        stock_quantity: stockQty,
        low_stock_alert: Math.max(0, lowStockAlert),
        is_active: true,
      },
      issues,
    });
  });

  return results;
}

function parsePartyRows(
  rawRows: Record<string, unknown>[],
  defaultPartyType: PartyType = "customer",
  allowLitreRate = true,
  allowStepRate = true
): ParsedBulkPartyRow[] {
  const results: ParsedBulkPartyRow[] = [];

  rawRows.forEach((raw, idx) => {
    if (isRowEmpty(raw)) return;
    const r = normalizeRowKeys(raw);
    const rowNumber = idx + 2;
    const issues: BulkRowIssue[] = [];

    const partyType = parsePartyType(
      pickField(r, ["party_type", "type", "ledger_type"]),
      defaultPartyType
    );
    const name = cleanStr(
      pickField(r, ["name", "party_name", "customer_name", "supplier_name", "ledger_name", "party"])
    );
    const companyName =
      cleanStr(pickField(r, ["company_name", "business_name", "trade_name", "legal_name"])) || name;
    const phone = cleanStr(pickField(r, ["phone", "mobile", "contact", "phone_number", "party_phone"]));
    const email = cleanStr(pickField(r, ["email", "email_id", "party_email"]));
    const gstin = cleanStr(
      pickField(r, ["gstin", "gst_no", "gst_number", "party_gstin"])
    )
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const pan =
      cleanStr(pickField(r, ["pan", "pan_no"])).toUpperCase() ||
      (gstin.length >= 12 ? gstin.slice(2, 12) : "");
    const address = cleanStr(pickField(r, ["address", "billing_address", "party_address"]));
    const city = cleanStr(pickField(r, ["city", "town"]));
    let stateCode = cleanStr(pickField(r, ["state_code"]));
    let state = cleanStr(pickField(r, ["state"]));
    const pincode = cleanStr(pickField(r, ["pincode", "pin", "zip", "billing_pincode"]));

    if (!stateCode && gstin.length >= 2) {
      stateCode = extractStateCode(gstin);
    }
    if (!stateCode && state) {
      const matched = Object.entries(STATE_CODE_MAP).find(
        ([, label]) => label.toLowerCase() === state.toLowerCase()
      );
      if (matched) stateCode = matched[0];
    }
    if (!state && stateCode && STATE_CODE_MAP[stateCode]) {
      state = STATE_CODE_MAP[stateCode];
    }
    if (!stateCode) stateCode = "09";

    const rawOpening = parseNum(
      pickField(r, ["opening_balance", "opening_bal", "balance", "op_balance"]),
      0
    );
    const defaultBalType = partyType === "supplier" ? "payable" : "receivable";
    let balanceType = parseBalanceType(
      pickField(r, ["balance_type", "dr_cr", "bal_type", "net_status"]),
      defaultBalType
    );
    let openingBalance = rawOpening;
    if (openingBalance < 0) {
      openingBalance = Math.abs(openingBalance);
      balanceType = balanceType === "receivable" ? "payable" : "receivable";
    }

    const creditLimit = Math.max(
      0,
      parseNum(pickField(r, ["credit_limit", "max_credit"]), 0)
    );
    const stepRate = allowStepRate
      ? Math.max(
          0,
          parseNum(pickField(r, ["step_rate", "per_step_rate", "rate_per_step"]), 0)
        )
      : 0;
    const litreRate = allowLitreRate
      ? Math.max(
          0,
          parseNum(
            pickField(r, ["litre_rate", "per_litre_rate", "rate_per_litre", "liter_rate", "tank_litre_rate"]),
            0
          )
        )
      : 0;
    const applyVolumeTier = parseBool(
      pickField(r, ["volume_tier_discount", "apply_volume_tier_discount", "volume_discount"]),
      true
    );

    if (!name) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Name",
        message: "Party Name is required.",
      });
    }
    if (gstin && !isValidGSTIN(gstin)) {
      issues.push({
        rowNumber,
        severity: "warning",
        field: "GSTIN",
        identifier: name,
        message: `GSTIN "${gstin}" does not match standard 15-character format.`,
      });
    }

    results.push({
      rowNumber,
      partyType,
      data: {
        party_type: partyType,
        name: name || `Row ${rowNumber}`,
        company_name: companyName,
        phone,
        email,
        gstin,
        pan,
        address,
        city,
        state,
        state_code: stateCode,
        pincode,
        opening_balance: round2(openingBalance),
        balance_type: balanceType,
        credit_limit: round2(creditLimit),
        ...(allowStepRate ? { step_rate: round2(stepRate) } : {}),
        ...(litreRate > 0 ? { litre_rate: round2(litreRate) } : {}),
        apply_volume_tier_discount: applyVolumeTier,
        is_active: true,
      },
      issues,
    });
  });

  return results;
}

function parseBalanceRows(
  rawRows: Record<string, unknown>[],
  defaultPartyType: PartyType = "customer",
  allowLitreRate = true,
  allowStepRate = true
): ParsedBulkBalanceRow[] {
  const results: ParsedBulkBalanceRow[] = [];

  rawRows.forEach((raw, idx) => {
    if (isRowEmpty(raw)) return;
    const r = normalizeRowKeys(raw);
    const rowNumber = idx + 2;
    const issues: BulkRowIssue[] = [];

    const partyType = parsePartyType(
      pickField(r, ["party_type", "type"]),
      defaultPartyType
    );
    const partyName = cleanStr(
      pickField(r, ["party_name", "name", "customer_name", "supplier_name", "party"])
    );
    const phone = cleanStr(pickField(r, ["phone", "mobile", "party_phone"]));
    const gstin = cleanStr(pickField(r, ["gstin", "party_gstin"])).toUpperCase();

    const rawAmount = pickField(r, [
      "opening_balance",
      "balance",
      "closing_balance",
      "amount",
      "new_balance",
    ]);
    const parsedBal = parseOptionalNum(rawAmount);
    const defaultBalType = partyType === "supplier" ? "payable" : "receivable";
    let balanceType = parseBalanceType(
      pickField(r, ["balance_type", "dr_cr", "net_status", "type_dr_cr"]),
      defaultBalType
    );

    let openingBalance = parsedBal ?? 0;
    if (openingBalance < 0) {
      openingBalance = Math.abs(openingBalance);
      balanceType = balanceType === "receivable" ? "payable" : "receivable";
    }

    const creditLimit = parseOptionalNum(pickField(r, ["credit_limit"]));
    const stepRate = allowStepRate
      ? parseOptionalNum(pickField(r, ["step_rate", "per_step_rate"]))
      : undefined;
    const litreRate = allowLitreRate
      ? parseOptionalNum(
          pickField(r, ["litre_rate", "per_litre_rate", "rate_per_litre", "liter_rate", "tank_litre_rate"])
        )
      : undefined;

    if (!partyName && !phone && !gstin) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Party_Name",
        message: "Party Name, Phone, or GSTIN is required to match the party.",
      });
    }
    if (parsedBal === undefined) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Opening_Balance",
        identifier: partyName,
        message: "Opening_Balance (or Balance) numeric value is required.",
      });
    }

    results.push({
      rowNumber,
      partyType,
      partyName,
      phone,
      gstin,
      openingBalance: round2(openingBalance),
      balanceType,
      creditLimit: creditLimit !== undefined ? round2(Math.max(0, creditLimit)) : undefined,
      stepRate: stepRate !== undefined ? round2(Math.max(0, stepRate)) : undefined,
      litreRate: litreRate !== undefined ? round2(Math.max(0, litreRate)) : undefined,
      issues,
    });
  });

  return results;
}

function parseKhataRows(
  rawRows: Record<string, unknown>[],
  defaultPartyType?: PartyType
): ParsedBulkKhataRow[] {
  const results: ParsedBulkKhataRow[] = [];
  const today = new Date().toISOString().slice(0, 10);

  rawRows.forEach((raw, idx) => {
    if (isRowEmpty(raw)) return;
    const r = normalizeRowKeys(raw);
    const rowNumber = idx + 2;
    const issues: BulkRowIssue[] = [];

    const rawPartyType = pickField(r, ["party_type"]);
    const partyType = rawPartyType
      ? parsePartyType(rawPartyType, defaultPartyType || "customer")
      : defaultPartyType;
    const partyName = cleanStr(
      pickField(r, ["party_name", "name", "customer_name", "supplier_name", "party"])
    );
    const phone = cleanStr(pickField(r, ["phone", "mobile", "party_phone"]));
    const gstin = cleanStr(pickField(r, ["gstin", "party_gstin"])).toUpperCase();

    const parsedType = parseKhataType(
      pickField(r, ["entry_type", "type", "txn_type", "transaction_type"])
    );
    const amount = parseNum(pickField(r, ["amount", "value", "paid_amount"]), 0);
    const paymentMode =
      cleanStr(pickField(r, ["payment_mode", "mode", "payment_method"])) || "Cash";
    const date = normalizeDateInput(
      pickField(r, ["date", "txn_date", "transaction_date", "created_at"]),
      today
    );
    const description = cleanStr(pickField(r, ["description", "note", "remarks", "narration"]));
    const referenceId = cleanStr(
      pickField(r, ["reference_no", "reference_id", "utr", "ref_no", "cheque_no"])
    );
    const referenceType =
      cleanStr(pickField(r, ["reference_type"])) ||
      (parsedType === "payment" ? "khata_payment" : "bulk_import");

    if (!partyName && !phone && !gstin) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Party_Name",
        message: "Party Name, Phone, or GSTIN is required.",
      });
    }
    if (!parsedType) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Entry_Type",
        identifier: partyName,
        message: "Entry_Type must be payment, debit, or credit.",
      });
    }
    if (amount <= 0) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "Amount",
        identifier: partyName,
        message: "Amount must be greater than 0.",
      });
    }

    results.push({
      rowNumber,
      partyType,
      partyName,
      phone,
      gstin,
      type: parsedType || "payment",
      amount: round2(Math.max(0, amount)),
      paymentMode,
      date,
      description: description || `${parsedType || "payment"} (${paymentMode})`,
      referenceId,
      referenceType,
      issues,
    });
  });

  return results;
}

function parseDocumentRowsOrSheets(
  sheets: Record<string, Record<string, unknown>[]>,
  entityType: BulkEntityType,
  options: BulkParseOptions
): ParsedBulkDocumentRow[] {
  const defaultDocType: DocumentType =
    options.defaultDocType ||
    (entityType === "purchase_invoices"
      ? "purchase_invoice"
      : entityType === "sales_invoices"
      ? "sales_invoice"
      : "quotation");

  const summarySheet = findSheetByPatterns(sheets, [
    "sales_summary",
    "purchase_summary",
    "voucher_summary",
    "documents_summary",
    "invoices",
    "summary",
  ]);
  const itemsSheet = findSheetByPatterns(sheets, [
    "sales_line_items",
    "purchase_line_items",
    "voucher_line_items",
    "line_items",
    "invoice_items",
    "sales_invoices",
    "purchase_invoices",
    "other_vouchers",
    "other_documents",
  ]);

  const primaryRows = itemsSheet || getPrimarySheetRows(sheets);

  // Build header lookup from summary sheet when two-sheet export was uploaded
  const summaryMap = new Map<string, Record<string, unknown>>();
  if (summarySheet && summarySheet !== primaryRows) {
    for (const raw of summarySheet) {
      if (isRowEmpty(raw)) continue;
      const norm = normalizeRowKeys(raw);
      const docNo = cleanStr(pickField(norm, ["document_no", "invoice_no", "bill_no", "doc_no"]));
      const dType = parseDocType(pickField(norm, ["doc_type", "type"]), defaultDocType);
      if (docNo) {
        summaryMap.set(`${dType}::${docNo.toLowerCase()}`, norm);
      }
    }
  }

  interface GroupedDoc {
    firstRowNumber: number;
    autoGenerateNumber: boolean;
    docType: DocumentType;
    documentNumber: string;
    headerNorm: Record<string, unknown>;
    rawLines: Array<{ rowNumber: number; norm: Record<string, unknown> }>;
  }

  const groups: GroupedDoc[] = [];
  const groupIndex = new Map<string, GroupedDoc>();
  let lastGroup: GroupedDoc | null = null;

  primaryRows.forEach((raw, idx) => {
    if (isRowEmpty(raw)) return;
    const norm = normalizeRowKeys(raw);
    const rowNumber = idx + 2;

    const rawDocNo = cleanStr(
      pickField(norm, ["document_no", "invoice_no", "inv_no", "bill_no", "doc_no", "voucher_no"])
    );
    const docType = parseDocType(pickField(norm, ["doc_type", "type"]), defaultDocType);
    const rawParty = cleanStr(
      pickField(norm, ["party_name", "party", "customer_name", "supplier_name"])
    );

    if (!rawDocNo && !rawParty && lastGroup) {
      // Continuation line of the previous document when Document_No & Party_Name were left blank
      lastGroup.rawLines.push({ rowNumber, norm });
      return;
    }

    const autoGenerateNumber = !rawDocNo;
    const key = rawDocNo
      ? `${docType}::${rawDocNo.toLowerCase()}`
      : `__auto_row_${rowNumber}`;

    let group = groupIndex.get(key);
    if (!group) {
      const summaryNorm = rawDocNo ? summaryMap.get(key) || {} : {};
      group = {
        firstRowNumber: rowNumber,
        autoGenerateNumber,
        docType,
        documentNumber: rawDocNo,
        headerNorm: { ...summaryNorm, ...norm },
        rawLines: [],
      };
      groupIndex.set(key, group);
      groups.push(group);
    }
    group.rawLines.push({ rowNumber, norm });
    lastGroup = group;
  });

  // Also include summary-only documents (e.g. payment_in / payment_out with 0 item rows)
  for (const [key, sumNorm] of summaryMap.entries()) {
    if (!groupIndex.has(key)) {
      const docType = parseDocType(pickField(sumNorm, ["doc_type", "type"]), defaultDocType);
      const docNo = cleanStr(
        pickField(sumNorm, ["document_no", "invoice_no", "bill_no", "doc_no"])
      );
      if (docNo) {
        groups.push({
          firstRowNumber: groups.length + 2,
          autoGenerateNumber: false,
          docType,
          documentNumber: docNo,
          headerNorm: sumNorm,
          rawLines: [],
        });
      }
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const sellerStateOrGstin = options.sellerGstin || options.sellerStateCode || STORE_METADATA.stateCode;

  return groups.map((g) => {
    const h = g.headerNorm;
    const issues: BulkRowIssue[] = [];
    const docIdLabel = g.documentNumber || `Row ${g.firstRowNumber}`;

    const isPurchaseSide =
      g.docType === "purchase_invoice" ||
      g.docType === "purchase_return" ||
      g.docType === "debit_note" ||
      g.docType === "payment_out";

    const partyType: PartyType = parsePartyType(
      pickField(h, ["party_type"]),
      isPurchaseSide ? "supplier" : "customer"
    );
    const partyName = cleanStr(
      pickField(h, ["party_name", "party", "customer_name", "supplier_name"])
    );
    const partyPhone = cleanStr(pickField(h, ["party_phone", "phone", "mobile"]));
    const partyEmail = cleanStr(pickField(h, ["party_email", "email"]));
    const partyGstin = cleanStr(
      pickField(h, ["party_gstin", "gstin", "gst_no"])
    ).toUpperCase();
    const partyAddress = cleanStr(pickField(h, ["party_address", "address"]));
    const billingAddress = cleanStr(pickField(h, ["billing_address"])) || partyAddress;
    const billingPincode = cleanStr(pickField(h, ["billing_pincode", "pincode", "pin"]));
    const placeOfSupply =
      cleanStr(pickField(h, ["place_of_supply", "pos"])) ||
      (partyGstin.length >= 2 && STATE_CODE_MAP[partyGstin.slice(0, 2)]
        ? `${partyGstin.slice(0, 2)}-${STATE_CODE_MAP[partyGstin.slice(0, 2)]}`
        : STORE_METADATA.placeOfSupply);

    const docDate = normalizeDateInput(
      pickField(h, ["doc_date", "date", "invoice_date", "bill_date"]),
      today
    );
    const dueDate = normalizeDateInput(pickField(h, ["due_date"]), "");
    const referenceNumber = cleanStr(
      pickField(h, ["reference_no", "ref_no", "reference_number", "po_no"])
    );
    const defaultTaxModeRaw = cleanStr(pickField(h, ["tax_mode", "default_tax_type"])).toLowerCase();
    const defaultTaxType: "exclusive" | "inclusive" =
      defaultTaxModeRaw === "inclusive" ? "inclusive" : "exclusive";

    const paymentTerms = cleanStr(pickField(h, ["payment_terms"])) || "Due on Receipt";
    const paymentMethod =
      cleanStr(pickField(h, ["payment_method", "payment_mode", "mode"])) || "Credit";
    const notes = cleanStr(pickField(h, ["notes", "remarks"]));
    const terms = cleanStr(pickField(h, ["terms"]));
    const originalInvoiceNumber = cleanStr(pickField(h, ["original_invoice_no", "original_invoice_number"]));
    const originalInvoiceDate = normalizeDateInput(pickField(h, ["original_invoice_date"]), "");
    const returnReason = cleanStr(pickField(h, ["return_reason"]));

    const ewayBillNo = cleanStr(pickField(h, ["e_way_bill_no", "eway_bill_no", "ebn"]));
    const consolidatedEwb = cleanStr(pickField(h, ["consolidated_ewb_no", "cewb_no"]));
    const vehicleNumber = cleanStr(pickField(h, ["vehicle_no", "vehicle_number"])).toUpperCase();
    const lrNumber = cleanStr(pickField(h, ["transport_doc_no", "lr_number", "lr_no"]));
    const transporterName = cleanStr(pickField(h, ["transporter_name"]));
    const transporterId = cleanStr(pickField(h, ["transporter_id"]));
    const distanceKm = parseOptionalNum(pickField(h, ["distance_km"]));
    const fromPincode = cleanStr(pickField(h, ["from_pincode"]));
    const toPincode = cleanStr(pickField(h, ["to_pincode"]));
    const dispatchDate = normalizeDateInput(pickField(h, ["dispatch_date"]), "");

    if (!partyName) {
      issues.push({
        rowNumber: g.firstRowNumber,
        severity: "error",
        field: "Party_Name",
        identifier: docIdLabel,
        message: "Party_Name is required on every document.",
      });
    }
    if (g.autoGenerateNumber) {
      issues.push({
        rowNumber: g.firstRowNumber,
        severity: "warning",
        field: "Document_No",
        identifier: docIdLabel,
        message: "Document_No is blank — a new sequential number will be auto-generated.",
      });
    }

    const rawParsedLines: Array<{
      productName: string;
      sku: string;
      barcode: string;
      hsn: string;
      itemKind?: ProductItemKind;
      steps?: number | null;
      stepRate?: number | null;
      litres?: number | null;
      litreRate?: number | null;
      quantity: number;
      unit: string;
      rate: number;
      taxType: "exclusive" | "inclusive";
      discountPercent: number;
      discountAmount: number;
      taxRate: number;
      explicitIgst: number;
      explicitCgst: number;
      explicitSgst: number;
    }> = [];

    for (const lineEntry of g.rawLines) {
      const l = lineEntry.norm;
      const productName = cleanStr(
        pickField(l, [
          "product_name",
          "item_name",
          "item_description",
          "particulars",
          "item",
          "product",
          "description",
        ])
      );
      const sku = cleanStr(pickField(l, ["sku", "item_code", "product_code"]));
      const barcode = cleanStr(pickField(l, ["barcode", "ean"]));
      const { quantity, unit: parsedUnitFromQty } = parseQtyAndUnit(
        pickField(l, ["quantity", "qty"]),
        pickField(l, ["unit", "uom"])
      );
      const rate = parseNum(pickField(l, ["rate", "unit_price", "price"]), 0);

      if (!productName) {
        if (g.docType === "payment_in" || g.docType === "payment_out") {
          continue;
        }
        issues.push({
          rowNumber: lineEntry.rowNumber,
          severity: "error",
          field: "Product_Name",
          identifier: docIdLabel,
          message: "Product_Name is required for document line items.",
        });
        continue;
      }

      if (quantity <= 0) {
        issues.push({
          rowNumber: lineEntry.rowNumber,
          severity: "error",
          field: "Quantity",
          identifier: `${docIdLabel} / ${productName}`,
          message: "Quantity must be greater than 0.",
        });
      }
      if (rate < 0) {
        issues.push({
          rowNumber: lineEntry.rowNumber,
          severity: "error",
          field: "Rate",
          identifier: `${docIdLabel} / ${productName}`,
          message: "Rate cannot be negative.",
        });
      }

      const rawItemKind = pickField(l, ["item_kind"]);
      const itemKind = rawItemKind ? parseItemKind(rawItemKind) : undefined;
      const hsn =
        cleanStr(pickField(l, ["hsn", "hsn_code", "sac"])) ||
        (itemKind === "service" ? "9987" : inferLadderHsn(productName));
      const unit = parsedUnitFromQty || "PCS";
      const discountPercent = Math.max(
        0,
        parseNum(pickField(l, ["discount_percent", "disc_percent", "disc"]), 0)
      );
      const discountAmount = Math.max(
        0,
        parseNum(pickField(l, ["discount_amount", "disc_amount", "disc_amt"]), 0)
      );
      const taxRate = Math.max(
        0,
        parseNum(pickField(l, ["tax_rate", "gst_rate", "gst", "gst_percent"]), 18)
      );
      const lineTaxTypeRaw = cleanStr(pickField(l, ["tax_type", "item_tax_type"])).toLowerCase();
      const lineTaxType: "exclusive" | "inclusive" =
        lineTaxTypeRaw === "inclusive"
          ? "inclusive"
          : lineTaxTypeRaw === "exclusive"
          ? "exclusive"
          : defaultTaxType;
      const stepsVal = parseOptionalNum(pickField(l, ["steps"]));
      const stepRateVal = parseOptionalNum(pickField(l, ["step_rate"]));
      const litresVal = parseOptionalNum(pickField(l, ["litres", "liters", "capacity"]));
      const litreRateVal = parseOptionalNum(pickField(l, ["litre_rate", "per_litre_rate"]));

      rawParsedLines.push({
        productName,
        sku,
        barcode,
        hsn,
        itemKind,
        steps: stepsVal ?? null,
        stepRate: stepRateVal ?? null,
        litres: litresVal ?? null,
        litreRate: litreRateVal ?? null,
        quantity: quantity > 0 ? quantity : 1,
        unit,
        rate: Math.max(0, rate),
        taxType: lineTaxType,
        discountPercent,
        discountAmount,
        taxRate,
        explicitIgst: parseNum(pickField(l, ["igst", "igst_amount"]), 0),
        explicitCgst: parseNum(pickField(l, ["cgst", "cgst_amount"]), 0),
        explicitSgst: parseNum(pickField(l, ["sgst", "sgst_amount"]), 0),
      });
    }

    const explicitHasIgst =
      rawParsedLines.some((l) => l.explicitIgst > 0) &&
      rawParsedLines.every((l) => l.explicitCgst === 0 && l.explicitSgst === 0);

    const hasTargetState = Boolean(extractStateCode(partyGstin) || extractStateCode(placeOfSupply));
    const isInterState = hasTargetState
      ? isInterStateSupply(sellerStateOrGstin, partyGstin || placeOfSupply)
      : explicitHasIgst;

    const explicitRoundOff = parseOptionalNum(pickField(h, ["round_off"]));
    const overallDiscount = Math.max(0, parseNum(pickField(h, ["overall_discount"]), 0));

    let items: DocumentLineItem[] = [];
    let subtotal = 0;
    let discountTotal = 0;
    let taxableTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    let taxTotal = 0;
    let roundOff = 0;
    let grandTotal = 0;

    if (rawParsedLines.length > 0) {
      const calc = calculateInvoiceBreakdown({
        items: rawParsedLines.map((l) => ({
          quantity: l.quantity,
          rate: l.rate,
          discountPercent: l.discountPercent,
          discountAmount: l.discountAmount,
          taxRate: l.taxRate,
          taxType: l.taxType,
        })),
        defaultTaxType,
        overallDiscountType: "flat",
        overallDiscountValue: overallDiscount,
        autoRoundOff: explicitRoundOff === undefined,
        manualRoundOff: explicitRoundOff ?? 0,
        isInterState,
      });

      items = rawParsedLines.map((l, idx) => {
        const c = calc.recalculatedItems[idx];
        return {
          id: `imp-item-${g.firstRowNumber}-${idx + 1}`,
          productName: l.productName,
          sku: l.sku || undefined,
          barcode: l.barcode || undefined,
          hsn: l.hsn || undefined,
          itemKind: l.itemKind,
          steps: l.steps,
          stepRate: l.stepRate,
          litres: l.litres,
          litreRate: l.litreRate,
          pricingMode:
            l.litreRate && l.litreRate > 0
              ? "litre_rate"
              : l.stepRate && l.stepRate > 0
              ? "step_rate"
              : "manual",
          quantity: c.quantity,
          unit: l.unit,
          rate: l.rate,
          taxType: c.taxType,
          discountPercent: l.discountPercent,
          discountAmount: c.discountAmount,
          taxRate: l.taxRate,
          taxableAmount: c.taxableAmount,
          cgstAmount: c.cgstAmount,
          sgstAmount: c.sgstAmount,
          igstAmount: c.igstAmount,
          lineTotal: c.lineTotal,
        };
      });

      subtotal = calc.totals.rawSubtotal;
      discountTotal = calc.totals.totalDiscount;
      taxableTotal = calc.totals.taxableTotal;
      cgstTotal = calc.totals.cgstTotal;
      sgstTotal = calc.totals.sgstTotal;
      igstTotal = calc.totals.igstTotal;
      taxTotal = calc.totals.taxTotal;
      roundOff = calc.totals.roundOff;
      grandTotal = calc.totals.grandTotal;
    } else {
      const fallbackGrand = Math.max(
        0,
        parseNum(pickField(h, ["grand_total", "total", "paid_amount", "amount"]), 0)
      );
      subtotal = fallbackGrand;
      taxableTotal = fallbackGrand;
      grandTotal = fallbackGrand;
    }

    const rawStatusStr = cleanStr(pickField(h, ["status"])).toLowerCase();
    const explicitPaid = parseOptionalNum(pickField(h, ["paid_amount", "paid"]));
    let paidAmount = explicitPaid !== undefined ? Math.max(0, Math.min(grandTotal, explicitPaid)) : 0;

    if (rawStatusStr === "paid" && explicitPaid === undefined) {
      paidAmount = grandTotal;
    } else if (
      (g.docType === "payment_in" || g.docType === "payment_out") &&
      explicitPaid === undefined
    ) {
      paidAmount = grandTotal;
    }

    const balanceDue = round2(Math.max(0, grandTotal - paidAmount));
    let status: DocumentStatus = VALID_DOC_STATUSES.has(rawStatusStr as DocumentStatus)
      ? (rawStatusStr as DocumentStatus)
      : balanceDue <= 0 && grandTotal > 0
      ? "paid"
      : paidAmount > 0 && balanceDue > 0
      ? "partial"
      : g.docType === "quotation" || g.docType === "proforma_invoice"
      ? "sent"
      : "unpaid";

    if (status === "cancelled") {
      // keep cancelled status as requested
    }

    const transportDetails =
      vehicleNumber ||
      ewayBillNo ||
      consolidatedEwb ||
      lrNumber ||
      transporterName ||
      transporterId ||
      distanceKm !== undefined ||
      fromPincode ||
      toPincode ||
      dispatchDate
        ? {
            ...(vehicleNumber ? { vehicleNumber } : {}),
            ...(ewayBillNo ? { ewayBillNo } : {}),
            ...(consolidatedEwb ? { consolidatedEwayBillNo: consolidatedEwb } : {}),
            ...(lrNumber ? { lrNumber } : {}),
            ...(transporterName ? { transporterName } : {}),
            ...(transporterId ? { transporterId } : {}),
            ...(distanceKm !== undefined ? { distanceKm } : {}),
            ...(fromPincode ? { fromPincode } : {}),
            ...(toPincode ? { toPincode } : {}),
            ...(dispatchDate ? { dispatchDate } : {}),
          }
        : undefined;

    return {
      rowNumber: g.firstRowNumber,
      autoGenerateNumber: g.autoGenerateNumber,
      document: {
        docType: g.docType,
        defaultTaxType,
        documentNumber: g.documentNumber,
        referenceNumber: referenceNumber || undefined,
        originalInvoiceNumber: originalInvoiceNumber || undefined,
        originalInvoiceDate: originalInvoiceDate || undefined,
        returnReason: returnReason || undefined,
        partyType,
        partyName: partyName || `Party Row ${g.firstRowNumber}`,
        partyPhone: partyPhone || undefined,
        partyEmail: partyEmail || undefined,
        partyGstin: partyGstin || undefined,
        partyAddress: partyAddress || undefined,
        billingAddress: billingAddress || undefined,
        billingPincode: billingPincode || undefined,
        placeOfSupply,
        docDate,
        dueDate: dueDate || undefined,
        paymentTerms,
        paymentMethod,
        items,
        subtotal,
        discountTotal,
        taxableTotal,
        cgstTotal,
        sgstTotal,
        igstTotal,
        taxTotal,
        roundOff,
        grandTotal,
        paidAmount: round2(paidAmount),
        balanceDue,
        status,
        notes: notes || undefined,
        terms: terms || undefined,
        transportDetails,
        created_at: new Date().toISOString(),
      },
      issues,
    };
  });
}

function parseJsonDocuments(
  rawDocs: any[],
  fallbackDocType: DocumentType
): ParsedBulkDocumentRow[] {
  return rawDocs.map((d, idx) => {
    const rowNumber = idx + 1;
    const issues: BulkRowIssue[] = [];
    const docType = parseDocType(d.docType || d.doc_type, fallbackDocType);
    const documentNumber = cleanStr(d.documentNumber || d.document_number);
    const partyName = cleanStr(d.partyName || d.party_name);
    if (!partyName) {
      issues.push({
        rowNumber,
        severity: "error",
        field: "partyName",
        identifier: documentNumber,
        message: "partyName is required.",
      });
    }
    const items: DocumentLineItem[] = Array.isArray(d.items) ? d.items : [];
    const grandTotal = round2(Number(d.grandTotal ?? d.grand_total ?? 0));
    const paidAmount = round2(Number(d.paidAmount ?? d.paid_amount ?? 0));
    const balanceDue = round2(
      d.balanceDue !== undefined ? Number(d.balanceDue) : Math.max(0, grandTotal - paidAmount)
    );

    return {
      rowNumber,
      autoGenerateNumber: !documentNumber,
      document: {
        docType,
        defaultTaxType: d.defaultTaxType === "inclusive" ? "inclusive" : "exclusive",
        documentNumber,
        referenceNumber: d.referenceNumber || undefined,
        originalInvoiceNumber: d.originalInvoiceNumber || undefined,
        originalInvoiceDate: d.originalInvoiceDate || undefined,
        returnReason: d.returnReason || undefined,
        partyId: d.partyId || undefined,
        partyType: d.partyType || (docType.startsWith("purchase") ? "supplier" : "customer"),
        partyName: partyName || `Party ${rowNumber}`,
        partyPhone: d.partyPhone || undefined,
        partyEmail: d.partyEmail || undefined,
        partyGstin: d.partyGstin || undefined,
        partyAddress: d.partyAddress || undefined,
        billingAddress: d.billingAddress || undefined,
        billingPincode: d.billingPincode || undefined,
        placeOfSupply: d.placeOfSupply || STORE_METADATA.placeOfSupply,
        docDate: normalizeDateInput(d.docDate || d.doc_date, new Date().toISOString().slice(0, 10)),
        dueDate: normalizeDateInput(d.dueDate || d.due_date) || undefined,
        paymentTerms: d.paymentTerms || "Due on Receipt",
        paymentMethod: d.paymentMethod || "Credit",
        items,
        subtotal: round2(Number(d.subtotal ?? grandTotal)),
        discountTotal: round2(Number(d.discountTotal ?? 0)),
        taxableTotal: round2(Number(d.taxableTotal ?? grandTotal)),
        cgstTotal: round2(Number(d.cgstTotal ?? 0)),
        sgstTotal: round2(Number(d.sgstTotal ?? 0)),
        igstTotal: round2(Number(d.igstTotal ?? 0)),
        taxTotal: round2(Number(d.taxTotal ?? 0)),
        roundOff: round2(Number(d.roundOff ?? 0)),
        grandTotal,
        paidAmount,
        balanceDue,
        status: d.status || (balanceDue <= 0 ? "paid" : "unpaid"),
        notes: d.notes || undefined,
        terms: d.terms || undefined,
        transportDetails: d.transportDetails || undefined,
        created_at: d.created_at || new Date().toISOString(),
      },
      issues,
    };
  });
}

function summarizeParseResult(
  entityType: BulkEntityType,
  sourceFormat: BulkFileFormat,
  partial: {
    products?: ParsedBulkProductRow[];
    parties?: ParsedBulkPartyRow[];
    balances?: ParsedBulkBalanceRow[];
    khataTransactions?: ParsedBulkKhataRow[];
    documents?: ParsedBulkDocumentRow[];
  }
): BulkImportParseResult {
  const products = partial.products || [];
  const parties = partial.parties || [];
  const balances = partial.balances || [];
  const khataTransactions = partial.khataTransactions || [];
  const documents = partial.documents || [];

  const allEntries = [
    ...products,
    ...parties,
    ...balances,
    ...khataTransactions,
    ...documents,
  ];
  const issues = allEntries.flatMap((e) => e.issues);
  const errorCount = allEntries.filter((e) =>
    e.issues.some((i) => i.severity === "error")
  ).length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;

  return {
    entityType,
    sourceFormat,
    totalRows: allEntries.length,
    validCount: allEntries.length - errorCount,
    errorCount,
    warningCount,
    issues,
    products,
    parties,
    balances,
    khataTransactions,
    documents,
  };
}

/**
 * Parses an uploaded Excel (.xlsx/.xls), PDF (.pdf), CSV (.csv), or JSON (.json) file
 * into strongly-typed, validated import rows ready for preview and DB sync.
 */
export function parseBulkImportFile(
  entityType: BulkEntityType,
  input: BulkRawFileInput,
  options: BulkParseOptions = {}
): BulkImportParseResult {
  const allowLitreRate = options.enableLitreRate ?? options.isHimgiri !== false;
  const allowStepRate = options.enableStepRate !== false;
  const parsedRaw = readSheetsFromRawInput(input);

  if (parsedRaw.format === "json" || (parsedRaw.format === "pdf" && parsedRaw.json !== undefined)) {
    const json = parsedRaw.json as any;
    const outFormat = parsedRaw.format;

    if (entityType === "full_backup" && json && typeof json === "object" && !Array.isArray(json)) {
      const prodArr = Array.isArray(json.products) ? json.products : [];
      const custArr = Array.isArray(json.customers) ? json.customers : [];
      const supArr = Array.isArray(json.suppliers) ? json.suppliers : [];
      const docArr = Array.isArray(json.documents) ? json.documents : [];
      const rawTxnArr = Array.isArray(json.creditTransactions) ? json.creditTransactions : [];

      const partyById = new Map<string, any>();
      for (const c of custArr) {
        if (c?.id) partyById.set(`customer:${c.id}`, c);
      }
      for (const s of supArr) {
        if (s?.id) partyById.set(`supplier:${s.id}`, s);
      }
      const txnArr = rawTxnArr.map((t: any) => {
        const matched = t?.party_id ? partyById.get(`${t.party_type || "customer"}:${t.party_id}`) : null;
        if (!matched) return t;
        return {
          ...t,
          party_name: t.party_name || matched.name || "",
          phone: t.phone || matched.phone || "",
          gstin: t.gstin || matched.gstin || "",
        };
      });

      return summarizeParseResult("full_backup", outFormat, {
        products: parseProductRows(prodArr),
        parties: [
          ...parsePartyRows(custArr, "customer", allowLitreRate, allowStepRate),
          ...parsePartyRows(supArr, "supplier", false, false),
        ],
        khataTransactions: parseKhataRows(txnArr),
        documents: parseJsonDocuments(docArr, "sales_invoice"),
      });
    }

    const rows = Array.isArray(json)
      ? json
      : Array.isArray(json?.documents)
      ? json.documents
      : Array.isArray(json?.products)
      ? json.products
      : Array.isArray(json?.rows)
      ? json.rows
      : [];

    if (entityType === "products") {
      return summarizeParseResult(entityType, outFormat, { products: parseProductRows(rows) });
    }
    if (entityType === "parties") {
      return summarizeParseResult(entityType, outFormat, {
        parties: parsePartyRows(
          rows,
          options.defaultPartyType || "customer",
          allowLitreRate,
          allowStepRate
        ),
      });
    }
    if (entityType === "party_balances") {
      return summarizeParseResult(entityType, outFormat, {
        balances: parseBalanceRows(
          rows,
          options.defaultPartyType || "customer",
          allowLitreRate,
          allowStepRate
        ),
      });
    }
    if (entityType === "khata_transactions") {
      return summarizeParseResult(entityType, outFormat, {
        khataTransactions: parseKhataRows(rows, options.defaultPartyType),
      });
    }
    return summarizeParseResult(entityType, outFormat, {
      documents: parseJsonDocuments(
        rows,
        options.defaultDocType ||
          (entityType === "purchase_invoices" ? "purchase_invoice" : "sales_invoice")
      ),
    });
  }

  // Excel or CSV
  const sheets = parsedRaw.sheets;

  if (entityType === "full_backup") {
    const prodRows = findSheetByPatterns(sheets, ["products", "items", "catalog"]) || [];
    const custRows = findSheetByPatterns(sheets, ["customers"]) || [];
    const supRows = findSheetByPatterns(sheets, ["suppliers"]) || [];
    const genericParties =
      custRows.length === 0 && supRows.length === 0
        ? findSheetByPatterns(sheets, ["parties"]) || []
        : [];
    const balRows = findSheetByPatterns(sheets, ["party_balances", "balances"]) || [];
    const khataRows = findSheetByPatterns(sheets, ["khata_transactions", "khata"]) || [];

    const salesItems = findSheetByPatterns(sheets, ["sales_invoices", "sales_line_items"]) || [];
    const purchaseItems =
      findSheetByPatterns(sheets, ["purchase_invoices", "purchase_line_items"]) || [];
    const otherItems = findSheetByPatterns(sheets, ["other_vouchers", "other_documents"]) || [];

    const docs: ParsedBulkDocumentRow[] = [
      ...(salesItems.length > 0
        ? parseDocumentRowsOrSheets({ Sales_Invoices: salesItems }, "sales_invoices", options)
        : []),
      ...(purchaseItems.length > 0
        ? parseDocumentRowsOrSheets({ Purchase_Invoices: purchaseItems }, "purchase_invoices", options)
        : []),
      ...(otherItems.length > 0
        ? parseDocumentRowsOrSheets({ Other_Vouchers: otherItems }, "other_documents", options)
        : []),
    ];

    return summarizeParseResult("full_backup", parsedRaw.format, {
      products: parseProductRows(prodRows),
      parties: [
        ...parsePartyRows(custRows, "customer", allowLitreRate, allowStepRate),
        ...parsePartyRows(supRows, "supplier", false, false),
        ...parsePartyRows(genericParties, "customer", allowLitreRate, allowStepRate),
      ],
      balances: parseBalanceRows(balRows, "customer", allowLitreRate, allowStepRate),
      khataTransactions: parseKhataRows(khataRows),
      documents: docs,
    });
  }

  if (entityType === "products") {
    return summarizeParseResult(entityType, parsedRaw.format, {
      products: parseProductRows(getPrimarySheetRows(sheets)),
    });
  }

  if (entityType === "parties") {
    return summarizeParseResult(entityType, parsedRaw.format, {
      parties: parsePartyRows(
        getPrimarySheetRows(sheets),
        options.defaultPartyType || "customer",
        allowLitreRate,
        allowStepRate
      ),
    });
  }

  if (entityType === "party_balances") {
    return summarizeParseResult(entityType, parsedRaw.format, {
      balances: parseBalanceRows(
        getPrimarySheetRows(sheets),
        options.defaultPartyType || "customer",
        allowLitreRate,
        allowStepRate
      ),
    });
  }

  if (entityType === "khata_transactions") {
    return summarizeParseResult(entityType, parsedRaw.format, {
      khataTransactions: parseKhataRows(
        getPrimarySheetRows(sheets),
        options.defaultPartyType
      ),
    });
  }

  return summarizeParseResult(entityType, parsedRaw.format, {
    documents: parseDocumentRowsOrSheets(sheets, entityType, options),
  });
}

/**
 * Async variant that also extracts PDF tables/invoices from raw ArrayBuffer inputs.
 */
export async function parseBulkImportFileAsync(
  entityType: BulkEntityType,
  input: BulkRawFileInput,
  options: BulkParseOptions = {}
): Promise<BulkImportParseResult> {
  if ((input.fileName.toLowerCase().endsWith(".pdf") || input.pdfExtracted) && !input.pdfExtracted) {
    if (!input.buffer) {
      throw new Error("PDF ArrayBuffer is required to parse a PDF file.");
    }
    const pdfExtracted = await extractPdfStructuredInput(input.buffer, {
      entityType,
      sellerGstin: options.sellerGstin,
    });
    return parseBulkImportFile(entityType, { ...input, pdfExtracted }, options);
  }
  return parseBulkImportFile(entityType, input, options);
}
