import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

export const HIMGIRI_PDF_META_PREFIX = "HIMGIRI_BULK_V1:";

export interface PdfExtractedPayload {
  mode: "embedded_json" | "table_rows";
  embeddedEntityType?: string;
  json?: unknown;
  sheets?: Record<string, Record<string, unknown>[]>;
}

interface PositionedTextItem {
  str: string;
  x: number;
  xEnd: number;
  y: number;
}

interface CellFragment {
  x: number;
  xEnd: number;
  text: string;
}

interface VisualLine {
  y: number;
  cells: CellFragment[];
  fullText: string;
}

let workerConfigured = false;

async function ensurePdfJsWorker(): Promise<boolean> {
  const isNode =
    typeof process !== "undefined" && Boolean((process as any).versions?.node);
  if (isNode) {
    if (!(globalThis as any).pdfjsWorker) {
      const workerMod = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
      (globalThis as any).pdfjsWorker = workerMod;
    }
    return true;
  }
  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
  return false;
}

export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function decodeUtf8Base64(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function normalizeHeaderToken(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[₹%()[\]{}]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const KNOWN_HEADER_TOKENS = new Set([
  "name",
  "product_name",
  "item_name",
  "item",
  "product",
  "description",
  "particulars",
  "sku",
  "item_code",
  "barcode",
  "hsn",
  "hsn_code",
  "sac",
  "hsn_sac",
  "category",
  "item_kind",
  "kind",
  "type",
  "material",
  "steps",
  "litres",
  "unit",
  "uom",
  "purchase_price",
  "buy_price",
  "selling_price",
  "sale_price",
  "rate",
  "price",
  "mrp",
  "gst",
  "gst_rate",
  "tax_rate",
  "tax",
  "stock",
  "stock_quantity",
  "qty",
  "quantity",
  "party_type",
  "party_name",
  "party",
  "customer_name",
  "supplier_name",
  "phone",
  "mobile",
  "email",
  "gstin",
  "party_gstin",
  "pan",
  "address",
  "city",
  "state",
  "state_code",
  "pincode",
  "opening_balance",
  "balance",
  "balance_type",
  "dr_cr",
  "closing_balance",
  "net_status",
  "credit_limit",
  "step_rate",
  "litre_rate",
  "entry_type",
  "amount",
  "payment_mode",
  "mode",
  "date",
  "doc_date",
  "document_no",
  "invoice_no",
  "bill_no",
  "doc_no",
  "doc_type",
  "reference_no",
  "place_of_supply",
  "taxable",
  "taxable_amount",
  "cgst",
  "sgst",
  "igst",
  "tax_total",
  "grand_total",
  "line_total",
  "total",
  "paid",
  "paid_amount",
  "balance_due",
  "status",
  "eway_bill_no",
  "vehicle_no",
  "discount",
  "discount_percent",
  "disc",
]);

function groupTextItemsIntoLines(rawItems: any[]): VisualLine[] {
  const positioned: PositionedTextItem[] = [];
  for (const it of rawItems) {
    const str = String(it?.str ?? "");
    if (!str.trim()) continue;
    const tr = Array.isArray(it?.transform) ? it.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(tr[4] || 0);
    const y = Number(tr[5] || 0);
    const w = Math.max(1, Number(it?.width || str.length * 4));
    positioned.push({ str: str.trim(), x, xEnd: x + w, y });
  }

  positioned.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 3.2) return b.y - a.y;
    return a.x - b.x;
  });

  const rowClusters: Array<{ y: number; items: PositionedTextItem[] }> = [];
  for (const item of positioned) {
    const last = rowClusters[rowClusters.length - 1];
    if (last && Math.abs(last.y - item.y) <= 3.2) {
      last.items.push(item);
    } else {
      rowClusters.push({ y: item.y, items: [item] });
    }
  }

  return rowClusters.map((cluster) => {
    cluster.items.sort((a, b) => a.x - b.x);
    const cells: CellFragment[] = [];
    for (const item of cluster.items) {
      const prev = cells[cells.length - 1];
      if (prev && item.x - prev.xEnd < 4.5) {
        prev.text = `${prev.text} ${item.str}`.trim();
        prev.xEnd = Math.max(prev.xEnd, item.xEnd);
      } else {
        cells.push({ x: item.x, xEnd: item.xEnd, text: item.str });
      }
    }
    return {
      y: cluster.y,
      cells,
      fullText: cells.map((c) => c.text).join("  "),
    };
  });
}

function scoreHeaderRow(line: VisualLine): number {
  if (line.cells.length < 2) return 0;
  let score = 0;
  for (const cell of line.cells) {
    const token = normalizeHeaderToken(cell.text);
    if (!token) continue;
    if (KNOWN_HEADER_TOKENS.has(token)) {
      score++;
      continue;
    }
    // Partial header token match (e.g. "gst_%" or "item_description")
    const parts = token.split("_");
    if (parts.some((p) => p.length >= 3 && KNOWN_HEADER_TOKENS.has(p))) {
      score += 0.75;
    }
  }
  return score;
}

