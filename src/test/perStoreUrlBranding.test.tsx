import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import {
  buildStorePortalUrl,
  extractStoreTargetFromLocation,
  normalizeCustomDomain,
  resolvePublicStoreBranding,
  slugifyBrandSlug,
} from "@/utils/storeBrandUrl";
import { isHimgiriOrganization } from "@/config/brand";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { usersService } from "@/services/usersService";
import Auth from "@/pages/Auth";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const mockSignIn = vi.fn(async () => ({ error: null }));
const mockSignUpWithInviteKey = vi.fn(async () => ({ error: null }));
const mockSwitchOrganization = vi.fn();

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    profile: null,
    isConfigured: false,
    signIn: mockSignIn,
    signUpWithInviteKey: mockSignUpWithInviteKey,
  }),
}));

vi.mock("@/hooks/useOrganization", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useOrganization")>(
    "@/hooks/useOrganization"
  );
  return {
    ...actual,
    useOrganization: () => ({
      org: null,
      orgId: null,
      organizations: [],
      userRole: "tool_owner",
      isToolOwner: true,
      isPrimarySeller: false,
      isAdminOrManager: true,
      loading: false,
      refresh: vi.fn(),
      switchOrganization: mockSwitchOrganization,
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
  },
  createEphemeralSupabaseClient: vi.fn(),
}));

