import { describe, it, expect } from "vitest";
import {
  computeNextInwardNumber,
  deriveInwardApprovalStatus,
} from "@/services/inwardRequestsService";
import {
  resolveProductItemKind,
  isComponentOrRawKind,
  isLadderItemKind,
} from "@/services/productsService";

describe("Inventory Inward Requests & Item Kind Classification", () => {
  it("computes sequential INW-YYYY-XXX numbers cleanly", () => {
    const year = new Date().getFullYear();
    expect(computeNextInwardNumber([])).toBe(`INW-${year}-001`);
    expect(computeNextInwardNumber([`INW-${year}-001`, `INW-${year}-009`])).toBe(
      `INW-${year}-010`
    );
  });

  it("derives approved, partial, and rejected inward statuses from QC quantities", () => {
    expect(
      deriveInwardApprovalStatus([
        { requestedQty: 100, approvedQty: 100, damagedQty: 0 },
        { requestedQty: 50, approvedQty: 50, damagedQty: 0 },
      ])
    ).toBe("approved");

    expect(
      deriveInwardApprovalStatus([
        { requestedQty: 100, approvedQty: 92, damagedQty: 8 },
      ])
    ).toBe("partial");

    expect(
      deriveInwardApprovalStatus([
        { requestedQty: 100, approvedQty: 100, damagedQty: 2 },
      ])
    ).toBe("partial");

    expect(
      deriveInwardApprovalStatus([
        { requestedQty: 100, approvedQty: 0, damagedQty: 100 },
      ])
    ).toBe("rejected");
  });

  it("resolves item kinds cleanly across ladders, components, non-ladder general, and services", () => {
    expect(resolveProductItemKind({ item_kind: "component" })).toBe("component");
    expect(resolveProductItemKind({ item_kind: "general" })).toBe("general");
    expect(resolveProductItemKind({ category: "Services" })).toBe("service");
    expect(resolveProductItemKind({ steps: 6 })).toBe("finished");
    expect(resolveProductItemKind({ category: "Hardware Consumables" })).toBe("general");

    expect(isComponentOrRawKind("component")).toBe(true);
    expect(isComponentOrRawKind("raw_material")).toBe(true);
    expect(isComponentOrRawKind("finished")).toBe(false);
    expect(isLadderItemKind("finished")).toBe(true);
    expect(isLadderItemKind("assembly")).toBe(true);
    expect(isLadderItemKind("general")).toBe(false);
  });
});
