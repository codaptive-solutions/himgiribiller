import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Parties from "@/pages/Parties";
import { CreateNewPartyModal } from "@/components/parties/CreateNewPartyModal";
import { CreateNewItemModal } from "@/components/items/CreateNewItemModal";
import CreateSalesInvoice from "@/pages/CreateSalesInvoice";
import { DEFAULT_INVOICE_QUICK_SETTINGS } from "@/hooks/useStoreSettings";
import { partyPricesService } from "@/services/partyPricesService";
import {
  recalculateLinesForCustomerStepRate,
  resolveProductUnitPrice,
} from "@/utils/stepPricing";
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
  custEnabled,
  custDisabled,
  ladderProd,
  generalProd,
  spyUpdateCustomer,
  spyListCustomers,
  spyListProducts,
  spySavePricesForParty,
  spySavePricesForProduct,
  spySaveDocument,
} = vi.hoisted(() => {
  const hOrg: OrgData = {
    id: "org-ci-1",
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
    business_type: "Wholesale Hardware & Ladders",
    is_primary_seller: true,
  };
  const c1: PartyRecord = {
    id: "cust-chamoli",
    org_id: "org-ci-1",
    party_type: "customer",
    name: "CHAMOLI TRADERS",
    phone: "9810011122",
    email: "chamoli@traders.in",
    address: "Chamoli",
    city: "Chamoli",
    state: "Uttarakhand",
    state_code: "05",
    pincode: "246424",
    gstin: "05BEVPC8026A2ZQ",
    pan: "BEVPC8026A",
    opening_balance: 0,
    balance_type: "receivable",
    step_rate: 500,
    litre_rate: 4.5,
    custom_inventory_enabled: true,
    is_active: true,
  };
  const c2: PartyRecord = {
    id: "cust-regular",
    org_id: "org-ci-1",
    party_type: "customer",
    name: "Standard Hardware",
    phone: "9810099988",
    email: "std@hardware.in",
    address: "Noida",
    city: "Noida",
    state: "Uttar Pradesh",
    state_code: "09",
    pincode: "201301",
    gstin: "",
    pan: "",
    opening_balance: 0,
    balance_type: "receivable",
    step_rate: 500,
    litre_rate: 0,
    custom_inventory_enabled: false,
    is_active: true,
  };
  const p1: ProductRecord = {
    id: "prod-shoe-1",
    org_id: "org-ci-1",
    name: "Back Foot Small Shoe - Orange",
    sku: "SHOE-SML-ORG",
    barcode: "",
    hsn_code: "76169990",
    category: "Components",
    item_kind: "general",
    material: "Rubber",
    unit: "PCS",
    purchase_price: 15,
    selling_price: 35,
    mrp: 45,
    gst_rate: 18,
    stock_quantity: 203,
    low_stock_alert: 10,
    is_active: true,
  };
  const p2: ProductRecord = {
    id: "prod-ladder-5",
    org_id: "org-ci-1",
    name: "Himgiri 5 Step Domestic Ladder",
    sku: "HL-5S",
    barcode: "",
    hsn_code: "76169990",
    category: "Step Ladders",
    item_kind: "finished",
    material: "Aluminium",
    steps: 5,
    unit: "PCS",
    purchase_price: 1500,
    selling_price: 3000,
    mrp: 3500,
    gst_rate: 18,
    stock_quantity: 12,
    low_stock_alert: 3,
    is_active: true,
  };

  return {
    orgState: { isPrimarySeller: true, org: hOrg },
    himgiriOrg: hOrg,
    custEnabled: c1,
    custDisabled: c2,
    ladderProd: p2,
    generalProd: p1,
    spyUpdateCustomer: vi.fn().mockImplementation(async (_orgId, id, patch) => ({
      ...(id === c1.id ? c1 : c2),
      ...patch,
    })),
    spyListCustomers: vi.fn().mockResolvedValue([c1, c2]),
    spyListProducts: vi.fn().mockResolvedValue([p1, p2]),
    spySavePricesForParty: vi.fn().mockResolvedValue(undefined),
    spySavePricesForProduct: vi.fn().mockResolvedValue(undefined),
    spySaveDocument: vi.fn().mockImplementation(async (doc) => ({
      ...doc,
      id: "saved-ci-doc-1",
    })),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {},
  isSupabaseConfigured: false,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "owner@himgiri.test" },
  }),
}));

