import { describe, it, expect } from "vitest";
import { buildEwayBillJsonPayload } from "@/utils/gstExport";
import {
  buildDraftFromDocument,
  calculateEwayBillValidity,
  estimatePincodeDistance,
} from "@/services/ewayBillService";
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
