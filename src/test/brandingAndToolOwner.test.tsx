import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createBlankBrandingPreset,
  getBrandInitials,
  getContrastForegroundHsl,
  hexToHslTriplet,
  readActiveBrandSnapshot,
} from "@/config/brand";
import {
  canAssignOrgRole,
  canManageOrgUsers,
  canManageStoreOwners,
  getOrgRoleLabel,
} from "@/types/users";
import { BrandingStudio } from "@/components/settings/BrandingStudio";
import { BrandLogo } from "@/components/common/BrandLogo";
import { SalesInvoicePreview } from "@/components/invoices/SalesInvoicePreview";
import { DEFAULT_INVOICE_DESIGN, DEFAULT_INVOICE_QUICK_SETTINGS } from "@/hooks/useStoreSettings";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";
import { usersService } from "@/services/usersService";
import type { OrgRole } from "@/hooks/useOrganization";

const { state, mockSwitchOrg, mockRefreshOrgs, mockUpdateOrg } = vi.hoisted(() => ({
  state: {
    role: "tool_owner" as OrgRole,
    isToolOwner: true,
    orgId: "org-root-1",
    userId: "user-tool-owner",
    userEmail: "founder@platform.test",
  },
  mockSwitchOrg: vi.fn(),
  mockRefreshOrgs: vi.fn(),
  mockUpdateOrg: vi.fn(async (_id: string, patch: any) => ({
    id: "org-root-1",
    name: patch.name || "Updated Store",
    legal_name: patch.legal_name || "",
    address: patch.address || "",
    phone: patch.phone || "",
    email: patch.email || "",
    gstin: patch.gstin || "",
    pan: patch.pan || "",
    state: patch.state || "Maharashtra",
    state_code: patch.state_code || "27",
    invoice_prefix: patch.invoice_prefix || "INV",
    logo_url: patch.logo_url || "",
    tax_rate: 18,
    business_type: patch.business_type || "",
  })),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: state.userId,
      email: state.userEmail,
      user_metadata: { full_name: "Platform Founder" },
    },
    profile: {
      user_id: state.userId,
      full_name: "Platform Founder",
      email: state.userEmail,
      phone: "9999900001",
      company_name: "Himgiri Biller",
      gstin: "09HFHPB4839F1ZB",
      approval_status: "approved",
      step_rate: 0,
    },
  }),
}));

