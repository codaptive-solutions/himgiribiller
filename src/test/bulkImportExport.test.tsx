import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: false,
  supabase: {},
  createEphemeralSupabaseClient: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "owner@himgiri.test" },
  }),
}));

vi.mock("@/hooks/useOrganization", () => ({
  useOrganization: () => ({
    org: {
      id: "org-bulk-1",
      name: "Himgiri Ladders",
      gstin: "09HFHPB4839F1ZB",
      state_code: "09",
    },
    orgId: "org-bulk-1",
    userRole: "store_owner",
    isPrimarySeller: true,
    isAdminOrManager: true,
  }),
}));

import {
  buildBulkCsv,
  buildBulkExportData,
  buildBulkPdf,
  buildBulkTemplateSheets,
  buildBulkWorkbook,
  normalizeDateInput,
  parseBulkImportFile,
  parseBulkImportFileAsync,
  type BulkWorkspaceDataset,
} from "@/utils/bulkImportExport";
import { bulkOperationsService } from "@/services/bulkOperationsService";
import { productsService, type ProductRecord } from "@/services/productsService";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { documentsService } from "@/services/documentsService";
import type { BusinessDocument } from "@/types/documents";
import BulkImportExport from "@/pages/BulkImportExport";

function makeSampleDataset(): BulkWorkspaceDataset {
  const products: ProductRecord[] = [
    {
      id: "p1",
      org_id: "org-bulk-1",
      name: "Himgiri 6-Step Aluminium Ladder",
      sku: "HL-ALU-6",
      barcode: "8901234567890",
      hsn_code: "76169990",
      category: "Ladders",
      item_kind: "finished",
      track_in_stockflow: true,
      material: "Aluminium",
      steps: 6,
      unit: "PCS",
      purchase_price: 3100,
      selling_price: 3950,
      mrp: 5299,
      gst_rate: 18,
      stock_quantity: 25,
      low_stock_alert: 5,
      is_active: true,
    },
    {
      id: "p2",
      org_id: "org-bulk-1",
      name: "Rubber Shoe Cap Set",
      sku: "CMP-SHOE-4",
      barcode: "",
      hsn_code: "40169990",
      category: "Components",
      item_kind: "component",
      track_in_stockflow: false,
      material: "Rubber",
      steps: null,
      unit: "SET",
      purchase_price: 60,
      selling_price: 120,
      mrp: 150,
      gst_rate: 18,
      stock_quantity: 100,
      low_stock_alert: 10,
      is_active: true,
    },
  ];

  const customers: PartyRecord[] = [
    {
      id: "c1",
      org_id: "org-bulk-1",
      party_type: "customer",
      name: "Apex Hardware Distributors",
      company_name: "Apex Hardware",
      phone: "9811223344",
      email: "accounts@apex.in",
      address: "Noida",
      city: "Noida",
      state: "Uttar Pradesh",
      state_code: "09",
      pincode: "201309",
      gstin: "09ABCDE1234F1Z5",
      pan: "ABCDE1234F",
      credit_limit: 200000,
      opening_balance: 10000,
      balance_type: "receivable",
      step_rate: 520,
      is_active: true,
    },
  ];

  const suppliers: PartyRecord[] = [
    {
      id: "s1",
      org_id: "org-bulk-1",
      party_type: "supplier",
      name: "Jindal Aluminium Extrusions",
      phone: "9820011223",
      email: "sales@jindal.in",
      address: "Pune",
      city: "Pune",
      state: "Maharashtra",
      state_code: "27",
      pincode: "411019",
      gstin: "27AACFJ1234K1Z2",
      pan: "AACFJ1234K",
      opening_balance: 25000,
      balance_type: "payable",
      is_active: true,
    },
  ];

  const documents: BusinessDocument[] = [
    {
      id: "doc-s1",
      organizationId: "org-bulk-1",
      docType: "sales_invoice",
      defaultTaxType: "exclusive",
      documentNumber: "INV-2026-001",
      partyId: "c1",
      partyType: "customer",
      partyName: "Apex Hardware Distributors",
      partyPhone: "9811223344",
      partyGstin: "09ABCDE1234F1Z5",
      placeOfSupply: "09-Uttar Pradesh",
      docDate: "2026-12-05",
      items: [
        {
          id: "li-1",
          productId: "p1",
          productName: "Himgiri 6-Step Aluminium Ladder",
          sku: "HL-ALU-6",
          hsn: "76169990",
          quantity: 4,
          unit: "PCS",
          rate: 3950,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 15800,
          cgstAmount: 1422,
          sgstAmount: 1422,
          igstAmount: 0,
          lineTotal: 18644,
        },
        {
          id: "li-2",
          productId: "p2",
          productName: "Rubber Shoe Cap Set",
          sku: "CMP-SHOE-4",
          hsn: "40169990",
          quantity: 10,
          unit: "SET",
          rate: 120,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 1200,
          cgstAmount: 108,
          sgstAmount: 108,
          igstAmount: 0,
          lineTotal: 1416,
        },
      ],
      subtotal: 17000,
      discountTotal: 0,
      taxableTotal: 17000,
      cgstTotal: 1530,
      sgstTotal: 1530,
      igstTotal: 0,
      taxTotal: 3060,
      roundOff: 0,
      grandTotal: 20060,
      paidAmount: 5060,
      balanceDue: 15000,
      status: "partial",
      transportDetails: {
        ewayBillNo: "14123456789012",
        vehicleNumber: "UP16AB1234",
      },
      created_at: "2026-12-05T10:00:00Z",
    },
    {
      id: "doc-p1",
      organizationId: "org-bulk-1",
      docType: "purchase_invoice",
      defaultTaxType: "exclusive",
      documentNumber: "PI-2026-001",
      referenceNumber: "SUP-991",
      partyId: "s1",
      partyType: "supplier",
      partyName: "Jindal Aluminium Extrusions",
      partyPhone: "9820011223",
      partyGstin: "27AACFJ1234K1Z2",
      placeOfSupply: "27-Maharashtra",
      docDate: "2026-12-06",
      items: [
        {
          id: "pli-1",
          productName: "Aluminium Channel 12ft",
          hsn: "76042990",
          quantity: 50,
          unit: "PCS",
          rate: 500,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 18,
          taxableAmount: 25000,
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 4500,
          lineTotal: 29500,
        },
      ],
      subtotal: 25000,
      discountTotal: 0,
      taxableTotal: 25000,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 4500,
      taxTotal: 4500,
      roundOff: 0,
      grandTotal: 29500,
      paidAmount: 0,
      balanceDue: 29500,
      status: "unpaid",
      created_at: "2026-12-06T10:00:00Z",
    },
  ];

  const transactions = [
    {
      id: "txn-1",
      org_id: "org-bulk-1",
      party_type: "customer" as const,
      party_id: "c1",
      type: "debit" as const,
      amount: 15000,
      payment_mode: "Credit",
      description: "Sales Invoice #INV-2026-001",
      reference_id: "doc-s1",
      reference_type: "sales_invoice",
      created_at: "2026-12-05T10:00:00Z",
    },
    {
      id: "txn-2",
      org_id: "org-bulk-1",
      party_type: "customer" as const,
      party_id: "c1",
      type: "payment" as const,
      amount: 4000,
      payment_mode: "UPI",
      description: "Advance UPI",
      reference_id: "UTR112233",
      reference_type: "khata_payment",
      created_at: "2026-12-07T10:00:00Z",
    },
  ];

  return {
    orgName: "Himgiri Ladders",
    sellerGstin: "09HFHPB4839F1ZB",
    sellerStateCode: "09",
    products,
    customers,
    suppliers,
    documents,
    transactions,
    inwardRequests: [],
    ewayBills: [],
  };
}