describe("Per-Store Custom Branding With Different URLs", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it("parses and builds path slugs, domains, and URL portal targets accurately", () => {
    expect(slugifyBrandSlug("Bharat Hardware & Tools")).toBe("bharat-hardware-tools");
    expect(normalizeCustomDomain("HTTPS://Billing.AcmeHub.IN/auth?x=1")).toBe("billing.acmehub.in");

    expect(
      buildStorePortalUrl({
        brandSlug: "bharat-hardware",
        customDomain: "",
        origin: "https://erp.mytool.in",
      })
    ).toBe("https://erp.mytool.in/s/bharat-hardware");

    expect(
      buildStorePortalUrl({
        brandSlug: "bharat-hardware",
        customDomain: "billing.bharathardware.com",
        origin: "https://erp.mytool.in",
      })
    ).toBe("https://billing.bharathardware.com");

    expect(
      extractStoreTargetFromLocation({
        pathname: "/s/sunrise-electricals/auth",
        search: "",
        hostname: "localhost",
      })
    ).toEqual({ slug: "sunrise-electricals" });

    expect(
      extractStoreTargetFromLocation({
        pathname: "/auth",
        search: "?store=metro-steel",
        hostname: "127.0.0.1",
      })
    ).toEqual({ slug: "metro-steel" });

    expect(
      extractStoreTargetFromLocation({
        pathname: "/auth",
        search: "",
        hostname: "www.portal.metrosteel.in",
      })
    ).toEqual({ domain: "portal.metrosteel.in" });
  });

  it("keeps custom branding & theme strictly isolated per Store Owner URL with zero cross-store bleed", async () => {
    const storeA = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Alpha Traders",
      brandSlug: "alpha-traders",
      ownerName: "Asha Mehta",
      ownerEmail: "asha@alpha.test",
      ownerPassword: "password123",
    });

    const storeB = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Beta Motors",
      brandSlug: "beta-motors",
      customDomain: "billing.betamotors.in",
      ownerName: "Rohan Das",
      ownerEmail: "rohan@beta.test",
      ownerPassword: "password123",
    });

    // Store unique branding & theme for Alpha vs Beta
    localStorage.setItem(
      `himgiri_biller_setting_${storeA.storeOwner.orgId}_branding`,
      JSON.stringify({
        store_name: "Alpha Cloud ERP",
        tagline: "Precision Industrial",
        monogram: "AC",
        use_monogram_when_no_logo: true,
        show_badge: true,
        show_tagline: true,
        auth_heading: "Alpha Portal Login",
        is_custom_scratch: true,
      })
    );
    localStorage.setItem(
      `himgiri_biller_setting_${storeA.storeOwner.orgId}_theme`,
      JSON.stringify({ color_scheme: "custom", custom_primary_hex: "#2563eb", radius: 0.5 })
    );

    localStorage.setItem(
      `himgiri_biller_setting_${storeB.storeOwner.orgId}_branding`,
      JSON.stringify({
        store_name: "Beta Auto Billing",
        tagline: "Speed & Spares",
        monogram: "BA",
        use_monogram_when_no_logo: true,
        show_badge: true,
        show_tagline: true,
        auth_heading: "Beta Motors Sign In",
        is_custom_scratch: true,
      })
    );
    localStorage.setItem(
      `himgiri_biller_setting_${storeB.storeOwner.orgId}_theme`,
      JSON.stringify({ color_scheme: "custom", custom_primary_hex: "#16a34a", radius: 0.75 })
    );

    const resolvedAlpha = await resolvePublicStoreBranding({ slug: "alpha-traders" });
    const resolvedBeta = await resolvePublicStoreBranding({ domain: "billing.betamotors.in" });

    expect(resolvedAlpha?.branding.store_name).toBe("Alpha Cloud ERP");
    expect(resolvedAlpha?.theme.custom_primary_hex).toBe("#2563eb");

    expect(resolvedBeta?.branding.store_name).toBe("Beta Auto Billing");
    expect(resolvedBeta?.theme.custom_primary_hex).toBe("#16a34a");

    // Render branded Auth screens for each distinct Store URL
    const alphaAuth = render(
      <MemoryRouter initialEntries={["/s/alpha-traders/auth"]}>
        <Routes>
          <Route path="/s/:brandSlug/auth" element={<Auth />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(within(alphaAuth.container).getByText("Alpha Cloud ERP")).toBeInTheDocument();
      expect(within(alphaAuth.container).getByText("Alpha Portal Login")).toBeInTheDocument();
      expect(within(alphaAuth.container).queryByText("Beta Auto Billing")).not.toBeInTheDocument();
    });

    const betaAuth = render(
      <MemoryRouter initialEntries={["/s/beta-motors/auth"]}>
        <Routes>
          <Route path="/s/:brandSlug/auth" element={<Auth />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(within(betaAuth.container).getByText("Beta Auto Billing")).toBeInTheDocument();
      expect(within(betaAuth.container).getByText("Beta Motors Sign In")).toBeInTheDocument();
      expect(within(betaAuth.container).queryByText("Alpha Cloud ERP")).not.toBeInTheDocument();
    });
  });

  it("lets Tool Owner assign custom store URL slug & domain when creating a Store Owner in UI", async () => {
    render(
      <MemoryRouter>
        <StoreOwnerManagementSection />
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: /create store & owner/i }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. bharat hardware hub/i), {
      target: { value: "Orion Electricals" },
    });

    // Slug auto-populates from store name and can also hold custom domain
    const slugInput = within(dialog).getByPlaceholderText(/e\.g\. bharat-hardware/i);
    expect((slugInput as HTMLInputElement).value).toBe("orion-electricals");

    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. billing\.bharathardware\.in/i), {
      target: { value: "bill.orionelectricals.com" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. vikram malhotra/i), {
      target: { value: "Sonia Kapoor" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(/e\.g\. vikram@bharathardware\.in/i), {
      target: { value: "sonia@orion.test" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText(/minimum 6 characters/i), {
      target: { value: "pass1234" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /create store owner/i }));

    await waitFor(() => {
      expect(screen.getByText("Sonia Kapoor")).toBeInTheDocument();
      expect(screen.getByText("bill.orionelectricals.com")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /customize brand/i })).toBeInTheDocument();
    });
  }, 15000);

  it("limits Live Store Orders exclusively to Himgiri even if requested for another store or accessed by Tool Owner", async () => {
    expect(isHimgiriOrganization({ name: "Himgiri Ladders", gstin: "" })).toBe(true);
    expect(isHimgiriOrganization({ name: "Custom Name", gstin: "09HFHPB4839F1ZB" })).toBe(true);
    expect(isHimgiriOrganization({ name: "Apex Hardware", gstin: "27AAACA1111A1Z5" })).toBe(false);

    // Creating a non-Himgiri store never enables is_primary_seller even if passed in input
    const nonHimgiri = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Apex Hardware",
      storeGstin: "27AAACA1111A1Z5",
      isPrimarySeller: true,
      ownerName: "Meera Nair",
      ownerEmail: "meera@apex.test",
      ownerPassword: "password123",
    });
    expect(nonHimgiri.storeOwner.storeIsPrimarySeller).toBe(false);

    // ProtectedRoute requirePrimarySeller redirects away even for tool_owner when org is not Himgiri primary seller
    render(
      <MemoryRouter initialEntries={["/live-orders"]}>
        <Routes>
          <Route path="/" element={<div>Home Dashboard</div>} />
          <Route
            path="/live-orders"
            element={
              <ProtectedRoute requirePrimarySeller>
                <div>Secret Live Orders</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.queryByText("Secret Live Orders")).not.toBeInTheDocument();
  });
});