function isSummaryOrFooterLine(line: VisualLine): boolean {
  const full = line.fullText.trim().toLowerCase();
  if (!full) return true;
  if (/^page\s+\d+(\s+of\s+\d+)?$/.test(full)) return true;
  if (full.startsWith("generated:") || full.startsWith("exported:")) return true;
  const firstCell = (line.cells[0]?.text || "").trim().toLowerCase();
  if (
    ["total", "grand total", "sub total", "subtotal", "taxable total", "round off"].includes(
      firstCell
    )
  ) {
    return true;
  }
  if (/^(subtotal|grand total|total tax|cgst|sgst|igst|amount in words|bank details|authorized signatory)\b/i.test(full)) {
    return true;
  }
  return false;
}

function assignLineToColumns(
  line: VisualLine,
  headers: CellFragment[]
): Record<string, string> {
  const row: Record<string, string> = {};
  for (const h of headers) {
    row[h.text] = "";
  }

  const centers = headers.map((h) => (h.x + h.xEnd) / 2);

  for (const cell of line.cells) {
    const cellCenter = (cell.x + cell.xEnd) / 2;
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < headers.length; i++) {
      // Prefer overlapping X interval, otherwise closest header center/edge
      const h = headers[i];
      const overlaps = cell.x <= h.xEnd + 6 && cell.xEnd >= h.x - 6;
      const dist = overlaps ? Math.abs(cell.x - h.x) * 0.5 : Math.abs(cellCenter - centers[i]);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    const colName = headers[bestIdx].text;
    row[colName] = row[colName] ? `${row[colName]} ${cell.text}`.trim() : cell.text;
  }

  return row;
}

