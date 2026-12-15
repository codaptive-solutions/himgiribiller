import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CreateSalesInvoice from "@/pages/CreateSalesInvoice";
import Sales from "@/pages/Sales";
import { DEFAULT_INVOICE_QUICK_SETTINGS } from "@/hooks/useStoreSettings";
import { getEditRouteForDocument } from "@/utils/documentRoutes";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import type { BusinessDocument } from "@/types/documents";

const { mockOrg, mockParty, sampleDoc, spyGetById, spyUpdateDoc, spyListDocs } = vi.hoisted(() => {
  const org: OrgData = {
    id: "org-1",
    name: "Himgiri Ladders",
    legal_name: "KIESHNA ENTERPRISES",
    gstin: "09HFHPB4839F1ZB",
    phone: "9599224945",
    email: "kieshnaenterprises@gmail.com",
    address: "Plot no 236, Ecotech 3, Greater Noida",
    city: "Greater Noida",
    state: "Uttar Pradesh",
    state_code: "09",
    pincode: "201306",
    invoice_prefix: "KE/26-27/",
    logo_url: "",
    tax_rate: 18,
    business_type: "Wholesale Hardware & Ladders",
  };
  const party: PartyRecord = {
    id: "party-1",
    org_id: "org-1",
    party_type: "customer",
    name: "M/S RIDDHI VRIDDHI & CO.",
    phone: "9219038674",
    email: "",
    address: "BAHADURABAD, HARIDWAR",
    city: "Haridwar",
    state: "Uttarakhand",
    state_code: "05",
    pincode: "249402",
    gstin: "05ADIPV6751A2ZJ",
    pan: "ADIPV6751A",
    opening_balance: 0,
    balance_type: "receivable",
    is_active: true,
  };
  const doc: BusinessDocument = {
    id: "doc-edit-1",
    organizationId: "org-1",
    docType: "sales_invoice",
    defaultTaxType: "exclusive",
    documentNumber: "KE/26-27/304",
    partyId: "party-1",
    partyType: "customer",
    partyName: "M/S RIDDHI VRIDDHI & CO.",
    partyPhone: "9219038674",
    partyGstin: "05ADIPV6751A2ZJ",
    partyAddress: "BAHADURABAD, HARIDWAR",
    billingAddress: "Plot 9, SIDCUL Haridwar",
    billingPincode: "249403",
    placeOfSupply: "05-Uttarakhand",
    docDate: "2026-12-14",
    items: [
      {
        id: "item-1",
        productId: "prod-1",
        productName: "IRON LADDER 5 STEP",
        hsn: "7326",
        quantity: 15,
        unit: "PCS",
        rate: 1398.3,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 18,
        taxableAmount: 20974.5,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 3775.41,
        lineTotal: 24749.91,
      },
    ],
    subtotal: 20974.5,
    discountTotal: 0,
    taxableTotal: 20974.5,
    cgstTotal: 0,
    sgstTotal: 0,
    igstTotal: 3775.41,
    taxTotal: 3775.41,
    roundOff: 0.09,
    grandTotal: 24750,
    paidAmount: 0,
    balanceDue: 24750,
    status: "unpaid",
    notes: "Handle carefully",
    transportDetails: {
      vehicleNumber: "UP16QT9830",
      ewayBillNo: "471810223194",
    },
    created_at: "2026-12-14T10:00:00Z",
  };
  return {
    mockOrg: org,
    mockParty: party,
    sampleDoc: doc,
    spyGetById: vi.fn().mockResolvedValue(doc),
    spyUpdateDoc: vi.fn().mockImplementation(async (_orgId, _id, patch) => ({
      ...doc,
      ...patch,
      id: "doc-edit-1",
    })),
    spyListDocs: vi.fn().mockResolvedValue([doc]),
  };
});

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "admin@himgiri.test" },
  }),
}));

vi.mock("@/hooks/useOrganization", () => ({
  useOrganization: () => ({
    org: mockOrg,
    orgId: "org-1",
    isPrimarySeller: true,
  }),
}));

vi.mock("@/hooks/useSendInvoice", () => ({
  useSendInvoice: () => ({
    sendEmailInvoice: vi.fn(),
    sending: false,
  }),
}));

vi.mock("@/hooks/useStoreSettings", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useStoreSettings")>(
    "@/hooks/useStoreSettings"
  );
  return {
    ...actual,
    useInvoiceQuickSettings: () => ({ data: DEFAULT_INVOICE_QUICK_SETTINGS }),
    useUpdateInvoiceQuickSettings: () => ({
      mutateAsync: vi.fn().mockResolvedValue(DEFAULT_INVOICE_QUICK_SETTINGS),
      isPending: false,
    }),
    useInvoiceSignature: () => ({ data: null }),
    useSaveInvoiceSignature: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useBankAccounts: () => ({ data: [] }),
  };
});

