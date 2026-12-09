import { describe, it, expect, beforeEach } from "vitest";
import * as XLSX from "xlsx";
import {
  buildDocumentsExcelRows,
  buildDocumentsExcelWorksheet,
  buildEwayBillJsonPayload,
} from "@/utils/gstExport";
import {
  buildDraftFromDocument,
  calculateEwayBillValidity,
  estimatePincodeDistance,
  ewayBillService,
} from "@/services/ewayBillService";
import {
  getTransModeLabel,
  isTransDocMandatory,
  isValidConsolidatedEwbNumber,
  isValidEwbNumber,
  resolveEwayBillStatus,
  sanitizeConsolidatedEwbInput,
  sanitizeEwbNumberInput,
  validateOptionalConsolidatedEwbNumber,
  validateOptionalEwbNumber,
} from "@/utils/ewayBillValidation";
import type { BusinessDocument } from "@/types/documents";

function makeDoc(overrides: Partial<BusinessDocument> = {}): BusinessDocument {
  return {
    id: "doc-1",
    organizationId: "org-1",
    docType: "sales_invoice",
    documentNumber: "INV-2026-001",
    partyName: "Apex Hardware Distributors",
    partyGstin: "09ABCDE1234F1Z5",
    partyAddress: "Sector 62, Noida 201309",
    placeOfSupply: "09-Uttar Pradesh",
    docDate: "2026-12-05",
    items: [
      {
        id: "item-1",
        productName: "Himgiri 6-Step Aluminium Ladder",
        hsn: "76169990",
        quantity: 20,
        unit: "PCS",
        rate: 2500,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 18,
        taxableAmount: 50000,
        cgstAmount: 4500,
        sgstAmount: 4500,
        igstAmount: 0,
        lineTotal: 59000,
      },
    ],
    subtotal: 50000,
    discountTotal: 0,
    taxableTotal: 50000,
    cgstTotal: 4500,
    sgstTotal: 4500,
    igstTotal: 0,
    taxTotal: 9000,
    roundOff: 0,
    grandTotal: 59000,
    paidAmount: 0,
    balanceDue: 59000,
    status: "unpaid",
    created_at: "2026-12-05T10:00:00Z",
    ...overrides,
  };
}

describe("NIC e-Way Bill Bulk JSON Export", () => {
  it("builds valid intra-state NIC v1.0.0421 payload with Part-B transport fields", () => {
    const doc = makeDoc({
      transportDetails: {
        vehicleNumber: "up 16 ab 1234",
        transMode: "1",
        distanceKm: 45,
        lrNumber: "LR-882",
      },
    });

    const payload = buildEwayBillJsonPayload({}, [doc]);
    expect(payload.version).toBe("1.0.0421");
    expect(payload.billLists).toHaveLength(1);

    const bill = payload.billLists[0];
    expect(bill.docType).toBe("INV");
    expect(bill.docDate).toBe("05/12/2026");
    expect(bill.fromGstin).toBe("09HFHPB4839F1ZB");
    expect(bill.fromStateCode).toBe(9);
    expect(bill.toStateCode).toBe(9);
    expect(bill.toPincode).toBe(201309);
    expect(bill.vehicleNo).toBe("UP16AB1234");
    expect(bill.transDocNo).toBe("LR-882");
    expect(bill.transDistance).toBe(45);
    expect(bill.cgstValue).toBe(4500);
    expect(bill.sgstValue).toBe(4500);
    expect(bill.igstValue).toBe(0);
    expect(bill.itemList[0].hsnCode).toBe(76169990);
    expect(bill.itemList[0].cgstRate).toBe(9);
    expect(bill.itemList[0].sgstRate).toBe(9);
    expect(bill.itemList[0].igstRate).toBe(0);
  });

  it("handles inter-state IGST and unregistered buyers (URP)", () => {
    const doc = makeDoc({
      partyGstin: "",
      partyAddress: "Andheri East, Mumbai",
      billingPincode: "400069",
      placeOfSupply: "27-Maharashtra",
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 9000,
    });

    const payload = buildEwayBillJsonPayload({}, [doc]);
    const bill = payload.billLists[0];

    expect(bill.toGstin).toBe("URP");
    expect(bill.toStateCode).toBe(27);
    expect(bill.toPincode).toBe(400069);
    expect(bill.igstValue).toBe(9000);
    expect(bill.itemList[0].igstRate).toBe(18);
    expect(bill.itemList[0].cgstRate).toBe(0);
  });

  it("excludes cancelled documents and quotes while mapping delivery challans to CHL", () => {
    const challan = makeDoc({ id: "c1", docType: "delivery_challan", documentNumber: "DC-2026-004" });
    const cancelled = makeDoc({ id: "x1", status: "cancelled" });
    const quotation = makeDoc({ id: "q1", docType: "quotation" });

    const payload = buildEwayBillJsonPayload({}, [challan, cancelled, quotation]);
    expect(payload.billLists).toHaveLength(1);
    expect(payload.billLists[0].docType).toBe("CHL");
    expect(payload.billLists[0].subSupplyType).toBe("8");
  });

  it("computes official EWB validity days and builds draft from BusinessDocument", () => {
    expect(calculateEwayBillValidity(150, "R").validDays).toBe(1);
    expect(calculateEwayBillValidity(201, "R").validDays).toBe(2);
    expect(calculateEwayBillValidity(45, "O").validDays).toBe(3);
    expect(estimatePincodeDistance("201306", "201306")).toBe(15);

    const draft = buildDraftFromDocument(makeDoc());
    expect(draft.docNo).toBe("INV-2026-001");
    expect(draft.fromGstin).toBe("09HFHPB4839F1ZB");
    expect(draft.toPincode).toBe("201309");
    expect(draft.status).toBe("part_a_only");
  });
});