vi.mock("@/hooks/useOrganization", () => ({
  useOrganization: () => ({
    org: orgState.org,
    orgId: orgState.org.id,
    organizations: [orgState.org],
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
      update: vi.fn().mockImplementation(async (_orgId, _id, patch) => ({
        ...generalProd,
        ...patch,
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
      peekNextNumber: vi.fn().mockResolvedValue("KE/002"),
      nextNumber: vi.fn().mockResolvedValue("KE/002"),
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

describe("Party Custom Inventory Toggle & Party-Wise Product Pricing", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    orgState.org = himgiriOrg;
    orgState.isPrimarySeller = true;
    spyListCustomers.mockResolvedValue([custEnabled, custDisabled]);
    spyListProducts.mockResolvedValue([generalProd, ladderProd]);
  });

  it("prioritizes party-wise custom price when custom inventory is enabled and falls back cleanly when disabled", () => {
    const customResolved = resolveProductUnitPrice({
      productId: ladderProd.id,
      productName: ladderProd.name,
      itemKind: "finished",
      steps: 5,
      fallbackRate: 3000,
      customerStepRate: 500,
      usePartyCustomPrices: true,
      partyProductPrices: { [ladderProd.id]: 2375 },
    });
    expect(customResolved.rate).toBe(2375);
    expect(customResolved.pricingMode).toBe("party_price");

    const disabledResolved = resolveProductUnitPrice({
      productId: ladderProd.id,
      productName: ladderProd.name,
      itemKind: "finished",
      steps: 5,
      fallbackRate: 3000,
      customerStepRate: 500,
      usePartyCustomPrices: false,
      partyProductPrices: { [ladderProd.id]: 2375 },
    });
    expect(disabledResolved.rate).toBe(2500);
    expect(disabledResolved.pricingMode).toBe("step_rate");

    const recalced = recalculateLinesForCustomerStepRate({
      lines: [
        {
          productId: generalProd.id,
          productName: generalProd.name,
          quantity: 10,
          rate: 35,
          discountPercent: 0,
          pricingMode: "manual",
        },
      ],
      products: [generalProd, ladderProd],
      customerStepRate: 500,
      applyVolumeTiers: true,
      usePartyCustomPrices: true,
      partyProductPrices: { [generalProd.id]: 28.5 },
    });
    expect(recalced.lines[0].rate).toBe(28.5);
    expect(recalced.lines[0].pricingMode).toBe("party_price");
  });

  it("shows Custom Inventory toggle button in Parties and toggles customer custom inventory status", async () => {
    renderWithProviders(<Parties />);

    expect(await screen.findByText("CHAMOLI TRADERS")).toBeInTheDocument();
    expect(screen.getByText("Standard Hardware")).toBeInTheDocument();

    const toggleButtons = screen.getAllByRole("button", { name: /custom inventory/i });
    expect(toggleButtons.length).toBe(2);
    expect(toggleButtons[0]).toHaveAttribute("aria-pressed", "true");
    expect(toggleButtons[1]).toHaveAttribute("aria-pressed", "false");

    // Toggle Standard Hardware ON
    fireEvent.click(toggleButtons[1]);
    await waitFor(() => {
      expect(spyUpdateCustomer).toHaveBeenCalledWith("org-ci-1", "cust-regular", {
        custom_inventory_enabled: true,
      });
    });

    // Manage Product Prices button appears for enabled parties
    expect(screen.getAllByRole("button", { name: /product prices/i })).toHaveLength(2);
  });

  it("allows toggling Custom Inventory and saving per-product prices inside Edit Party modal", async () => {
    const savePartySpy = vi.spyOn(partyPricesService, "savePricesForParty");
    renderWithProviders(
      <CreateNewPartyModal
        open={true}
        onOpenChange={vi.fn()}
        orgId="org-ci-1"
        partyToEdit={custDisabled}
      />
    );

    // Open Custom Inventory tab in Edit Party
    const tabBtns = await screen.findAllByRole("button", { name: /custom inventory/i });
    fireEvent.click(tabBtns[0]);

    const ciSwitch = await screen.findByRole("switch", { name: /toggle custom inventory/i });
    expect(ciSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(ciSwitch);

    const priceInput = await screen.findByLabelText(`Custom price for ${generalProd.name}`);
    fireEvent.change(priceInput, { target: { value: "29.5" } });

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(savePartySpy).toHaveBeenCalledWith("org-ci-1", custDisabled.id, [
        { product_id: generalProd.id, custom_price: 29.5 },
      ]);
    });
    savePartySpy.mockRestore();
  });

  it("manages party-wise custom prices per product inside Edit Item Party Wise Prices tab", async () => {
    await partyPricesService.savePricesForProduct("org-ci-1", generalProd.id, [
      { party_id: custEnabled.id, custom_price: 27 },
    ]);

    const saveProdSpy = vi.spyOn(partyPricesService, "savePricesForProduct");

    renderWithProviders(
      <CreateNewItemModal
        open={true}
        onOpenChange={vi.fn()}
        orgId="org-ci-1"
        itemToEdit={generalProd}
      />
    );

    const partyPricesTabs = await screen.findAllByRole("button", { name: /party wise prices/i });
    fireEvent.click(partyPricesTabs[0]);

    // Saved custom price for Custom-Inventory-enabled party loads immediately (no "save the item first" stub)
    expect(
      screen.queryByText(/please save the item first/i)
    ).not.toBeInTheDocument();
    const partyPriceInput = await screen.findByLabelText(`Party price for ${custEnabled.name}`);
    expect(partyPriceInput).toHaveValue(27);

    // Non-enabled party is hidden by default until "Show All Parties" is clicked
    expect(screen.queryByText(custDisabled.name)).not.toBeInTheDocument();

    fireEvent.change(partyPriceInput, { target: { value: "31" } });
    fireEvent.click(screen.getByRole("button", { name: /save item/i }));

    await waitFor(() => {
      expect(saveProdSpy).toHaveBeenCalledWith("org-ci-1", generalProd.id, [
        { party_id: custEnabled.id, custom_price: 31 },
      ]);
    });
    saveProdSpy.mockRestore();
  });

  it("applies saved party-wise custom price when creating an invoice for a Custom Inventory party", async () => {
    await partyPricesService.savePricesForParty("org-ci-1", custEnabled.id, [
      { product_id: generalProd.id, custom_price: 26 },
    ]);

    renderWithProviders(<CreateSalesInvoice mode="sales" />);

    fireEvent.click(await screen.findByRole("button", { name: /add party/i }));
    fireEvent.click(await screen.findByText("CHAMOLI TRADERS"));

    await waitFor(() => {
      expect(screen.getByText("Custom Inventory")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /add item/i }));
    const itemsDialog = await screen.findByRole("dialog");
    expect(within(itemsDialog).getByText("Party Price")).toBeInTheDocument();
    expect(within(itemsDialog).getByText("₹26.00")).toBeInTheDocument();

    const addButtons = within(itemsDialog).getAllByRole("button", { name: /^add$/i });
    fireEvent.click(addButtons[0]);
    fireEvent.click(within(itemsDialog).getByRole("button", { name: /add to bill/i }));

    await waitFor(() => {
      expect(screen.getByText("Party Price")).toBeInTheDocument();
    });
  }, 15000);
});