function extractInvoiceMetadataFromLines(
  lines: VisualLine[],
  sellerGstin?: string
): {
  documentNumber: string;
  docDate: string;
  partyName: string;
  partyGstin: string;
  placeOfSupply: string;
} {
  const allText = lines.map((l) => l.fullText).join("\n");

  const docMatch = allText.match(
    /(?:Invoice\s*No\.?|Bill\s*No\.?|Document\s*No\.?|Voucher\s*No\.?|Inv\s*#)\s*[:\-]?\s*([A-Za-z0-9/_-]{2,})/i
  );
  const documentNumber = docMatch ? docMatch[1].trim() : "";

  const dateMatch = allText.match(
    /(?:Invoice\s*Date|Bill\s*Date|Doc(?:ument)?\s*Date|Dated|Date)\s*[:\-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})/i
  );
  const fallbackDateMatch = allText.match(
    /\b(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b/
  );
  const docDate = (dateMatch?.[1] || fallbackDateMatch?.[1] || "").trim();

  const cleanSellerGstin = (sellerGstin || "").trim().toUpperCase();
  const gstMatches = Array.from(
    new Set(allText.toUpperCase().match(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g) || [])
  );
  const partyGstin =
    gstMatches.find((g) => g !== cleanSellerGstin) || gstMatches[0] || "";

  let partyName = "";
  for (let i = 0; i < lines.length; i++) {
    const txt = lines[i].fullText;
    const inlineParty = txt.match(
      /(?:Bill\s*To|Billed\s*To|Buyer|Customer|Supplier|Vendor|Party\s*Name|Party)\s*[:\-]\s*(.+)/i
    );
    if (inlineParty && inlineParty[1].trim()) {
      const candidate = inlineParty[1].split(/\s{2,}|\bGSTIN\b/i)[0].trim();
      if (candidate && !/^(name|gstin|address|date)$/i.test(candidate)) {
        partyName = candidate;
        break;
      }
    }
    if (/^(?:Bill\s*To|Billed\s*To|Buyer|Supplier|Customer)\s*[:\-]?$/i.test(txt.trim())) {
      const nextLine = lines[i + 1]?.cells[0]?.text?.trim();
      if (nextLine) {
        partyName = nextLine;
        break;
      }
    }
  }
  if (!partyName) {
    const msMatch = allText.match(/\b(M\/S\.?\s+[A-Z0-9 .&-]{3,})/i);
    if (msMatch) partyName = msMatch[1].trim();
  }

  const posMatch = allText.match(/Place\s*of\s*Supply\s*[:\-]?\s*([0-9]{2}\s*[-–]\s*[A-Za-z ]+)/i);
  const placeOfSupply = posMatch ? posMatch[1].replace(/\s+/g, " ").trim() : "";

  return { documentNumber, docDate, partyName, partyGstin, placeOfSupply };
}

function extractTablesFromPageLines(pageLinesList: VisualLine[][]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  let activeHeaders: CellFragment[] | null = null;
  let activeHeaderSignature = "";

  for (const pageLines of pageLinesList) {
    for (const line of pageLines) {
      const score = scoreHeaderRow(line);
      if (score >= 2) {
        const sig = line.cells.map((c) => normalizeHeaderToken(c.text)).join("|");
        if (sig === activeHeaderSignature) {
          // Repeated page header
          continue;
        }
        // Treat as header row
        activeHeaders = line.cells.map((c, idx) => ({
          ...c,
          text: c.text.trim() || `Col_${idx + 1}`,
        }));
        activeHeaderSignature = sig;
        continue;
      }

      if (!activeHeaders) continue;
      if (isSummaryOrFooterLine(line)) continue;

      const mapped = assignLineToColumns(line, activeHeaders);
      const nonEmptyCount = Object.values(mapped).filter((v) => v.trim() !== "").length;
      if (nonEmptyCount === 0) continue;

      rows.push(mapped);
    }
  }

  return rows;
}

/**
 * Extracts embedded structured JSON (for Himgiri-generated PDFs) or reconstructs
 * tabular rows / invoice line items from any text-based PDF using pdfjs-dist.
 */
export async function extractPdfStructuredInput(
  buffer: ArrayBuffer,
  options?: { entityType?: string; sellerGstin?: string }
): Promise<PdfExtractedPayload> {
  const isNode = await ensurePdfJsWorker();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    verbosity: 0,
    ...(isNode ? { disableWorker: true } : {}),
  } as any);

  const pdfDoc = await loadingTask.promise;

  // 1. Check lossless embedded payload from Himgiri Biller PDF exports
  try {
    const meta = await pdfDoc.getMetadata();
    const keywords = String((meta?.info as any)?.Keywords || "");
    if (keywords.startsWith(HIMGIRI_PDF_META_PREFIX)) {
      const b64 = keywords.slice(HIMGIRI_PDF_META_PREFIX.length).trim();
      const parsed = JSON.parse(decodeUtf8Base64(b64));
      if (parsed && typeof parsed === "object") {
        if (parsed.jsonPayload !== undefined) {
          return {
            mode: "embedded_json",
            embeddedEntityType: parsed.entityType,
            json: parsed.jsonPayload,
            sheets: parsed.sheets,
          };
        }
      }
    }
  } catch {
    // Fall back cleanly to visual PDF coordinate extraction
  }

  // 2. Extract positioned text across all pages
  const pageLinesList: VisualLine[][] = [];
  let totalItems = 0;

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    const nonEmpty = tc.items.filter((it: any) => String(it?.str ?? "").trim() !== "");
    totalItems += nonEmpty.length;
    pageLinesList.push(groupTextItemsIntoLines(tc.items));
  }

  if (totalItems === 0) {
    throw new Error(
      "No selectable text found in this PDF. If it is a scanned image PDF, export as a searchable PDF or Excel (.xlsx)."
    );
  }

  const allLines = pageLinesList.flat();
  const tableRows = extractTablesFromPageLines(pageLinesList);

  if (tableRows.length === 0) {
    throw new Error(
      "Could not detect a structured table in this PDF. Ensure column headers (such as Name, Qty, Rate, Amount, Phone, or GSTIN) are present."
    );
  }

  // 3. For invoice/document PDFs where the table holds line items without Document_No / Party_Name columns,
  // enrich each extracted line row with invoice header metadata found on the page.
  const isDocImport =
    options?.entityType === "sales_invoices" ||
    options?.entityType === "purchase_invoices" ||
    options?.entityType === "other_documents";

  if (isDocImport && tableRows.length > 0) {
    const sampleKeys = Object.keys(tableRows[0]).map(normalizeHeaderToken);
    const hasDocCol = sampleKeys.some((k) =>
      ["document_no", "invoice_no", "bill_no", "doc_no"].includes(k)
    );
    const hasPartyCol = sampleKeys.some((k) =>
      ["party_name", "party", "customer_name", "supplier_name"].includes(k)
    );

    if (!hasDocCol || !hasPartyCol) {
      const invoiceMeta = extractInvoiceMetadataFromLines(allLines, options?.sellerGstin);
      for (const row of tableRows) {
        if (!hasDocCol && invoiceMeta.documentNumber) {
          row.Document_No = invoiceMeta.documentNumber;
        }
        if (invoiceMeta.docDate && !sampleKeys.includes("doc_date") && !sampleKeys.includes("date")) {
          row.Doc_Date = invoiceMeta.docDate;
        }
        if (!hasPartyCol && invoiceMeta.partyName) {
          row.Party_Name = invoiceMeta.partyName;
        }
        if (invoiceMeta.partyGstin && !sampleKeys.includes("party_gstin") && !sampleKeys.includes("gstin")) {
          row.Party_GSTIN = invoiceMeta.partyGstin;
        }
        if (
          invoiceMeta.placeOfSupply &&
          !sampleKeys.includes("place_of_supply") &&
          !sampleKeys.includes("pos")
        ) {
          row.Place_Of_Supply = invoiceMeta.placeOfSupply;
        }
      }
    }
  }

  return {
    mode: "table_rows",
    sheets: { PDF_Table: tableRows },
  };
}