describe("14-Digit EWB & 11-Digit Consolidated EWB Transition", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("accepts both 12-digit legacy and 14-digit EWB numbers without truncation", () => {
    expect(sanitizeEwbNumberInput("1234-5678-9012")).toBe("123456789012");
    expect(sanitizeEwbNumberInput("12345678901234")).toBe("12345678901234");
    expect(sanitizeEwbNumberInput("1234567890123456")).toBe("12345678901234");

    expect(isValidEwbNumber("123456789012")).toBe(true);
    expect(isValidEwbNumber("12345678901234")).toBe(true);
    expect(isValidEwbNumber("12345678901")).toBe(false);
    expect(isValidEwbNumber("1234567890123")).toBe(false);

    expect(validateOptionalEwbNumber("")).toBeNull();
    expect(validateOptionalEwbNumber("12345678901234")).toBeNull();
    expect(validateOptionalEwbNumber("1234567890123")).toContain("12 digits");
  });

  it("accepts both 10-digit legacy and 11-digit Consolidated EWB numbers", () => {
    expect(sanitizeConsolidatedEwbInput("1234567890")).toBe("1234567890");
    expect(sanitizeConsolidatedEwbInput("12345678901")).toBe("12345678901");
    expect(sanitizeConsolidatedEwbInput("123456789012")).toBe("12345678901");

    expect(isValidConsolidatedEwbNumber("1234567890")).toBe(true);
    expect(isValidConsolidatedEwbNumber("12345678901")).toBe(true);
    expect(isValidConsolidatedEwbNumber("123456789")).toBe(false);

    expect(validateOptionalConsolidatedEwbNumber("12345678901")).toBeNull();
    expect(validateOptionalConsolidatedEwbNumber("123456789")).toContain("10 digits");
  });

  it("preserves 14-digit EWB and 11-digit CEWB as text cells in Excel export", () => {
    const doc = makeDoc({
      transportDetails: {
        transMode: "6",
        lrNumber: "DMRC-88412",
        dispatchDate: "2026-12-05",
        ewayBillNo: "14123456789012",
        consolidatedEwayBillNo: "11234567890",
      },
    });

    const rows = buildDocumentsExcelRows([doc]);
    expect(rows[0].EWay_Bill_No).toBe("14123456789012");
    expect(rows[0].Consolidated_EWB_No).toBe("11234567890");
    expect(rows[0].Transport_Mode).toBe("Metro Rail");
    expect(rows[0].Transport_Doc_No).toBe("DMRC-88412");

    const ws = buildDocumentsExcelWorksheet([doc]);
    const ewbColIndex = Object.keys(rows[0]).indexOf("EWay_Bill_No");
    const ewbCell = ws[XLSX.utils.encode_cell({ r: 1, c: ewbColIndex })];
    expect(ewbCell.t).toBe("s");
    expect(ewbCell.v).toBe("14123456789012");
    expect(ewbCell.z).toBe("@");
  });

  it("saves and updates 14-digit portal EBN in ewayBillService without truncation", async () => {
    const draft = buildDraftFromDocument(
      makeDoc({
        transportDetails: {
          transMode: "1",
          vehicleNumber: "UP16AB1234",
          ewayBillNo: "98765432101234",
        },
      })
    );

    const saved = await ewayBillService.saveEwayBill({
      ...draft,
      id: "ewb-14-test",
      created_at: "2026-12-05T10:00:00Z",
    });

    expect(saved.ewayBillNo).toBe("98765432101234");
    expect(saved.isPortalVerified).toBe(true);

    const list = ewayBillService.getEwayBills("org-1");
    expect(list[0].ewayBillNo).toBe("98765432101234");
  });
});

