import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  isHimgiriOrganization,
  isStoreLitreRateEnabled,
  isStoreStepRateEnabled,
  resolveStorePricingFeatures,
} from "@/config/brand";
import { usersService } from "@/services/usersService";
import { accessRequestsService } from "@/services/accessRequestsService";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";
import { CreateStoreOwnerModal } from "@/components/users/CreateStoreOwnerModal";
import { StoreAccessRequestsPanel } from "@/components/users/StoreAccessRequestsPanel";
import Parties from "@/pages/Parties";
import Items from "@/pages/Items";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import type { ProductRecord } from "@/services/productsService";
import {
  buildBulkExportData,
  parseBulkImportFile,
} from "@/utils/bulkImportExport";
import {
  recalculateLinesForCustomerStepRate,
  resolveProductUnitPrice,
} from "@/utils/stepPricing";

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
  woodzireOrg,
  sampleCustomer,
  sampleTankProduct,
  sampleLadderProduct,
  mockRefreshOrgs,
  mockSwitchOrg,
} = vi.hoisted(() => {
  const hOrg: OrgData = {
    id: "org-himgiri-toggle",
    name: "Himgiri Ladders",
    legal_name: "Kieshna Enterprise",
    gstin: "09HFHPB4839F1ZB",
    pan: "HFHPB4839F",
    phone: "9599224945",
    email: "ops@himgiri.test",
    address: "Greater Noida",
    city: "Greater Noida",
    state: "Uttar Pradesh",
    state_code: "09",
    pincode: "201306",
    invoice_prefix: "INV/",
    logo_url: "",
    tax_rate: 18,
    business_type: "Hardware",
    is_primary_seller: true,
    enable_step_rate: true,
    enable_litre_rate: true,
  };
  const wOrg: OrgData = {
    id: "org-woodzire-toggle",
    name: "Woodzire",
    legal_name: "Woodzire Pvt Ltd",
    gstin: "09BWPPB2005Q1Z9",
    pan: "BWPPB2005Q",
    phone: "9811111111",
    email: "owner@woodzire.test",
    address: "Noida",
    city: "Noida",
    state: "Uttar Pradesh",
    state_code: "09",
    pincode: "201301",
    invoice_prefix: "WZ/",
    logo_url: "",
    tax_rate: 18,
    business_type: "Furniture & Hardware",
    is_primary_seller: false,
    enable_step_rate: false,
    enable_litre_rate: false,
  };
  const cust: PartyRecord = {
    id: "cust-woodzire-1",
    org_id: wOrg.id,
    party_type: "customer",
    name: "Ganga Hardware Mart",
    phone: "9810012345",
    email: "ganga@mart.in",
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
    is_active: true,
  };
  const tankProd: ProductRecord = {
    id: "prod-tank-1000",
    org_id: wOrg.id,
    name: "1000L 3-Layer Tank",
    sku: "TNK-1000",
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
    stock_quantity: 10,
    low_stock_alert: 2,
    is_active: true,
  };
  const ladderProd: ProductRecord = {
    id: "prod-ladder-6",
    org_id: wOrg.id,
    name: "6 Step Ladder",
    sku: "LAD-6",
    barcode: "",
    hsn_code: "76169990",
    category: "Step Ladders",
    item_kind: "finished",
    material: "Aluminium",
    steps: 6,
    unit: "PCS",
    purchase_price: 2000,
    selling_price: 3400,
    mrp: 3999,
    gst_rate: 18,
    stock_quantity: 15,
    low_stock_alert: 3,
    is_active: true,
  };

  return {
    orgState: {
      org: wOrg as OrgData,
      isPrimarySeller: false,
      userRole: "tool_owner" as const,
      isToolOwner: true,
    },
    himgiriOrg: hOrg,
    woodzireOrg: wOrg,
    sampleCustomer: cust,
    sampleTankProduct: tankProd,
    sampleLadderProduct: ladderProd,
    mockRefreshOrgs: vi.fn().mockResolvedValue(undefined),
    mockSwitchOrg: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "tool-owner-1", email: "admin@credsmart.online" },
    profile: { full_name: "Tool Admin", approval_status: "approved", step_rate: 0 },
  }),
}));