describe("Bulk Import & Export Engine + Orchestrator", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("normalizes ISO, Indian DD/MM/YYYY, and Excel serial dates accurately", () => {
    expect(normalizeDateInput("2026-12-16")).toBe("2026-12-16");
    expect(normalizeDateInput("16/12/2026")).toBe("2026-12-16");
    expect(normalizeDateInput("05-04-2026")).toBe("2026-04-05");
    // Excel serial 46000 -> valid YYYY-MM-DD string
    expect(normalizeDateInput(46000)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("exports Products to Excel with text-safe SKU/Barcode/HSN and re-imports with tolerant headers", () => {
    const dataset = makeSampleDataset();
    const pkg = buildBulkExportData("products", dataset);
    expect(pkg.recordCount).toBe(2);

    const wb = buildBulkWorkbook(pkg);
    const ws = wb.Sheets["Products"];
    const barcodeIdx = Object.keys(pkg.sheets[0].rows[0]).indexOf("Barcode");
    const barcodeCell = ws[XLSX.utils.encode_cell({ r: 1, c: barcodeIdx })];
    expect(barcodeCell.t).toBe("s");
    expect(barcodeCell.v).toBe("8901234567890");
    expect(barcodeCell.z).toBe("@");

    const buffer = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const roundTrip = parseBulkImportFile("products", { fileName: "products.xlsx", buffer });
    expect(roundTrip.errorCount).toBe(0);
    expect(roundTrip.products).toHaveLength(2);
    expect(roundTrip.products[0].data.barcode).toBe("8901234567890");
    expect(roundTrip.products[0].data.item_kind).toBe("finished");

    // Tolerant CSV headers + validation check
    const csv = [
      "Item Name,Item Code,GST (%),Buy Price,Sale Price,Opening Stock,Type",
      "Himgiri 7-Step Iron Ladder,HL-IRN-7,18%,2400,3200,15,Finished Ladder",
      "Ladder Repair Service,SRV-01,18%,0,500,99,Service",
      ",BAD-SKU,18%,100,-50,1,general",
    ].join("\n");
    const parsedCsv = parseBulkImportFile("products", { fileName: "import.csv", text: csv });
    expect(parsedCsv.totalRows).toBe(3);
    expect(parsedCsv.validCount).toBe(2);
    expect(parsedCsv.errorCount).toBe(1);
    expect(parsedCsv.products[0].data.steps).toBe(7);
    expect(parsedCsv.products[1].data.item_kind).toBe("service");
    expect(parsedCsv.products[1].data.stock_quantity).toBe(0);
  });

  it("exports & imports Parties and reconciles Opening/Closing Party Balances + Khata entries", async () => {
    const dataset = makeSampleDataset();

    // 1. Verify Party Balances export calculation:
    // Customer opening 10000 (receivable) + 15000 debit - 4000 payment = 21000 Receivable
    const balPkg = buildBulkExportData("party_balances", dataset);
    expect(balPkg.recordCount).toBe(2);
    const custBal = balPkg.sheets[0].rows.find((r) => r.Party_Name === "Apex Hardware Distributors");
    expect(custBal?.Closing_Balance_Signed).toBe(21000);
    expect(custBal?.Net_Status).toBe("Receivable");
    const supBal = balPkg.sheets[0].rows.find((r) => r.Party_Name === "Jindal Aluminium Extrusions");
    expect(supBal?.Closing_Balance_Signed).toBe(-25000);
    expect(supBal?.Net_Status).toBe("Payable");

    // 2. Import Parties into clean local org
    const partyCsv = [
      "Party_Type,Name,Phone,GSTIN,Opening_Balance,Balance_Type,Step_Rate",
      "customer,Metro Hardware,9810001122,07ABCDE1234F1Z5,-5000,receivable,550",
      "supplier,Hindalco Sheets,9822334455,27AAACH1234A1Z9,18000,payable,0",
    ].join("\n");
    const parsedParties = parseBulkImportFile("parties", { fileName: "parties.csv", text: partyCsv });
    expect(parsedParties.errorCount).toBe(0);
    // Negative opening balance flips receivable -> payable
    expect(parsedParties.parties[0].data.opening_balance).toBe(5000);
    expect(parsedParties.parties[0].data.balance_type).toBe("payable");
    expect(parsedParties.parties[0].data.state_code).toBe("07");
    expect(parsedParties.parties[0].data.pan).toBe("ABCDE1234F");

    const partySummary = await bulkOperationsService.executeBulkImport(
      "org-bulk-1",
      parsedParties,
      {},
      {
        duplicateMode: "upsert",
        autoCreateMissingParties: true,
        autoCreateMissingProducts: true,
        adjustStockOnDocuments: false,
        recordKhataOnDocuments: false,
        skipInvalidRows: true,
        skipDuplicateKhataEntries: true,
      }
    );
    expect(partySummary.created).toBe(2);

    const savedCustomers = await partiesService.listCustomers("org-bulk-1");
    const savedSuppliers = await partiesService.listSuppliers("org-bulk-1");
    expect(savedCustomers).toHaveLength(1);
    expect(savedSuppliers).toHaveLength(1);

    // 3. Bulk update Party Balances & import Khata transactions
    const balCsv = [
      "Party_Type,Party_Name,Opening_Balance,Balance_Type,Credit_Limit",
      "customer,Metro Hardware,12000,receivable,300000",
      "supplier,Hindalco Sheets,40000,payable,0",
    ].join("\n");
    const parsedBal = parseBulkImportFile("party_balances", { fileName: "bal.csv", text: balCsv });
    const balRes = await bulkOperationsService.executeBulkImport(
      "org-bulk-1",
      parsedBal,
      { customers: savedCustomers, suppliers: savedSuppliers },
      {
        duplicateMode: "upsert",
        autoCreateMissingParties: false,
        autoCreateMissingProducts: false,
        adjustStockOnDocuments: false,
        recordKhataOnDocuments: false,
        skipInvalidRows: true,
        skipDuplicateKhataEntries: true,
      }
    );
    expect(balRes.updated).toBe(2);

    const updatedCustomers = await partiesService.listCustomers("org-bulk-1");
    expect(updatedCustomers[0].opening_balance).toBe(12000);
    expect(updatedCustomers[0].balance_type).toBe("receivable");
    expect(updatedCustomers[0].credit_limit).toBe(300000);

    // 4. Bulk import Khata payments with deduplication check
    const khataCsv = [
      "Date,Party_Type,Party_Name,Entry_Type,Amount,Payment_Mode,Description,Reference_No",
      "12/12/2026,customer,Metro Hardware,payment,3500,UPI,Part payment,UTR9911",
      "12/12/2026,customer,Metro Hardware,payment,3500,UPI,Part payment,UTR9911",
    ].join("\n");
    const parsedKhata = parseBulkImportFile("khata_transactions", {
      fileName: "khata.csv",
      text: khataCsv,
    });
    const khataRes = await bulkOperationsService.executeBulkImport(
      "org-bulk-1",
      parsedKhata,
      { customers: updatedCustomers, suppliers: savedSuppliers, transactions: [] },
      {
        duplicateMode: "skip",
        autoCreateMissingParties: false,
        autoCreateMissingProducts: false,
        adjustStockOnDocuments: false,
        recordKhataOnDocuments: false,
        skipInvalidRows: true,
        skipDuplicateKhataEntries: true,
      }
    );
    expect(khataRes.created).toBe(1);
    expect(khataRes.skipped).toBe(1);
  });

  it("exports multi-line Sales & Purchase Invoices to Excel/CSV and executes round-trip import with GST, stock & Khata", async () => {
    const dataset = makeSampleDataset();

    // Multi-sheet Sales Excel round-trip preserving 14-digit EWB number & 2 line items
    const salesPkg = buildBulkExportData("sales_invoices", dataset);
    expect(salesPkg.sheets).toHaveLength(2);
    const salesWb = buildBulkWorkbook(salesPkg);
    const salesBuf = XLSX.write(salesWb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const reparsedSales = parseBulkImportFile(
      "sales_invoices",
      { fileName: "sales.xlsx", buffer: salesBuf },
      { sellerGstin: "09HFHPB4839F1ZB", sellerStateCode: "09" }
    );
    expect(reparsedSales.errorCount).toBe(0);
    expect(reparsedSales.documents).toHaveLength(1);
    const doc = reparsedSales.documents[0].document;
    expect(doc.documentNumber).toBe("INV-2026-001");
    expect(doc.items).toHaveLength(2);
    expect(doc.cgstTotal).toBe(1530);
    expect(doc.sgstTotal).toBe(1530);
    expect(doc.grandTotal).toBe(20060);
    expect(doc.paidAmount).toBe(5060);
    expect(doc.balanceDue).toBe(15000);
    expect(doc.transportDetails?.ewayBillNo).toBe("14123456789012");

    // Purchase Invoices CSV import with continuation row & auto-create supplier + product + stock adjustment
    const purchaseCsv = [
      "Document_No,Doc_Date,Party_Name,Party_GSTIN,Place_Of_Supply,Product_Name,SKU,Quantity,Unit,Rate,Tax_Rate,Paid_Amount",
      "PI-2026-501,10/12/2026,New Steel Mill,27ABCDE9999F1Z1,27-Maharashtra,Iron Pipe 10ft,RAW-PIPE-10,20,PCS,300,18,2000",
      ",,,27-Maharashtra,,Rivets Pack,RAW-RIV-1,10,PKT,100,18,",
    ].join("\n");

    const parsedPurchase = parseBulkImportFile(
      "purchase_invoices",
      { fileName: "purchases.csv", text: purchaseCsv },
      { sellerGstin: "09HFHPB4839F1ZB", sellerStateCode: "09" }
    );
    expect(parsedPurchase.errorCount).toBe(0);
    expect(parsedPurchase.documents).toHaveLength(1);
    const pDoc = parsedPurchase.documents[0].document;
    expect(pDoc.docType).toBe("purchase_invoice");
    expect(pDoc.items).toHaveLength(2);
    // Taxable = 20*300 + 10*100 = 7000; IGST 18% (09 seller vs 27 supplier) = 1260; Grand = 8260
    expect(pDoc.taxableTotal).toBe(7000);
    expect(pDoc.igstTotal).toBe(1260);
    expect(pDoc.cgstTotal).toBe(0);
    expect(pDoc.grandTotal).toBe(8260);
    expect(pDoc.paidAmount).toBe(2000);
    expect(pDoc.balanceDue).toBe(6260);
    expect(pDoc.status).toBe("partial");

    const execSummary = await bulkOperationsService.executeBulkImport(
      "org-bulk-1",
      parsedPurchase,
      {},
      {
        duplicateMode: "skip",
        autoCreateMissingParties: true,
        autoCreateMissingProducts: true,
        adjustStockOnDocuments: true,
        recordKhataOnDocuments: true,
        skipInvalidRows: true,
        skipDuplicateKhataEntries: true,
      }
    );
    expect(execSummary.created).toBe(1);

    const savedDocs = await documentsService.listDocuments("org-bulk-1", ["purchase_invoice"]);
    expect(savedDocs).toHaveLength(1);
    const savedProds = await productsService.list("org-bulk-1");
    expect(savedProds.find((p) => p.sku === "RAW-PIPE-10")?.stock_quantity).toBe(20);
    const savedSups = await partiesService.listSuppliers("org-bulk-1");
    expect(savedSups).toHaveLength(1);
    const savedTxns = await partiesService.listTransactions("org-bulk-1", "supplier", savedSups[0].id);
    expect(savedTxns).toHaveLength(1);
    expect(savedTxns[0].type).toBe("credit");
    expect(savedTxns[0].amount).toBe(6260);
  });

  it("supports Full Workspace Backup JSON export & lossless restore without double-posting Khata", async () => {
    const dataset = makeSampleDataset();
    const backupPkg = buildBulkExportData("full_backup", dataset);
    expect(backupPkg.sheets.length).toBeGreaterThanOrEqual(10);

    const parsedBackup = parseBulkImportFile("full_backup", {
      fileName: "Himgiri_Full_Backup.json",
      text: JSON.stringify(backupPkg.jsonPayload),
    });

    expect(parsedBackup.errorCount).toBe(0);
    expect(parsedBackup.products).toHaveLength(2);
    expect(parsedBackup.parties).toHaveLength(2);
    expect(parsedBackup.documents).toHaveLength(2);
    expect(parsedBackup.khataTransactions).toHaveLength(2);
    expect(parsedBackup.khataTransactions[0].partyName).toBe("Apex Hardware Distributors");

    const restoreRes = await bulkOperationsService.executeBulkImport(
      "org-bulk-1",
      parsedBackup,
      {},
      {
        duplicateMode: "upsert",
        autoCreateMissingParties: true,
        autoCreateMissingProducts: true,
        adjustStockOnDocuments: false,
        recordKhataOnDocuments: true,
        skipInvalidRows: true,
        skipDuplicateKhataEntries: true,
      }
    );
    // 2 products + 2 parties + 2 docs + 1 non-duplicate manual payment (txn-1 was already created by doc-s1!)
    expect(restoreRes.created).toBe(7);
    expect(restoreRes.skipped).toBe(1);
  });

  it("generates valid CSV & Excel sample templates for all importable entity types", () => {
    for (const entity of [
      "products",
      "parties",
      "party_balances",
      "khata_transactions",
      "sales_invoices",
      "purchase_invoices",
      "other_documents",
    ] as const) {
      const sheets = buildBulkTemplateSheets(entity);
      expect(sheets[0].rows.length).toBeGreaterThan(0);
      const csv = buildBulkCsv({
        entityType: entity,
        title: entity,
        filenameBase: entity,
        sheets,
        jsonPayload: sheets[0].rows,
        recordCount: sheets[0].rows.length,
      });
      expect(csv).toContain("\uFEFF");
      const parsed = parseBulkImportFile(entity, { fileName: `${entity}.csv`, text: csv });
      expect(parsed.errorCount).toBe(0);
      expect(parsed.totalRows).toBeGreaterThan(0);
    }
  });

  it("renders BulkImportExport UI hub and imports uploaded CSV products", async () => {
    render(
      <MemoryRouter>
        <BulkImportExport />
      </MemoryRouter>
    );

    expect(screen.getByText(/Bulk Import & Export Center/i)).toBeInTheDocument();
    expect(screen.getByText("Sales Invoices")).toBeInTheDocument();
    expect(screen.getByText("Purchase Invoices")).toBeInTheDocument();
    expect(screen.getByText("Party Balances")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Refresh Data/i })).not.toBeDisabled();
    });

    // Switch to Bulk Import tab (Radix Tabs activates on mouseDown in jsdom)
    const importTab = screen.getByRole("tab", { name: /Bulk Import/i });
    fireEvent.mouseDown(importTab, { button: 0 });
    fireEvent.click(importTab);

    const fileInput = await screen.findByLabelText("Upload bulk import file") as HTMLInputElement;
    const csvContent =
      "Name,SKU,HSN_Code,Selling_Price,Purchase_Price,GST_Rate,Stock_Quantity\n" +
      "Himgiri 8-Step Aluminium Ladder,HL-ALU-8,76169990,5200,4000,18,12";
    const file = new File([csvContent], "products_import.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", {
      value: async () => csvContent,
    });

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText("Himgiri 8-Step Aluminium Ladder")).toBeInTheDocument();
    });

    const importBtn = screen.getByRole("button", { name: /Import 1 Record\(s\)/i });
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect(screen.getByText(/Import Completed/i)).toBeInTheDocument();
    });

    const stored = await productsService.list("org-bulk-1");
    expect(stored.some((p) => p.sku === "HL-ALU-8" && p.stock_quantity === 12)).toBe(true);
  });

  it("exports Products & Sales Invoices to PDF and re-imports losslessly via PDF metadata", async () => {
    const dataset = makeSampleDataset();

    const prodPkg = buildBulkExportData("products", dataset);
    const prodPdf = buildBulkPdf(prodPkg, dataset);
    const prodPdfBuffer = prodPdf.output("arraybuffer");

    const parsedProd = await parseBulkImportFileAsync("products", {
      fileName: "Himgiri_Products.pdf",
      buffer: prodPdfBuffer,
    });
    expect(parsedProd.sourceFormat).toBe("pdf");
    expect(parsedProd.errorCount).toBe(0);
    expect(parsedProd.products).toHaveLength(2);
    expect(parsedProd.products[0].data.barcode).toBe("8901234567890");

    const salesPkg = buildBulkExportData("sales_invoices", dataset);
    const salesPdf = buildBulkPdf(salesPkg, dataset);
    const salesPdfBuffer = salesPdf.output("arraybuffer");

    const parsedSales = await parseBulkImportFileAsync("sales_invoices", {
      fileName: "Himgiri_Sales.pdf",
      buffer: salesPdfBuffer,
    });
    expect(parsedSales.sourceFormat).toBe("pdf");
    expect(parsedSales.documents).toHaveLength(1);
    expect(parsedSales.documents[0].document.items).toHaveLength(2);
    expect(parsedSales.documents[0].document.transportDetails?.ewayBillNo).toBe("14123456789012");
  });

  it("extracts tabular rows and supplier invoice PDFs without embedded metadata", async () => {
    // 1. Plain external tabular PDF for Products (no embedded metadata)
    const tablePdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    tablePdf.setFontSize(9);
    const drawRow = (y: number, cols: string[]) => {
      const xs = [15, 95, 130, 165, 195, 225];
      cols.forEach((c, idx) => tablePdf.text(c, xs[idx], y));
    };
    drawRow(20, ["Name", "SKU", "HSN", "Selling_Price", "GST_Rate", "Stock_Quantity"]);
    drawRow(30, ["Himgiri 4-Step Iron Ladder", "HL-IRN-4", "73269099", "1850", "18", "30"]);
    drawRow(40, ["Aluminium Step Hinge", "CMP-HNG-1", "76169990", "95", "18", "150"]);

    const parsedTable = await parseBulkImportFileAsync("products", {
      fileName: "price_list.pdf",
      buffer: tablePdf.output("arraybuffer"),
    });
    expect(parsedTable.errorCount).toBe(0);
    expect(parsedTable.products).toHaveLength(2);
    expect(parsedTable.products[0].data.name).toBe("Himgiri 4-Step Iron Ladder");
    expect(parsedTable.products[0].data.sku).toBe("HL-IRN-4");
    expect(parsedTable.products[0].data.selling_price).toBe(1850);
    expect(parsedTable.products[0].data.stock_quantity).toBe(30);

    // 2. External Supplier Purchase Invoice PDF (header at top + line items table below)
    const invPdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    invPdf.setFontSize(10);
    invPdf.text("TAX INVOICE", 15, 15);
    invPdf.text("Invoice No: SUP-2026-88", 15, 24);
    invPdf.text("Invoice Date: 15/12/2026", 130, 24);
    invPdf.text("Supplier: Jindal Steel Co", 15, 32);
    invPdf.text("GSTIN: 27ABCDE1234F1Z5", 15, 39);

    const invCols = [15, 95, 125, 145, 168, 185];
    ["Particulars", "HSN", "Qty", "Rate", "GST", "Amount"].forEach((h, i) =>
      invPdf.text(h, invCols[i], 55)
    );
    ["Steel Ladder Frame", "73269099", "10 PCS", "1200", "18%", "14160"].forEach((v, i) =>
      invPdf.text(v, invCols[i], 64)
    );

    const parsedInv = await parseBulkImportFileAsync(
      "purchase_invoices",
      {
        fileName: "vendor_bill.pdf",
        buffer: invPdf.output("arraybuffer"),
      },
      { sellerGstin: "09HFHPB4839F1ZB", sellerStateCode: "09" }
    );
    expect(parsedInv.errorCount).toBe(0);
    expect(parsedInv.documents).toHaveLength(1);
    const doc = parsedInv.documents[0].document;
    expect(doc.documentNumber).toBe("SUP-2026-88");
    expect(doc.docDate).toBe("2026-12-15");
    expect(doc.partyName).toBe("Jindal Steel Co");
    expect(doc.partyGstin).toBe("27ABCDE1234F1Z5");
    expect(doc.items).toHaveLength(1);
    expect(doc.items[0].quantity).toBe(10);
    expect(doc.items[0].unit).toBe("PCS");
    expect(doc.items[0].rate).toBe(1200);
    expect(doc.igstTotal).toBe(2160);
    expect(doc.grandTotal).toBe(14160);
  });

  it("supports PDF export button and PDF file import directly in BulkImportExport UI", async () => {
    render(
      <MemoryRouter>
        <BulkImportExport />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Refresh Data/i })).not.toBeDisabled();
    });

    expect(screen.getByRole("button", { name: /Export PDF \(\.pdf\)/i })).toBeInTheDocument();

    const importTab = screen.getByRole("tab", { name: /Bulk Import/i });
    fireEvent.mouseDown(importTab, { button: 0 });
    fireEvent.click(importTab);

    const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    pdf.setFontSize(9);
    const xs = [15, 95, 130, 170, 205];
    ["Name", "SKU", "Selling_Price", "GST_Rate", "Stock_Quantity"].forEach((h, i) =>
      pdf.text(h, xs[i], 20)
    );
    ["Himgiri Platform Step Ladder", "HL-PLT-1", "4800", "18", "9"].forEach((v, i) =>
      pdf.text(v, xs[i], 30)
    );

    const pdfBuf = pdf.output("arraybuffer");
    const pdfFile = new File([pdfBuf], "catalog_import.pdf", { type: "application/pdf" });
    Object.defineProperty(pdfFile, "arrayBuffer", {
      value: async () => pdfBuf,
    });

    const fileInput = await screen.findByLabelText("Upload bulk import file");
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(() => {
      expect(screen.getByText("Himgiri Platform Step Ladder")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Import 1 Record\(s\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/Import Completed/i)).toBeInTheDocument();
    });

    const stored = await productsService.list("org-bulk-1");
    expect(stored.some((p) => p.sku === "HL-PLT-1" && p.stock_quantity === 9)).toBe(true);
  });
});