describe("Metro Rail Transport Mode (Rule 138(2A))", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("maps NIC transMode code 6 to Metro Rail and enforces mandatory Transport Doc No.", () => {
    expect(getTransModeLabel("6")).toBe("Metro Rail");
    expect(getTransModeLabel("5")).toBe("In Transit");
    expect(isTransDocMandatory("6")).toBe(true);
    expect(isTransDocMandatory("1")).toBe(false);

    expect(
      resolveEwayBillStatus({ transMode: "6", vehicleNo: "", transDocNo: "DMRC-101" })
    ).toBe("active");
    expect(resolveEwayBillStatus({ transMode: "6", vehicleNo: "", transDocNo: "" })).toBe(
      "part_a_only"
    );
  });

  it("rejects NIC JSON export when Metro Rail is selected without transDocNo", () => {
    const metroMissingDoc = makeDoc({
      transportDetails: {
        transMode: "6",
        distanceKm: 25,
      },
    });

    expect(() => buildEwayBillJsonPayload({}, [metroMissingDoc])).toThrow(
      /Transport Document Number is mandatory.*Metro Rail/i
    );
  });

  it("exports valid NIC JSON and saves active Part-B for Metro Rail with transDocNo", async () => {
    const metroDoc = makeDoc({
      transportDetails: {
        transMode: "6",
        lrNumber: "DMRC-2026-991",
        dispatchDate: "2026-12-09",
        distanceKm: 28,
      },
    });

    const payload = buildEwayBillJsonPayload({}, [metroDoc]);
    expect(payload.billLists).toHaveLength(1);
    expect(payload.billLists[0].transMode).toBe("6");
    expect(payload.billLists[0].transDocNo).toBe("DMRC-2026-991");
    expect(payload.billLists[0].transDocDate).toBe("09/12/2026");

    const draft = buildDraftFromDocument(metroDoc);
    expect(draft.status).toBe("active");

    await expect(
      ewayBillService.saveEwayBill({
        ...draft,
        transDocNo: "",
        id: "ewb-metro-fail",
        created_at: "2026-12-09T10:00:00Z",
      })
    ).rejects.toThrow(/Transport Document Number is mandatory/i);

    const saved = await ewayBillService.saveEwayBill({
      ...draft,
      id: "ewb-metro-ok",
      created_at: "2026-12-09T10:00:00Z",
    });
    expect(saved.transMode).toBe("6");
    expect(saved.status).toBe("active");

    const updated = await ewayBillService.updatePartB("org-1", "ewb-metro-ok", {
      ewayBillNo: "14123456789012",
      fromPlace: "Noida",
      fromState: "09",
      transMode: "6",
      transDocNo: "DMRC-2026-992",
      transDocDate: "2026-12-09",
      reasonCode: "Transit update",
    });
    expect(updated.ewayBillNo).toBe("14123456789012");
    expect(updated.transDocNo).toBe("DMRC-2026-992");
    expect(updated.status).toBe("active");
  });
});