vi.mock("@/hooks/useOrganization", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useOrganization")>(
    "@/hooks/useOrganization"
  );
  return {
    ...actual,
    useOrganization: () => ({
      org: orgState.org,
      orgId: orgState.org.id,
      organizations: [himgiriOrg, orgState.org],
      userRole: orgState.userRole,
      isToolOwner: orgState.isToolOwner,
      isPrimarySeller: orgState.isPrimarySeller,
      isStepRateEnabled: isStoreStepRateEnabled(orgState.org),
      isLitreRateEnabled: isStoreLitreRateEnabled(orgState.org),
      isAdminOrManager: true,
      loading: false,
      refresh: mockRefreshOrgs,
      switchOrganization: mockSwitchOrg,
      createOrganization: vi.fn(),
      updateOrganization: vi.fn(),
    }),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: false,
  supabase: {
    functions: { invoke: vi.fn() },
    rpc: vi.fn(),
    from: vi.fn(),
  },
  createEphemeralSupabaseClient: vi.fn(),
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

vi.mock("@/hooks/useStoreSettings", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useStoreSettings")>(
    "@/hooks/useStoreSettings"
  );
  return {
    ...actual,
    useInvoiceQuickSettings: () => ({ data: actual.DEFAULT_INVOICE_QUICK_SETTINGS }),
    useUpdateInvoiceQuickSettings: () => ({ mutateAsync: vi.fn(), isPending: false }),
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
      listCustomers: vi.fn().mockResolvedValue([sampleCustomer]),
      listSuppliers: vi.fn().mockResolvedValue([]),
      updateCustomer: vi.fn().mockImplementation(async (_orgId, _id, patch) => ({
        ...sampleCustomer,
        ...patch,
      })),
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
      list: vi.fn().mockResolvedValue([sampleLadderProduct, sampleTankProduct]),
    },
  };
});

