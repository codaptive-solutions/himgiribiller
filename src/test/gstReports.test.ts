import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import {
  buildGstExportFilename,
  buildGstReportCsv,
  buildGstReportData,
  buildGstReportPdf,
  buildGstReportWorkbook,
  filterDocumentsForGstReport,
} from "@/utils/gstReports";
import type { BusinessDocument } from "@/types/documents";

function makeDoc(overrides: Partial<BusinessDocument> = {}): BusinessDocument {
  return {
    id: "doc-1",
    organizationId: "org-1",
    docType: "sales_invoice",
    documentNumber: "INV-2026-001",
    partyName: "Apex Hardware",
    partyGstin: "09ABCDE1234F1Z5",
    placeOfSupply: "09-Uttar Pradesh",
    docDate: "2026-12-05",
    items: [
      {
        id: "it-1",
        productName: "Aluminium Ladder 6-Step",
        hsn: "76169990",
        quantity: 10,
        unit: "PCS",
        rate: 1000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 18,
        taxableAmount: 10000,
        cgstAmount: 900,
        sgstAmount: 900,
        igstAmount: 0,
        lineTotal: 11800,
      },
    ],
    subtotal: 10000,
    discountTotal: 0,
    taxableTotal: 10000,
    cgstTotal: 900,
    sgstTotal: 900,
    igstTotal: 0,
    taxTotal: 1800,
    roundOff: 0,
    grandTotal: 11800,
    paidAmount: 11800,
    balanceDue: 0,
    status: "paid",
    created_at: "2026-12-05T10:00:00Z",
    ...overrides,
  };
}

