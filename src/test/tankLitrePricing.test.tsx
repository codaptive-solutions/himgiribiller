import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Parties from "@/pages/Parties";
import CustomerLedger from "@/pages/CustomerLedger";
import Items from "@/pages/Items";
import CreateSalesInvoice from "@/pages/CreateSalesInvoice";
import { SalesInvoicePreview } from "@/components/invoices/SalesInvoicePreview";
import { DEFAULT_INVOICE_QUICK_SETTINGS } from "@/hooks/useStoreSettings";
import {
  buildBulkExportData,
  parseBulkImportFile,
  type BulkWorkspaceDataset,
} from "@/utils/bulkImportExport";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import type { ProductRecord } from "@/services/productsService";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const {
  orgState,
  himgiriOrg,
  otherOrg,
  sampleCustomer,
  sampleTankProduct,
  spyUpdateCustomer,
  spySaveDocument,
  spyListCustomers,
  spyListProducts,
} = vi.hoisted(() => {
  const hOrg: OrgData = {
    id: "org-himgiri-1",
    name: "Himgiri Ladders",
    legal_name: "KIESHNA ENTERPRISES",
    gstin: "09HFHPB4839F1ZB",
    pan: "HFHPB4839F",
    phone: "9599224945",
    email: "sales@himgiri.test",
    address: "Ecotech 3, Greater Noida",
    city: "Greater Noida",
    state: "Uttar Pradesh",
    state_code: "09",
    pincode: "201306",
    invoice_prefix: "KE/",
    logo_url: "",
    tax_rate: 18,
    business_type: "Wholesale Hardware, Ladders & Tanks",
    is_primary_seller: true,
  };
  const oOrg: OrgData = {
    id: "org-other-1",
    name: "Apex Hardware",
    legal_name: "Apex Hardware Pvt Ltd",
    gstin: "27AAACA1111A1Z5",
    pan: "AAACA1111A",
    phone: "9811111111",
    email: "apex@test.in",
    address: "Pune",
    city: "Pune",
    state: "Maharashtra",
    state_code: "27",
    pincode: "411001",
    invoice_prefix: "APX/",
    logo_url: "",
    tax_rate: 18,
    business_type: "Hardware",
    is_primary_seller: false,
  };
  const cust: PartyRecord = {
    id: "cust-tank-1",
    org_id: "org-himgiri-1",
    party_type: "customer",
    name: "Ganga Plumbing Traders",
    phone: "9810012345",
    email: "ganga@traders.in",
    address: "Haridwar Road",
    city: "Haridwar",
    state: "Uttarakhand",
    state_code: "05",
    pincode: "249401",
    gstin: "05ABCDE1234F1Z5",
    pan: "ABCDE1234F",
    opening_balance: 0,
    balance_type: "receivable",
    step_rate: 500,
    litre_rate: 4.5,
    litre_rate_source: "manual",
    is_active: true,
  };
  const tankProd: ProductRecord = {
    id: "prod-tank-1000",
    org_id: "org-himgiri-1",
    name: "Himgiri 1000L 3-Layer Water Tank",
    sku: "HT-3L-1000",
    barcode: "",
    hsn_code: "39251000",
    category: "Water Tanks",
    item_kind: "tank",
    material: "HDPE",
    litres: 1000,
    unit: "PCS",
    purchase_price: 3200,
    selling_price: 5500,
    mrp: 6999,
    gst_rate: 18,
    stock_quantity: 25,
    low_stock_alert: 5,
    is_active: true,
  };

  return {
    orgState: { isPrimarySeller: true, org: hOrg },
    himgiriOrg: hOrg,
    otherOrg: oOrg,
    sampleCustomer: cust,
    sampleTankProduct: tankProd,
    spyUpdateCustomer: vi.fn().mockImplementation(async (_orgId, _id, patch) => ({
      ...cust,
      ...patch,
    })),
    spySaveDocument: vi.fn().mockImplementation(async (doc) => ({
      ...doc,
      id: "saved-tank-doc-1",
    })),
    spyListCustomers: vi.fn().mockResolvedValue([cust]),
    spyListProducts: vi.fn().mockResolvedValue([tankProd]),
  };
});

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "owner@himgiri.test" },
  }),
}));