describe("Tool Admin Store Pricing Feature Toggles (Per-Step & Per-Litre Rate)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    orgState.org = { ...woodzireOrg };
    orgState.isPrimarySeller = false;
    orgState.userRole = "tool_owner";
    orgState.isToolOwner = true;
  });

  it("resolves defaults safely and lets Tool Admin switches override Himgiri/non-Himgiri stores", () => {
    expect(isHimgiriOrganization(woodzireOrg)).toBe(false);
    expect(isStoreStepRateEnabled(woodzireOrg)).toBe(false);
    expect(isStoreLitreRateEnabled(woodzireOrg)).toBe(false);

    expect(isStoreStepRateEnabled({ ...woodzireOrg, enable_step_rate: true })).toBe(true);
    expect(isStoreLitreRateEnabled({ ...woodzireOrg, enable_litre_rate: true })).toBe(true);

    // Explicit false disables even for primary seller when Tool Admin turns toggle OFF
    expect(isStoreStepRateEnabled({ ...himgiriOrg, enable_step_rate: false })).toBe(false);
    expect(isStoreLitreRateEnabled({ ...himgiriOrg, enable_litre_rate: false })).toBe(false);

    // Fallback helper keeps backward compatibility when mocked org lacks explicit flags
    expect(
      resolveStorePricingFeatures({
        org: { ...himgiriOrg, enable_step_rate: undefined, enable_litre_rate: undefined },
        isPrimarySeller: true,
      })
    ).toEqual({ isStepRateEnabled: true, isLitreRateEnabled: true });
    expect(resolveStorePricingFeatures({ org: null, isPrimarySeller: true })).toEqual({
      isStepRateEnabled: true,
      isLitreRateEnabled: true,
    });
  });

  it("renders Tool Admin Step Rate & Litre Rate directory switches and persists toggles for other stores", async () => {
    await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Woodzire",
      brandSlug: "woodzire",
      ownerName: "Meera Nair",
      ownerEmail: "meera@woodzire.test",
      ownerPassword: "password123",
      enableStepRate: false,
      enableLitreRate: false,
    });

    render(
      <MemoryRouter>
        <StoreOwnerManagementSection />
      </MemoryRouter>
    );

    const stepSwitch = await screen.findByRole("switch", {
      name: /per-step rate for woodzire/i,
    });
    const litreSwitch = screen.getByRole("switch", {
      name: /per-litre rate for woodzire/i,
    });

    expect(stepSwitch).toHaveAttribute("aria-checked", "false");
    expect(litreSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Step Rate: OFF")).toBeInTheDocument();
    expect(screen.getByText("Litre Rate: OFF")).toBeInTheDocument();

    // Tool Admin turns Per-Step Rate ON for Woodzire
    fireEvent.click(stepSwitch);
    await waitFor(() => {
      expect(screen.getByText("Step Rate: ON")).toBeInTheDocument();
    });

    // Tool Admin turns Per-Litre Rate ON for Woodzire
    fireEvent.click(
      screen.getByRole("switch", {
        name: /per-litre rate for woodzire/i,
      })
    );
    await waitFor(() => {
      expect(screen.getByText("Litre Rate: ON")).toBeInTheDocument();
    });

    const refreshed = await usersService.listStoreOwners();
    const woodzireRec = refreshed.storeOwners.find((o) => o.storeName === "Woodzire");
    expect(woodzireRec?.storeEnableStepRate).toBe(true);
    expect(woodzireRec?.storeEnableLitreRate).toBe(true);
  });

  it("lets Tool Admin configure Step Rate & Litre Rate in Create/Edit Store Owner & Approve Access Request modals", async () => {
    const onSaved = vi.fn();
    const createView = render(
      <CreateStoreOwnerModal
        open={true}
        onOpenChange={vi.fn()}
        stores={[]}
        onSaved={onSaved}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/bharat hardware/i), {
      target: { value: "Summit Industrial" },
    });
    fireEvent.change(screen.getByPlaceholderText(/vikram malhotra/i), {
      target: { value: "Arjun Verma" },
    });
    fireEvent.change(screen.getByPlaceholderText(/vikram@bharathardware\.in/i), {
      target: { value: "arjun@summit.test" },
    });
    fireEvent.change(screen.getByPlaceholderText(/minimum 6 characters/i), {
      target: { value: "secret123" },
    });

    fireEvent.click(screen.getByRole("switch", { name: /enable per-step rate/i }));
    fireEvent.click(screen.getByRole("switch", { name: /enable per-litre rate/i }));
    fireEvent.click(screen.getByRole("button", { name: /create store owner/i }));

    await waitFor(async () => {
      const directory = await usersService.listStoreOwners();
      const created = directory.storeOwners.find((s) => s.storeName === "Summit Industrial");
      expect(created?.storeEnableStepRate).toBe(true);
      expect(created?.storeEnableLitreRate).toBe(true);
    });
    createView.unmount();

    // Also verify Store Access Requests approval modal carries both switches
    await accessRequestsService.submitRequest({
      ownerName: "Kavita Rao",
      ownerEmail: "kavita@deccan.test",
      businessName: "Deccan Supplies",
      gstin: "27ABCDE1234F1Z2",
    });

    render(
      <MemoryRouter>
        <StoreAccessRequestsPanel />
      </MemoryRouter>
    );

    const approveBtn = await screen.findByRole("button", { name: /approve & provision/i });
    fireEvent.click(approveBtn);

    const dialog = await screen.findByRole("dialog");
    const reqStepSwitch = within(dialog).getByRole("switch", {
      name: /enable per-step rate for requested store/i,
    });
    const reqLitreSwitch = within(dialog).getByRole("switch", {
      name: /enable per-litre rate for requested store/i,
    });
    fireEvent.click(reqStepSwitch);
    fireEvent.click(reqLitreSwitch);

    fireEvent.click(within(dialog).getByRole("button", { name: /approve & create store/i }));

    await waitFor(async () => {
      const directory = await usersService.listStoreOwners();
      const approved = directory.storeOwners.find((s) => s.storeName === "Deccan Supplies");
      expect(approved?.storeEnableStepRate).toBe(true);
      expect(approved?.storeEnableLitreRate).toBe(true);
    });
  });

  it("shows or hides Set Step Rate, Set Litre Rate, and Water Tank catalog UI for non-Himgiri stores based on toggles", async () => {
    // 1. Both OFF on non-Himgiri store -> neither Step Rate nor Litre Rate/Tanks controls visible
    orgState.isPrimarySeller = false;
    orgState.org = { ...woodzireOrg, enable_step_rate: false, enable_litre_rate: false };
    const view1 = render(
      <MemoryRouter>
        <Parties />
      </MemoryRouter>
    );
    expect(await screen.findByText("Ganga Hardware Mart")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /step rate/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /litre rate/i })).not.toBeInTheDocument();
    view1.unmount();

    // 2. Tool Admin turns both ON for non-Himgiri store -> both rate buttons & Water Tank UI appear even though isPrimarySeller is false!
    orgState.org = { ...woodzireOrg, enable_step_rate: true, enable_litre_rate: true };
    const view2 = render(
      <MemoryRouter>
        <Parties />
      </MemoryRouter>
    );
    expect(await screen.findByRole("button", { name: /edit step rate/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit litre rate/i })).toBeInTheDocument();
    view2.unmount();

    const itemsView = render(
      <MemoryRouter>
        <Items />
      </MemoryRouter>
    );
    expect(await screen.findByRole("button", { name: /add water tank/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /tanks \(/i })).toBeInTheDocument();
    itemsView.unmount();
  });

  it("gates pricing calculations and bulk import/export columns by enableStepRate and enableLitreRate", () => {
    // Step rate OFF + Litre rate ON
    const ladderOffResult = resolveProductUnitPrice({
      productId: sampleLadderProduct.id,
      productName: sampleLadderProduct.name,
      steps: 6,
      fallbackRate: 3400,
      customerStepRate: 500,
      isStepRateEnabled: false,
      isLitreRateEnabled: true,
    });
    expect(ladderOffResult.pricingMode).toBe("manual");
    expect(ladderOffResult.rate).toBe(3400);

    const tankOnResult = resolveProductUnitPrice({
      productId: sampleTankProduct.id,
      productName: sampleTankProduct.name,
      itemKind: "tank",
      litres: 1000,
      fallbackRate: 5500,
      customerLitreRate: 4.5,
      isStepRateEnabled: false,
      isLitreRateEnabled: true,
    });
    expect(tankOnResult.pricingMode).toBe("litre_rate");
    expect(tankOnResult.rate).toBe(4500);

    // Line recalculation respects independent toggles
    const recalc = recalculateLinesForCustomerStepRate({
      lines: [
        {
          productId: sampleLadderProduct.id,
          productName: sampleLadderProduct.name,
          quantity: 10,
          rate: 3000,
          discountPercent: 0,
          pricingMode: "step_rate",
          stepRate: 500,
        },
        {
          productId: sampleTankProduct.id,
          productName: sampleTankProduct.name,
          quantity: 1,
          rate: 5500,
          discountPercent: 0,
          pricingMode: "manual",
        },
      ],
      products: [sampleLadderProduct, sampleTankProduct],
      customerStepRate: 500,
      customerLitreRate: 4.5,
      applyVolumeTiers: true,
      isStepRateEnabled: false,
      isLitreRateEnabled: true,
    });
    expect(recalc.lines[0].pricingMode).toBe("manual");
    expect(recalc.lines[0].rate).toBe(3400);
    expect(recalc.lines[1].pricingMode).toBe("litre_rate");
    expect(recalc.lines[1].rate).toBe(4500);

    // Bulk export & import obey enableStepRate and enableLitreRate
    const exported = buildBulkExportData(
      "parties",
      { customers: [sampleCustomer], suppliers: [] },
      { enableStepRate: false, enableLitreRate: true }
    );
    const exportedRow = exported.sheets[0].rows[0];
    expect(exportedRow.Step_Rate).toBeUndefined();
    expect(exportedRow.Litre_Rate).toBe(4.5);

    const parsedJson = parseBulkImportFile(
      "parties",
      {
        fileName: "parties.json",
        text: JSON.stringify([{ name: "Test Buyer", step_rate: 480, litre_rate: 4.75 }]),
      },
      { enableStepRate: false, enableLitreRate: true }
    );
    expect(parsedJson.parties[0].data.step_rate).toBeUndefined();
    expect(parsedJson.parties[0].data.litre_rate).toBe(4.75);
  });
});