vi.mock("@/hooks/useOrganization", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useOrganization")>(
    "@/hooks/useOrganization"
  );
  return {
    ...actual,
    useOrganization: () => ({
      org: {
        id: state.orgId,
        name: "Himgiri Ladders",
        legal_name: "Kieshna Enterprise",
        address: "Plot No 236, Ecotech 3",
        phone: "+91 9599224945",
        email: "ops@himgiri.test",
        gstin: "09HFHPB4839F1ZB",
        pan: "HFHPB4839F",
        state: "Uttar Pradesh",
        state_code: "09",
        invoice_prefix: "INV",
        logo_url: "",
        tax_rate: 18,
        business_type: "Hardware",
        is_primary_seller: true,
      },
      orgId: state.orgId,
      organizations: [],
      userRole: state.role,
      isToolOwner: state.isToolOwner,
      isPrimarySeller: true,
      isAdminOrManager: ["tool_owner", "store_owner", "admin", "manager"].includes(state.role),
      loading: false,
      refresh: mockRefreshOrgs,
      switchOrganization: mockSwitchOrg,
      createOrganization: vi.fn(),
      updateOrganization: mockUpdateOrg,
    }),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: false,
  supabase: {
    functions: {
      invoke: vi.fn(),
    },
  },
  createEphemeralSupabaseClient: vi.fn(),
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Whole Branding From Scratch & Tool Owner Role", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    state.role = "tool_owner";
    state.isToolOwner = true;
    state.orgId = "org-root-1";
    state.userId = "user-tool-owner";
    state.userEmail = "founder@platform.test";
  });

  it("provides clean blank branding presets and color/contrast conversion helpers", () => {
    const blank = createBlankBrandingPreset("Apex Metals");
    expect(blank.store_name).toBe("Apex Metals");
    expect(blank.tagline).toBe("");
    expect(blank.monogram).toBe("AM");
    expect(blank.use_monogram_when_no_logo).toBe(true);
    expect(blank.show_badge).toBe(false);
    expect(blank.is_custom_scratch).toBe(true);

    expect(getBrandInitials("Sunrise Hardware Mart")).toBe("SH");
    expect(hexToHslTriplet("#2563eb")).toBe("221.2 83.2% 53.3%");
    expect(getContrastForegroundHsl("#ffffff")).toBe("222.2 47.4% 11.2%");
    expect(getContrastForegroundHsl("#111827")).toBe("0 0% 100%");
  });

  it("lets user wipe branding from scratch, customize name/colors/logo mode, save, and propagate to BrandLogo & invoices", async () => {
    renderWithQuery(
      <BrandingStudio
        orgId="org-root-1"
        org={{
          id: "org-root-1",
          name: "Himgiri Ladders",
          legal_name: "Kieshna Enterprise",
          address: "Plot 236",
          phone: "9599224945",
          email: "ops@himgiri.test",
          gstin: "09HFHPB4839F1ZB",
          pan: "HFHPB4839F",
          state: "Uttar Pradesh",
          state_code: "09",
          invoice_prefix: "INV",
          logo_url: "",
          tax_rate: 18,
          business_type: "Hardware",
        }}
        onUpdateOrganization={mockUpdateOrg}
        onOpenInvoiceCustomizer={vi.fn()}
      />
    );

    // Click Start From Scratch to strip Himgiri defaults cleanly
    fireEvent.click(screen.getByRole("button", { name: /start from scratch/i }));

    // Enter completely custom branding
    const brandNameInput = screen.getByPlaceholderText(/e\.g\. apex biller/i);
    fireEvent.change(brandNameInput, { target: { value: "Apex Suite" } });

    const monogramInput = screen.getByPlaceholderText(/e\.g\. ab/i);
    fireEvent.change(monogramInput, { target: { value: "AS" } });

    const taglineInput = screen.getByPlaceholderText(/your custom slogan/i);
    fireEvent.change(taglineInput, { target: { value: "Fast GST & Stock" } });

    // Switch to Tab 3 (Business, GST & Bank) and fill business store name
    const businessTab = screen.getByRole("tab", { name: /3\. business, gst & bank/i });
    fireEvent.mouseDown(businessTab, { button: 0 });
    fireEvent.click(businessTab);
    const storeDisplayInput = await screen.findByPlaceholderText(/shown on invoices & sidebar/i);
    fireEvent.change(storeDisplayInput, { target: { value: "Apex Industrial Co." } });

    // Save All Branding
    const saveButtons = screen.getAllByRole("button", { name: /save all branding/i });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(mockUpdateOrg).toHaveBeenCalledWith(
        "org-root-1",
        expect.objectContaining({ name: "Apex Industrial Co." })
      );
    });

    const snapshot = readActiveBrandSnapshot();
    expect(snapshot.store_name).toBe("Apex Suite");
    expect(snapshot.monogram).toBe("AS");
    expect(snapshot.use_monogram_when_no_logo).toBe(true);
    expect(snapshot.is_custom_scratch).toBe(true);

    // BrandLogo renders monogram "AS" and custom name without default Himgiri SVG img
    const logoView = render(<BrandLogo size="md" />);
    expect(within(logoView.container).getByText("AS")).toBeInTheDocument();
    expect(within(logoView.container).getByText("Apex Suite")).toBeInTheDocument();
    expect(logoView.container.querySelector("img")).toBeNull();

    // SalesInvoicePreview also renders monogram "AS" instead of default Himgiri logo
    const previewView = render(
      <SalesInvoicePreview
        invoiceNumber="INV-101"
        invoiceDate="2026-12-16"
        dueDate="2026-12-16"
        org={null}
        party={null}
        lines={[]}
        additionalCharges={[]}
        roundOff={0}
        grandTotal={0}
        totalTax={0}
        taxableTotal={0}
        amountReceived={0}
        paymentMode="Cash"
        notes=""
        terms=""
        design={DEFAULT_INVOICE_DESIGN}
        itemTableDetails={DEFAULT_INVOICE_QUICK_SETTINGS.itemTable}
      />
    );
    expect(within(previewView.container).getByText("AS")).toBeInTheDocument();
    expect(within(previewView.container).getByRole("heading", { name: "Apex Suite" })).toBeInTheDocument();
  });

  it("enforces Tool Owner permission hierarchy above Store Owner", () => {
    expect(canManageStoreOwners("tool_owner")).toBe(true);
    expect(canManageStoreOwners("store_owner")).toBe(false);
    expect(canManageStoreOwners("admin")).toBe(false);

    expect(canManageOrgUsers("tool_owner")).toBe(true);
    expect(canAssignOrgRole("tool_owner", "tool_owner")).toBe(true);
    expect(canAssignOrgRole("tool_owner", "store_owner")).toBe(true);
    expect(canAssignOrgRole("store_owner", "tool_owner")).toBe(false);
    expect(canAssignOrgRole("admin", "tool_owner")).toBe(false);

    expect(getOrgRoleLabel("tool_owner")).toBe("Tool Owner");
  });

  it("allows Tool Owner to create, list, suspend/activate, edit, and remove Store Owners via usersService", async () => {
    const created = await usersService.createStoreOwner(
      {
        mode: "new_store",
        storeName: "Metro Hardware Studio",
        storeGstin: "27AAACM1234F1Z5",
        ownerName: "Kavita Rao",
        ownerEmail: "kavita@metro.test",
        ownerPhone: "9820011223",
        ownerPassword: "password123",
      },
      { userId: state.userId, email: state.userEmail, role: "tool_owner" }
    );

    expect(created.storeOwner.storeName).toBe("Metro Hardware Studio");
    expect(created.storeOwner.role).toBe("store_owner");

    const dir = await usersService.listStoreOwners();
    expect(dir.stores.some((s) => s.name === "Metro Hardware Studio")).toBe(true);
    expect(dir.storeOwners.some((o) => o.email === "kavita@metro.test")).toBe(true);

    const updated = await usersService.updateStoreOwner(
      created.storeOwner.orgId,
      created.storeOwner.userId,
      { isActive: false, storeName: "Metro Hardware Pro" }
    );
    expect(updated.isActive).toBe(false);
    expect(updated.storeName).toBe("Metro Hardware Pro");

    await usersService.removeStoreOwner(created.storeOwner.orgId, created.storeOwner.userId);
    const afterRemove = await usersService.listStoreOwners();
    expect(afterRemove.storeOwners.some((o) => o.userId === created.storeOwner.userId)).toBe(false);
  });

  it("renders StoreOwnerManagementSection for Tool Owner and creates/manages Store Owners in UI", async () => {
    renderWithQuery(<StoreOwnerManagementSection />);

    expect(await screen.findByText(/no store owners created yet/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /create store & owner/i }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. bharat hardware hub/i), {
      target: { value: "Zenith Distributors" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. vikram malhotra/i), {
      target: { value: "Vikram Malhotra" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. vikram@bharathardware\.in/i), {
      target: { value: "vikram@zenith.test" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(/minimum 6 characters/i), {
      target: { value: "pass1234" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /create store owner/i }));

    await waitFor(() => {
      expect(screen.getByText("Vikram Malhotra")).toBeInTheDocument();
      expect(screen.getByText("Zenith Distributors")).toBeInTheDocument();
    });

    // Switch store
    fireEvent.click(screen.getByRole("button", { name: /switch store/i }));
    expect(mockSwitchOrg).toHaveBeenCalledTimes(1);

    // Suspend Store Owner
    fireEvent.click(screen.getByRole("button", { name: /suspend/i }));
    await waitFor(() => {
      expect(screen.getByText("Suspended")).toBeInTheDocument();
    });

    // Remove Store Owner
    fireEvent.click(screen.getByRole("button", { name: /remove store owner vikram malhotra/i }));
    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(screen.queryByText("Vikram Malhotra")).not.toBeInTheDocument();
    });
  }, 15000);
});