vi.mock("@/services/partiesService", async () => {
  const actual = await vi.importActual<typeof import("@/services/partiesService")>(
    "@/services/partiesService"
  );
  return {
    ...actual,
    partiesService: {
      ...actual.partiesService,
      listCustomers: vi.fn().mockResolvedValue([mockParty]),
      listSuppliers: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.mock("@/services/productsService", async () => {
  const actual = await vi.importActual<typeof import("@/services/productsService")>(
    "@/services/productsService"
  );
  return {
    ...actual,
    productsService: {
      ...actual.productsService,
      list: vi.fn().mockResolvedValue([]),
    },
  };
});

vi.mock("@/services/documentsService", async () => {
  const actual = await vi.importActual<typeof import("@/services/documentsService")>(
    "@/services/documentsService"
  );
  return {
    ...actual,
    documentsService: {
      ...actual.documentsService,
      peekNextNumber: vi.fn().mockResolvedValue("INV-2026-999"),
      listDocuments: spyListDocs,
      getDocumentById: spyGetById,
      updateDocument: spyUpdateDoc,
    },
  };
});

function renderRoutes(initialEntry: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/sales" element={<Sales />} />
          <Route path="/sales/edit/:documentId" element={<CreateSalesInvoice mode="sales" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Edit Invoice Flow", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    spyGetById.mockResolvedValue(sampleDoc);
    spyListDocs.mockResolvedValue([sampleDoc]);
    spyUpdateDoc.mockImplementation(async (_orgId, _id, patch) => ({
      ...sampleDoc,
      ...patch,
      id: "doc-edit-1",
    }));
  });

  it("maps document types to full-page edit routes or modal fallback", () => {
    expect(getEditRouteForDocument({ id: "1", docType: "sales_invoice" })).toBe("/sales/edit/1");
    expect(getEditRouteForDocument({ id: "2", docType: "quotation" })).toBe("/quotations/edit/2");
    expect(getEditRouteForDocument({ id: "3", docType: "delivery_challan" })).toBe(
      "/delivery-challans/edit/3"
    );
    expect(getEditRouteForDocument({ id: "4", docType: "proforma_invoice" })).toBe(
      "/proforma/edit/4"
    );
    expect(getEditRouteForDocument({ id: "5", docType: "purchase_invoice" })).toBe(
      "/purchases/edit/5"
    );
    expect(getEditRouteForDocument({ id: "6", docType: "sales_return" })).toBeNull();
  });

  it("navigates from Sales Register Edit button to Edit Sales Invoice and saves updates", async () => {
    renderRoutes("/sales");

    const editBtns = await screen.findAllByRole("button", { name: "Edit KE/26-27/304" });
    fireEvent.click(editBtns[0]);

    expect(await screen.findByText("Edit Sales Invoice")).toBeInTheDocument();
    expect(screen.getByText("Editing #KE/26-27/304")).toBeInTheDocument();

    // Party, shipping address, line items, and vehicle number hydrated cleanly
    expect(screen.getAllByText("M/S RIDDHI VRIDDHI & CO.").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Plot 9, SIDCUL Haridwar")).toBeInTheDocument();
    expect(screen.getByText("IRON LADDER 5 STEP")).toBeInTheDocument();

    const vehicleInput = screen.getByDisplayValue("UP16QT9830") as HTMLInputElement;
    fireEvent.change(vehicleInput, { target: { value: "UP16AB4321" } });

    const updateBtn = screen.getByRole("button", { name: /update invoice/i });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(spyUpdateDoc).toHaveBeenCalledTimes(1);
    });

    const [orgIdArg, docIdArg, payloadArg] = spyUpdateDoc.mock.calls[0];
    expect(orgIdArg).toBe("org-1");
    expect(docIdArg).toBe("doc-edit-1");
    expect(payloadArg.documentNumber).toBe("KE/26-27/304");
    expect(payloadArg.transportDetails?.vehicleNumber).toBe("UP16AB4321");
    expect(payloadArg.billingAddress).toBe("Plot 9, SIDCUL Haridwar");
  }, 15000);

  it("supports offline/local document update via documentsService", async () => {
    const actualMod = await vi.importActual<typeof import("@/services/documentsService")>(
      "@/services/documentsService"
    );
    const localDoc: BusinessDocument = {
      ...sampleDoc,
      id: "offline_test_1",
      documentNumber: "INV-LOCAL-1",
    };
    localStorage.setItem("himgiri_biller_docs_org-1", JSON.stringify([localDoc]));

    const updated = await actualMod.documentsService.updateDocument("org-1", "offline_test_1", {
      ...localDoc,
      grandTotal: 30000,
      balanceDue: 30000,
    });

    expect(updated.grandTotal).toBe(30000);
    const reloaded = await actualMod.documentsService.getDocumentById("org-1", "offline_test_1");
    expect(reloaded?.grandTotal).toBe(30000);
  });
});