vi.mock("@/hooks/useOrganization", () => ({
  useOrganization: () => ({
    org: orgState.org,
    orgId: orgState.org.id,
    isPrimarySeller: orgState.isPrimarySeller,
    isAdminOrManager: true,
    isToolOwner: false,
    userRole: "store_owner",
  }),
}));

vi.mock("@/hooks/useStockflowInventorySync", () => ({
  useStockflowInventorySync: () => ({
    syncing: false,
    lastSyncedAt: null,
    isRealtimeConnected: false,
    canSyncStockflow: false,
    syncNow: vi.fn(),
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
      listCustomers: spyListCustomers,
      listSuppliers: vi.fn().mockResolvedValue([]),
      listTransactions: vi.fn().mockResolvedValue([]),
      updateCustomer: spyUpdateCustomer,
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
      list: spyListProducts,
      create: vi.fn().mockImplementation(async (orgId, input) => ({
        ...sampleTankProduct,
        ...input,
        id: "created-tank-1",
        org_id: orgId,
      })),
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
      peekNextNumber: vi.fn().mockResolvedValue("KE/001"),
      nextNumber: vi.fn().mockResolvedValue("KE/001"),
      saveDocument: spySaveDocument,
    },
  };
});

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Himgiri-Only Tank Per-Litre Pricing", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    orgState.isPrimarySeller = true;
    orgState.org = himgiriOrg;
    spyListCustomers.mockResolvedValue([sampleCustomer]);
    spyListProducts.mockResolvedValue([sampleTankProduct]);
  });

  it("lets Himgiri Store edit customer per-litre tank rates in Parties while hiding them for non-Himgiri stores", async () => {
    const view = renderWithProviders(<Parties />);

    expect(await screen.findByText(/₹4\.50\/L/)).toBeInTheDocument();
    const editLitreBtn = screen.getByRole("button", { name: /edit litre rate/i });
    fireEvent.click(editLitreBtn);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Per-Litre Rate \(Tanks\)/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/1000L Tank:/i)).toBeInTheDocument();

    // Quick-pick preset sets rate in one click
    fireEvent.click(within(dialog).getByRole("button", { name: /^₹5$/i }));
    expect(within(dialog).getByText(/1000L Tank: ₹5,000/)).toBeInTheDocument();

    const rateInput = within(dialog).getByPlaceholderText("e.g. 4.50");
    fireEvent.change(rateInput, { target: { value: "5.25" } });
    expect(within(dialog).getByText(/1000L Tank: ₹5,250/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /save litre rate/i }));
    await waitFor(() => {
      expect(spyUpdateCustomer).toHaveBeenCalledWith("org-himgiri-1", "cust-tank-1", {
        litre_rate: 5.25,
        litre_rate_source: "manual",
      });
    });

    view.unmount();

    // Non-Himgiri store must NOT see tank per-litre badges or Set/Edit Litre Rate actions
    // even when Tool Admin enabled Per-Step Rate
    orgState.isPrimarySeller = false;
    orgState.org = { ...otherOrg, enable_step_rate: true };
    renderWithProviders(<Parties />);

    expect(await screen.findByText("Ganga Plumbing Traders")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /litre rate/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/\/L\b/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit step rate/i })).toBeInTheDocument();
  }, 15000);

  it("shows Set/Edit Litre Rate alongside Set/Edit Step Rate for unset customers in Parties and CustomerLedger for Himgiri only", async () => {
    spyListCustomers.mockResolvedValueOnce([
      { ...sampleCustomer, step_rate: 0, litre_rate: 0 },
    ]);
    const unsetView = renderWithProviders(<Parties />);
    expect(await screen.findByRole("button", { name: /^set step rate$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^set litre rate$/i })).toBeInTheDocument();
    unsetView.unmount();

    const qcLedger = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ledgerView = render(
      <QueryClientProvider client={qcLedger}>
        <MemoryRouter initialEntries={["/parties/customer/cust-tank-1"]}>
          <Routes>
            <Route path="/parties/:partyType/:partyId" element={<CustomerLedger />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByRole("button", { name: /edit step rate/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit litre rate/i })).toBeInTheDocument();
    ledgerView.unmount();
  }, 15000);

  it("exposes Tanks catalog tab and quick tank setup presets only for Himgiri Store in Items", async () => {
    const view = renderWithProviders(<Items />);
    expect(await screen.findByRole("tab", { name: /Tanks \(1\)/i })).toBeInTheDocument();
    expect(screen.getAllByText("1000 L").length).toBeGreaterThanOrEqual(1);

    // Quick Add Water Tank button opens item modal pre-set to Water Tank with 1-click capacity chips
    fireEvent.click(screen.getByRole("button", { name: /add water tank/i }));
    const tankModal = await screen.findByRole("dialog");
    fireEvent.click(within(tankModal).getByRole("button", { name: /^1500L$/i }));
    expect(within(tankModal).getByDisplayValue("Himgiri 1500L Water Tank")).toBeInTheDocument();
    expect(within(tankModal).getByDisplayValue("1500")).toBeInTheDocument();
    view.unmount();

    orgState.isPrimarySeller = false;
    orgState.org = otherOrg;
    renderWithProviders(<Items />);
    expect((await screen.findAllByText("Himgiri 1000L 3-Layer Water Tank")).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole("tab", { name: /Tanks/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add water tank/i })).not.toBeInTheDocument();
  });

  it("auto-computes tank per-litre price on CreateSalesInvoice for Himgiri Store and blocks it for other stores", async () => {
    const view = renderWithProviders(<CreateSalesInvoice mode="sales" />);

    fireEvent.click(await screen.findByRole("button", { name: /add party/i }));
    fireEvent.click(await screen.findByText("Ganga Plumbing Traders"));

    await waitFor(() => {
      expect(screen.getByText(/₹4\.50\/L/)).toBeInTheDocument();
    });

    // Open Add Items modal and add the 1000L tank
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));
    const itemsDialog = await screen.findByRole("dialog");
    expect(within(itemsDialog).getByRole("button", { name: "Tanks" })).toBeInTheDocument();
    expect(within(itemsDialog).getByText("Litre Rate")).toBeInTheDocument();
    expect(within(itemsDialog).getByText("₹4,500.00")).toBeInTheDocument();

    fireEvent.click(within(itemsDialog).getByRole("button", { name: /add$/i }));
    fireEvent.click(within(itemsDialog).getByRole("button", { name: /add to bill/i }));

    await waitFor(() => {
      expect(screen.getByText("1000L×₹4.5/L")).toBeInTheDocument();
    });

    // Override Tank ₹/Litre to 5.00 directly on the invoice
    const litreOverrideInput = screen.getByDisplayValue("4.5");
    fireEvent.change(litreOverrideInput, { target: { value: "5" } });

    await waitFor(() => {
      expect(screen.getByText("1000L×₹5/L")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(spySaveDocument).toHaveBeenCalledTimes(1);
    });
    const savedPayload = spySaveDocument.mock.calls[0][0];
    expect(savedPayload.items[0].litres).toBe(1000);
    expect(savedPayload.items[0].litreRate).toBe(5);
    expect(savedPayload.items[0].pricingMode).toBe("litre_rate");
    expect(savedPayload.items[0].rate).toBe(5000);

    view.unmount();

    // Verify non-Himgiri store uses catalog selling_price (5500), never litre_rate
    orgState.isPrimarySeller = false;
    orgState.org = otherOrg;
    renderWithProviders(<CreateSalesInvoice mode="sales" />);
    fireEvent.click(await screen.findByRole("button", { name: /add party/i }));
    fireEvent.click(await screen.findByText("Ganga Plumbing Traders"));

    expect(screen.queryByText(/Tank ₹\/Litre:/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));
    const otherDialog = await screen.findByRole("dialog");
    expect(within(otherDialog).queryByRole("button", { name: "Tanks" })).not.toBeInTheDocument();
    expect(within(otherDialog).queryByText("Litre Rate")).not.toBeInTheDocument();
    expect(within(otherDialog).getByText("₹5,500.00")).toBeInTheDocument();
  }, 15000);

  it("renders tank LTR sub-units and per-LTR rate on SalesInvoicePreview for Himgiri only", () => {
    const view = render(
      <SalesInvoicePreview
        mode="sales"
        org={himgiriOrg}
        invoiceNumber="KE/001"
        invoiceDate="2026-12-17"
        placeOfSupply="05-Uttarakhand"
        party={sampleCustomer}
        lines={[
          {
            id: "l-tank",
            productName: "HIMGIRI 1000L WATER TANK",
            hsn: "39251000",
            quantity: 5,
            unit: "PCS",
            rate: 4500,
            discountPercent: 0,
            taxRate: 18,
            taxableAmount: 22500,
            igstAmount: 4050,
            lineTotal: 26550,
            litres: 1000,
            litreRate: 4.5,
          },
        ]}
        subtotal={22500}
        taxableTotal={22500}
        cgstTotal={0}
        sgstTotal={0}
        igstTotal={4050}
        taxTotal={4050}
        isInterState={true}
        additionalCharges={[]}
        additionalChargesBase={0}
        additionalChargesTax={0}
        discountAmount={0}
        roundOff={0}
        grandTotal={26550}
        amountReceived={0}
        balanceAmount={26550}
        showNotes={false}
        notes=""
        showTerms={false}
        terms=""
        bankAccount={null}
        qrCodeDataUrl={null}
        qrVpa={null}
        signatureDataUrl={null}
      />
    );

    expect(screen.getByText("5,000 LTR")).toBeInTheDocument();
    expect(screen.getByText("₹4.50/LTR")).toBeInTheDocument();
    view.unmount();
  });

  it("exports and imports tank Litres and Litre_Rate only for Himgiri Store in bulk operations", () => {
    const dataset: BulkWorkspaceDataset = {
      orgName: "Himgiri Ladders",
      sellerGstin: "09HFHPB4839F1ZB",
      products: [sampleTankProduct],
      customers: [sampleCustomer],
      suppliers: [],
    };

    const himgiriProdExport = buildBulkExportData("products", dataset, { isHimgiri: true });
    expect(himgiriProdExport.sheets[0].rows[0].Litres).toBe(1000);
    const himgiriPartyExport = buildBulkExportData("parties", dataset, { isHimgiri: true });
    expect(himgiriPartyExport.sheets[0].rows[0].Litre_Rate).toBe(4.5);

    const otherProdExport = buildBulkExportData("products", dataset, { isHimgiri: false });
    expect("Litres" in otherProdExport.sheets[0].rows[0]).toBe(false);
    const otherPartyExport = buildBulkExportData("parties", dataset, { isHimgiri: false });
    expect("Litre_Rate" in otherPartyExport.sheets[0].rows[0]).toBe(false);

    const partyCsv = [
      "Party_Type,Name,Phone,GSTIN,Step_Rate,Litre_Rate",
      "customer,Tank Dealer,9811122233,09ABCDE1234F1Z5,500,4.75",
    ].join("\n");

    const parsedHimgiri = parseBulkImportFile(
      "parties",
      { fileName: "parties.csv", text: partyCsv },
      { isHimgiri: true }
    );
    expect(parsedHimgiri.parties[0].data.litre_rate).toBe(4.75);

    const parsedOther = parseBulkImportFile(
      "parties",
      { fileName: "parties.csv", text: partyCsv },
      { isHimgiri: false }
    );
    expect(parsedOther.parties[0].data.litre_rate).toBeUndefined();
  });
});
