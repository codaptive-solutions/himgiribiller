import { describe, expect, it } from "vitest";
import { computeNextInvoiceNumber } from "@/utils/invoiceNumbering";

describe("computeNextInvoiceNumber", () => {
  it("defaults to 1 when no saved invoices exist", () => {
    expect(computeNextInvoiceNumber([])).toBe("1");
  });

  it("increments from the last saved numeric invoice number", () => {
    expect(computeNextInvoiceNumber(["3", "2", "1"])).toBe("4");
    expect(computeNextInvoiceNumber(["15", "2", "1"])).toBe("16");
  });

  it("recovers cleanly when the latest invoice was deleted", () => {
    // Saved 1, 2, 3 then deleted 3 -> latest remaining is 2 -> next should be 3
    expect(computeNextInvoiceNumber(["2", "1"])).toBe("3");
  });

  it("preserves prefix and zero-padding from last saved invoice", () => {
    expect(computeNextInvoiceNumber(["INV-2026-004", "INV-2026-003"])).toBe("INV-2026-005");
    expect(computeNextInvoiceNumber(["INV-009"])).toBe("INV-010");
  });

  it("avoids colliding with any previously saved number", () => {
    expect(computeNextInvoiceNumber(["4", "5", "3"])).toBe("6");
  });

  it("respects custom prefix and checks matching saved numbers first", () => {
    expect(computeNextInvoiceNumber([], { prefix: "HG-", minSequence: 10 })).toBe("HG-10");
    expect(
      computeNextInvoiceNumber(["HG-14", "HG-13", "99"], { prefix: "HG-", minSequence: 10 })
    ).toBe("HG-15");
    expect(
      computeNextInvoiceNumber(["5", "4"], { prefix: "HG-", minSequence: 1 })
    ).toBe("HG-1");
  });
});