describe("Multi-Type GST Report Exporter", () => {
  const sampleDocs: BusinessDocument[] = [
    // 1. B2B Multi-rate invoice (5% + 18%)
    makeDoc({
      id: "s1",
      documentNumber: "INV-2026-001",
      docDate: "2026-12-05",
      partyName: "Metro Distributors",
      partyGstin: "09ABCDE1234F1Z5",
      items: [
        {
          id: "i1",
          productName: "Ladder 18%",
          hsn: "76169990",
          quantity: 10,
          unit: "PCS",
          rate: 1000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 10000,
          cgstAmount: 900,
          sgstAmount: 900,
          igstAmount: 0,
          lineTotal: 11800,
        },
        {
          id: "i2",
          productName: "Freight 5%",
          hsn: "996511",
          quantity: 1,
          unit: "NOS",
          rate: 2000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 5,
          taxableAmount: 2000,
          cgstAmount: 50,
          sgstAmount: 50,
          igstAmount: 0,
          lineTotal: 2100,
        },
      ],
      taxableTotal: 12000,
      cgstTotal: 950,
      sgstTotal: 950,
      igstTotal: 0,
      taxTotal: 1900,
      grandTotal: 13900,
      transportDetails: {
        ewayBillNo: "14123456789012",
        transMode: "1",
        vehicleNumber: "UP16AB1234",
      },
    }),

    // 2. B2CL (> 2.5L inter-state unregistered)
    makeDoc({
      id: "s2",
      documentNumber: "INV-2026-002",
      docDate: "2026-12-08",
      partyName: "Maharashtra Mega Mart",
      partyGstin: "",
      placeOfSupply: "27-Maharashtra",
      items: [
        {
          id: "i3",
          productName: "Industrial Scaffold",
          hsn: "73269099",
          quantity: 100,
          unit: "PCS",
          rate: 3000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 300000,
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 54000,
          lineTotal: 354000,
        },
      ],
      taxableTotal: 300000,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 54000,
      taxTotal: 54000,
      grandTotal: 354000,
    }),

    // 3. B2CS (intra-state unregistered <= 2.5L)
    makeDoc({
      id: "s3",
      documentNumber: "INV-2026-003",
      docDate: "2026-12-10",
      partyName: "Walk-in Customer",
      partyGstin: "",
      placeOfSupply: "09-Uttar Pradesh",
      items: [
        {
          id: "i4",
          productName: "Step Stool",
          hsn: "76169990",
          quantity: 2,
          unit: "PCS",
          rate: 1000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 2000,
          cgstAmount: 180,
          sgstAmount: 180,
          igstAmount: 0,
          lineTotal: 2360,
        },
      ],
      taxableTotal: 2000,
      cgstTotal: 180,
      sgstTotal: 180,
      igstTotal: 0,
      taxTotal: 360,
      grandTotal: 2360,
    }),

    // 4. Credit Note (CDNR)
    makeDoc({
      id: "s4",
      docType: "credit_note",
      documentNumber: "CN-2026-001",
      originalInvoiceNumber: "INV-2026-001",
      originalInvoiceDate: "2026-12-05",
      docDate: "2026-12-11",
      partyName: "Metro Distributors",
      partyGstin: "09ABCDE1234F1Z5",
      items: [
        {
          id: "i5",
          productName: "Ladder 18%",
          hsn: "76169990",
          quantity: 1,
          unit: "PCS",
          rate: 1000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 1000,
          cgstAmount: 90,
          sgstAmount: 90,
          igstAmount: 0,
          lineTotal: 1180,
        },
      ],
      taxableTotal: 1000,
      cgstTotal: 90,
      sgstTotal: 90,
      igstTotal: 0,
      taxTotal: 180,
      grandTotal: 1180,
    }),

    // 5. Cancelled invoice (excluded from tax, counted in Doc_Issued)
    makeDoc({
      id: "s5",
      documentNumber: "INV-2026-004",
      docDate: "2026-12-12",
      status: "cancelled",
      taxableTotal: 5000,
      taxTotal: 900,
      grandTotal: 5900,
    }),

    // 6. Registered Purchase Invoice (Eligible ITC)
    makeDoc({
      id: "p1",
      docType: "purchase_invoice",
      partyType: "supplier",
      documentNumber: "PUR-2026-001",
      referenceNumber: "SUP-881",
      docDate: "2026-12-04",
      partyName: "Hindalco Aluminium Co.",
      partyGstin: "27AAACH1234A1Z9",
      placeOfSupply: "09-Uttar Pradesh",
      items: [
        {
          id: "ip1",
          productName: "Raw Aluminium Extrusion",
          hsn: "76042100",
          quantity: 100,
          unit: "KGS",
          rate: 500,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 50000,
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 9000,
          lineTotal: 59000,
        },
      ],
      taxableTotal: 50000,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 9000,
      taxTotal: 9000,
      grandTotal: 59000,
    }),

    // 7. Unregistered Purchase (Non-ITC)
    makeDoc({
      id: "p2",
      docType: "purchase_invoice",
      partyType: "supplier",
      documentNumber: "PUR-2026-002",
      docDate: "2026-12-06",
      partyName: "Local Scrap Vendor",
      partyGstin: "",
      taxableTotal: 4000,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 0,
      taxTotal: 0,
      grandTotal: 4000,
    }),

    // 8. Registered Debit Note (ITC reversal)
    makeDoc({
      id: "p3",
      docType: "debit_note",
      partyType: "supplier",
      documentNumber: "DN-2026-001",
      docDate: "2026-12-09",
      partyName: "Hindalco Aluminium Co.",
      partyGstin: "27AAACH1234A1Z9",
      taxableTotal: 5000,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 900,
      taxTotal: 900,
      grandTotal: 5900,
    }),
  ];

  it("builds multi-sheet GSTR-1 with multi-rate B2B splitting, B2CL, B2CS, CDNR, HSN & Doc_Issued", () => {
    const gstr1 = buildGstReportData("gstr1", sampleDocs, {
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });

    const sheetMap = new Map(gstr1.sheets.map((s) => [s.name, s.rows]));
    expect(sheetMap.get("B2B")).toHaveLength(2); // INV-2026-001 split into 5% and 18%
    expect(sheetMap.get("B2CL")).toHaveLength(1); // INV-2026-002 > 2.5L inter-state
    expect(sheetMap.get("B2CS")).toHaveLength(1); // INV-2026-003 intra-state
    expect(sheetMap.get("CDNR_CDNUR")).toHaveLength(1); // CN-2026-001

    const docIssued = sheetMap.get("Doc_Issued") || [];
    const invRow = docIssued.find((r) => r.Nature_Of_Document === "Invoices for outward supply");
    expect(invRow?.Total_Number).toBe(4); // 3 active + 1 cancelled
    expect(invRow?.Cancelled).toBe(1);
    expect(invRow?.Net_Issued).toBe(3);

    // Net Taxable = 12000 + 300000 + 2000 - 1000 = 313000
    const summaryNet = sheetMap
      .get("GSTR1_Summary")
      ?.find((r) => r.Section === "NET OUTWARD LIABILITY");
    expect(summaryNet?.Taxable_Value).toBe(313000);
    // Net Tax = 1900 + 54000 + 360 - 180 = 56080
    expect(summaryNet?.Total_Tax).toBe(56080);

    const payload = gstr1.jsonPayload as any;
    expect(payload.fp).toBe("122026");
    expect(payload.b2b[0].inv[0].itms).toHaveLength(2);
    expect(payload.b2cl).toHaveLength(1);
    expect(payload.cdnr).toHaveLength(1);
    expect(payload.hsn.data.length).toBeGreaterThanOrEqual(3);
  });

  it("builds GSTR-2 Purchase & ITC register separating eligible B2B ITC and debit note reversals", () => {
    const gstr2 = buildGstReportData("gstr2", sampleDocs, {
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });

    const sheetMap = new Map(gstr2.sheets.map((s) => [s.name, s.rows]));
    expect(sheetMap.get("B2B_Purchases")).toHaveLength(1);
    expect(sheetMap.get("Unregistered_Purchases")).toHaveLength(1);
    expect(sheetMap.get("Debit_Notes_Returns")).toHaveLength(1);

    const netItcRow = sheetMap
      .get("GSTR2_Summary")
      ?.find((r) => String(r.Category).includes("NET ELIGIBLE"));
    expect(netItcRow?.Taxable_Value).toBe(45000); // 50000 - 5000
    expect(netItcRow?.Total_Tax).toBe(8100); // 9000 - 900
  });

  it("reconciles GSTR-3B output liability minus eligible ITC", () => {
    const gstr3b = buildGstReportData("gstr3b", sampleDocs, {
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });

    const summary = gstr3b.sheets[0].rows;
    const netRow = summary.find((r) => String(r.GSTR3B_Table).startsWith("6.1"));
    // Output tax = 56080 (IGST 54000, CGST 1040, SGST 1040); ITC = 8100 (IGST)
    expect(netRow?.IGST).toBe(45900);
    expect(netRow?.CGST).toBe(1040);
    expect(netRow?.SGST).toBe(1040);
    expect(netRow?.Total_Tax).toBe(47980);

    const table32 = gstr3b.sheets.find((s) => s.name === "Table_3_2_InterState_B2C")?.rows || [];
    expect(table32).toHaveLength(1);
    expect(table32[0].Place_Of_Supply).toBe("27-Maharashtra");
    expect(table32[0].IGST).toBe(54000);
  });

  it("aggregates HSN, Rate Slabs, and Party GST summaries accurately", () => {
    const hsn = buildGstReportData("hsn_summary", sampleDocs, { scope: "outward" });
    const hsn7616 = hsn.previewRows.find((r) => r.HSN_SAC === "76169990");
    // 10 + 2 - 1 (credit note) = 11 PCS, taxable = 10000 + 2000 - 1000 = 11000
    expect(hsn7616?.Total_Qty).toBe(11);
    expect(hsn7616?.Taxable_Value).toBe(11000);

    const slabs = buildGstReportData("tax_rate_summary", sampleDocs, { scope: "all" });
    expect(slabs.previewRows.some((r) => r.Direction === "Outward" && r.GST_Rate_Pct === 5)).toBe(true);
    expect(slabs.previewRows.some((r) => r.Direction === "Outward" && r.GST_Rate_Pct === 18)).toBe(true);
    expect(slabs.previewRows.some((r) => r.Direction === "Inward" && r.GST_Rate_Pct === 18)).toBe(true);

    const parties = buildGstReportData("party_gst_summary", sampleDocs, { scope: "all" });
    const metro = parties.previewRows.find((r) => r.Party_Name === "Metro Distributors");
    expect(metro?.Docs).toBe(2); // 1 invoice + 1 credit note
    expect(metro?.Taxable_Value).toBe(11000); // 12000 - 1000
  });

  it("filters documents by date range and status options", () => {
    const filtered = filterDocumentsForGstReport(sampleDocs, {
      fromDate: "2026-12-08",
      toDate: "2026-12-12",
      includeCancelled: false,
    });
    expect(filtered.map((d) => d.documentNumber)).toEqual([
      "INV-2026-002",
      "INV-2026-003",
      "CN-2026-001",
      "DN-2026-001",
    ]);
  });

  it("exports multi-sheet Excel preserving long EWB/GSTIN strings, valid CSV, PDF, and All-in-One pack", () => {
    const allInOne = buildGstReportData("all_in_one", sampleDocs, {
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });
    expect(allInOne.sheets.length).toBeGreaterThanOrEqual(8);
    expect(allInOne.sheets.every((s) => s.name.length <= 31)).toBe(true);

    const wb = buildGstReportWorkbook(allInOne);
    expect(wb.SheetNames).toContain("GSTR3B_Summary");
    expect(wb.SheetNames).toContain("GST_Register");

    const regSheet = wb.Sheets["GST_Register"];
    const regHeaderIdx = (XLSX.utils.sheet_to_json<string[]>(regSheet, { header: 1 })[0] || []).indexOf(
      "EWay_Bill_No"
    );
    const ewbCell = regSheet[XLSX.utils.encode_cell({ r: 1, c: regHeaderIdx })];
    expect(ewbCell.t).toBe("s");
    expect(ewbCell.v).toBe("14123456789012");
    expect(ewbCell.z).toBe("@");

    const gstr1 = buildGstReportData("gstr1", sampleDocs);
    const csv = buildGstReportCsv(gstr1);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("# B2B");
    expect(csv).toContain("INV-2026-001");

    const pdf = buildGstReportPdf(gstr1);
    const pdfBytes = pdf.output("arraybuffer");
    expect(pdfBytes.byteLength).toBeGreaterThan(500);

    expect(buildGstExportFilename(gstr1, "xlsx")).toBe(
      `GSTR1_${gstr1.sellerGstin}_${gstr1.fp}.xlsx`
    );
  });
});
