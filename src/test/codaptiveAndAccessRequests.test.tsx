import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  writeActiveBrandSnapshot,
  createDefaultBrandingPreset,
} from "@/config/brand";
import {
  detectPortalHostMode,
  resolvePublicStoreBranding,
} from "@/utils/storeBrandUrl";
import { domainVerificationService } from "@/services/domainVerificationService";
import { accessRequestsService } from "@/services/accessRequestsService";
import { usersService } from "@/services/usersService";
import Auth from "@/pages/Auth";
import RequestStoreAccess from "@/pages/RequestStoreAccess";
import { BrandingStudio } from "@/components/settings/BrandingStudio";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const { orgState, authState, mockSignOut } = vi.hoisted(() => ({
  orgState: {
    domainLockedMismatch: null as { expectedDomain: string } | null,
    userRole: "tool_owner" as const,
    isToolOwner: true,
    orgId: "tool-org-1" as string | null,
  },
  authState: {
    user: null as { id: string; email: string; user_metadata?: Record<string, any> } | null,
  },
  mockSignOut: vi.fn(async () => {}),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: authState.user,
    profile: authState.user
      ? {
          user_id: authState.user.id,
          full_name: "Tool Founder",
          email: authState.user.email,
          phone: "9999900001",
          company_name: "Codaptive Platforms",
          gstin: "",
          approval_status: "approved",
          step_rate: 0,
        }
      : null,
    isConfigured: false,
    loading: false,
    signIn: vi.fn(async () => ({ error: null })),
    signOut: mockSignOut,
    signUpWithInviteKey: vi.fn(async () => ({ error: null })),
  }),
}));

vi.mock("@/hooks/useOrganization", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useOrganization")>(
    "@/hooks/useOrganization"
  );
  return {
    ...actual,
    useOrganization: () => ({
      org: orgState.orgId
        ? {
            id: orgState.orgId,
            name: "Codaptive Hub",
            address: "",
            phone: "",
            email: "admin@codaptive.online",
            gstin: "",
            pan: "",
            state: "Uttar Pradesh",
            state_code: "09",
            invoice_prefix: "INV",
            logo_url: "",
            tax_rate: 18,
            business_type: "SaaS Platform",
          }
        : null,
      orgId: orgState.orgId,
      organizations: [],
      userRole: orgState.userRole,
      isToolOwner: orgState.isToolOwner,
      isPrimarySeller: false,
      isAdminOrManager: true,
      loading: false,
      domainLockedMismatch: orgState.domainLockedMismatch,
      refresh: vi.fn(),
      switchOrganization: vi.fn(),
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

const originalLocation = window.location;

function setMockLocation(hostname: string, pathname = "/auth", search = "") {
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      ...originalLocation,
      hostname,
      host: hostname,
      pathname,
      search,
      origin: `https://${hostname}`,
      href: `https://${hostname}${pathname}${search}`,
    },
  });
}

describe("CredSmart Platform Split, Custom Domain Isolation & Tool Owner Approval", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
    orgState.domainLockedMismatch = null;
    orgState.isToolOwner = true;
    orgState.userRole = "tool_owner";
    orgState.orgId = "tool-org-1";
    authState.user = null;
    setMockLocation("localhost", "/");
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("classifies billing.credsmart.online as platform admin host and external hosts as store portals", async () => {
    expect(
      detectPortalHostMode({ hostname: "billing.credsmart.online", pathname: "/auth", search: "" })
    ).toMatchObject({
      mode: "platform",
      isCustomDomainHost: false,
      isHimgiriVercelHost: false,
    });

    expect(
      detectPortalHostMode({
        hostname: "www.credsmart.online",
        pathname: "/request-access",
        search: "",
      })
    ).toMatchObject({
      mode: "platform",
      isCustomDomainHost: false,
    });

    expect(
      detectPortalHostMode({
        hostname: "billing.credsmart.online",
        pathname: "/s/alpha-traders/auth",
        search: "",
      })
    ).toMatchObject({
      mode: "store",
      slug: "alpha-traders",
      isCustomDomainHost: false,
    });

    expect(
      detectPortalHostMode({
        hostname: "himgiribiller-ochre.vercel.app",
        pathname: "/auth",
        search: "",
      })
    ).toMatchObject({
      mode: "store",
      domain: "himgiribiller-ochre.vercel.app",
      isCustomDomainHost: true,
      isHimgiriVercelHost: true,
    });

    expect(
      detectPortalHostMode({
        hostname: "billing.customshop.com",
        pathname: "/",
        search: "",
      })
    ).toMatchObject({
      mode: "store",
      domain: "billing.customshop.com",
      isCustomDomainHost: true,
      isHimgiriVercelHost: false,
    });

    // External store domain ignores any /s/ or ?store= override attempts
    expect(
      detectPortalHostMode({
        hostname: "biller.woodzire.com",
        pathname: "/s/himgiri-ladders",
        search: "?store=himgiri-ladders",
      })
    ).toEqual({
      mode: "store",
      domain: "biller.woodzire.com",
      slug: undefined,
      isCustomDomainHost: true,
      isHimgiriVercelHost: false,
      hostname: "biller.woodzire.com",
    });

    const shop = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Nova Traders",
      brandSlug: "nova-traders",
      ownerName: "Neha Gupta",
      ownerEmail: "neha@nova.test",
      ownerPassword: "password123",
    });

    await expect(
      domainVerificationService.configureDomain({
        orgId: shop.storeOwner.orgId,
        domain: "billing.credsmart.online",
      })
    ).rejects.toThrow(/reserved for the CredSmart Platform/i);

    await expect(
      domainVerificationService.configureDomain({
        orgId: shop.storeOwner.orgId,
        domain: "himgiribiller-ochre.vercel.app",
      })
    ).rejects.toThrow(/reserved exclusively for the Himgiri Store/i);

    const himgiri = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Himgiri Ladders",
      storeGstin: "09HFHPB4839F1ZB",
      brandSlug: "himgiri-ladders",
      ownerName: "Himgiri Admin",
      ownerEmail: "admin@himgiri.test",
      ownerPassword: "password123",
    });

    const himgiriVerify = await domainVerificationService.verifyDomain({
      orgId: himgiri.storeOwner.orgId,
      domain: "himgiribiller-ochre.vercel.app",
    });
    expect(himgiriVerify.verified).toBe(true);
    expect(himgiriVerify.status).toBe("verified");
  });

  it("renders CredSmart branding & promotion on billing.credsmart.online, isolates custom domains with zero bleed, and preserves Himgiri on its Vercel URL", async () => {
    // Pollute active snapshot with Himgiri defaults first to confirm custom domains never inherit stale cache
    writeActiveBrandSnapshot(createDefaultBrandingPreset(), "stale-himgiri");

    // 1) billing.credsmart.online shows CredSmart Billing logo, promotion & Request Store Access CTA (never Himgiri / B2B Invite Signup)
    setMockLocation("billing.credsmart.online", "/auth");
    const credsmartAuth = render(
      <MemoryRouter initialEntries={["/auth"]}>
        <Auth />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(within(credsmartAuth.container).getByText("CredSmart Billing")).toBeInTheDocument();
      expect(within(credsmartAuth.container).getByText("CredSmart Platform Access")).toBeInTheDocument();
      expect(within(credsmartAuth.container).getByAltText("CredSmart Billing")).toBeInTheDocument();
      expect(within(credsmartAuth.container).getByText(/Get Your Store on CredSmart by CredAlert/i)).toBeInTheDocument();
      expect(
        within(credsmartAuth.container).getByRole("link", { name: /request store access/i })
      ).toHaveAttribute("href", "/request-access");
      expect(within(credsmartAuth.container).queryByText("Himgiri Ladders")).not.toBeInTheDocument();
      expect(within(credsmartAuth.container).queryByText(/B2B Invite Signup/i)).not.toBeInTheDocument();
    });
    credsmartAuth.unmount();

    // 2) Provision a custom store with its own domain & scratch branding
    const customStore = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Kaveri Electronics",
      brandSlug: "kaveri-electronics",
      customDomain: "bill.kaverielectronics.in",
      ownerName: "Vikram Joshi",
      ownerEmail: "vikram@kaveri.test",
      ownerPassword: "password123",
    });

    localStorage.setItem(
      `himgiri_biller_setting_${customStore.storeOwner.orgId}_branding`,
      JSON.stringify({
        store_name: "Kaveri Smart Billing",
        tagline: "Appliances & Spares",
        monogram: "KS",
        use_monogram_when_no_logo: true,
        show_badge: true,
        show_tagline: true,
        auth_heading: "Kaveri Portal Login",
        auth_subheading: "Sign in to Kaveri Smart Billing",
        is_custom_scratch: true,
      })
    );

    setMockLocation("bill.kaverielectronics.in", "/auth");
    const customAuth = render(
      <MemoryRouter initialEntries={["/auth"]}>
        <Auth />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(within(customAuth.container).getByText("Kaveri Smart Billing")).toBeInTheDocument();
      expect(within(customAuth.container).getByText("Kaveri Portal Login")).toBeInTheDocument();
      expect(within(customAuth.container).queryByText("Himgiri Biller")).not.toBeInTheDocument();
      expect(within(customAuth.container).queryByText("CredSmart Billing")).not.toBeInTheDocument();
      expect(within(customAuth.container).queryByText(/B2B Invite Signup/i)).not.toBeInTheDocument();
    });
    customAuth.unmount();

    // 3) Unmapped external domain shows clean Domain Not Linked message (never falls back to Himgiri)
    setMockLocation("unlinked.randomshop.in", "/auth");
    const unmappedAuth = render(
      <MemoryRouter initialEntries={["/auth"]}>
        <Auth />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(within(unmappedAuth.container).getByText("Custom Domain Not Linked")).toBeInTheDocument();
      expect(within(unmappedAuth.container).getByText("unlinked.randomshop.in")).toBeInTheDocument();
      expect(within(unmappedAuth.container).queryByText("Himgiri Biller")).not.toBeInTheDocument();
    });
    unmappedAuth.unmount();

    // 4) Himgiri Vercel URL stays bound strictly to Himgiri Store & keeps B2B Invite Signup
    setMockLocation("himgiribiller-ochre.vercel.app", "/auth");
    const himgiriAuth = render(
      <MemoryRouter initialEntries={["/auth"]}>
        <Auth />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(within(himgiriAuth.container).getByText("Himgiri Biller")).toBeInTheDocument();
      expect(within(himgiriAuth.container).getByText("B2B Invite Signup")).toBeInTheDocument();
    });
    himgiriAuth.unmount();
  });

  it("blocks wrong-store signed-in session from entering another custom domain workspace", () => {
    authState.user = { id: "wrong-user", email: "other@wrongstore.test" };
    orgState.orgId = null;
    orgState.domainLockedMismatch = { expectedDomain: "bill.kaverielectronics.in" };

    render(
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <div>Private Store Dashboard</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(
      screen.getByText(/Wrong Store Account for bill\.kaverielectronics\.in/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Private Store Dashboard")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /sign out & switch account/i }));
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it("lets businesses submit Request Store Access on billing.credsmart.online with CredSmart promo and lets Tool Owner approve or reject them cleanly", async () => {
    setMockLocation("billing.credsmart.online", "/request-access");
    const reqPage = render(
      <MemoryRouter initialEntries={["/request-access"]}>
        <RequestStoreAccess />
      </MemoryRouter>
    );

    expect(screen.getByText(/Why Launch Your Store on CredSmart by CredAlert/i)).toBeInTheDocument();
    expect(screen.getByAltText("CredSmart Billing")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/owner full name/i), {
      target: { value: "Rajesh Verma" },
    });
    fireEvent.change(screen.getByLabelText(/owner email/i), {
      target: { value: "rajesh@ganeshshop.in" },
    });
    fireEvent.change(screen.getByLabelText(/shop \/ store \/ business name/i), {
      target: { value: "Ganesh Hardware & Tools" },
    });
    fireEvent.change(screen.getByLabelText(/phone \/ whatsapp/i), {
      target: { value: "9876543210" },
    });
    fireEvent.change(screen.getByLabelText(/custom domain/i), {
      target: { value: "billing.ganeshhardware.in" },
    });

    fireEvent.click(screen.getByRole("button", { name: /submit request for tool owner approval/i }));

    await waitFor(() => {
      expect(screen.getByText("Store Access Request Submitted")).toBeInTheDocument();
      expect(screen.getByText("Ganesh Hardware & Tools")).toBeInTheDocument();
      expect(screen.getByText("billing.ganeshhardware.in")).toBeInTheDocument();
    });
    reqPage.unmount();

    // Add a second request to verify Tool Owner rejection path as well
    await accessRequestsService.submitRequest({
      ownerName: "Test Reject Applicant",
      ownerEmail: "spam@reject.test",
      businessName: "Fake Test Biz",
      desiredDomain: "billing.fakebiz.test",
    });

    // Open Tool Owner Store Owners console
    setMockLocation("billing.credsmart.online", "/store-owners");
    render(
      <MemoryRouter>
        <StoreOwnerManagementSection />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Ganesh Hardware & Tools")).toBeInTheDocument();
      expect(screen.getByText("Fake Test Biz")).toBeInTheDocument();
      expect(screen.getByText("2 Pending")).toBeInTheDocument();
    });

    // Reject the second request
    const rejectButtons = screen.getAllByRole("button", { name: /^reject$/i });
    fireEvent.click(rejectButtons[0]); // Most recently added pending row is first
    const rejectDialog = await screen.findByRole("dialog");
    fireEvent.change(within(rejectDialog).getByPlaceholderText(/invalid gstin/i), {
      target: { value: "Incomplete business verification" },
    });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: /confirm reject/i }));

    await waitFor(() => {
      expect(screen.getByText("1 Pending")).toBeInTheDocument();
    });

    // Approve & Provision Ganesh Hardware & Tools
    fireEvent.click(screen.getByRole("button", { name: /approve & provision/i }));
    const approveDialog = await screen.findByRole("dialog");
    fireEvent.change(within(approveDialog).getByPlaceholderText(/minimum 6 characters/i), {
      target: { value: "GaneshPass#123" },
    });
    fireEvent.click(within(approveDialog).getByRole("button", { name: /approve & create store/i }));

    await waitFor(() => {
      expect(screen.getByText("Rajesh Verma")).toBeInTheDocument();
      expect(screen.getByText("billing.ganeshhardware.in")).toBeInTheDocument();
    });

    // External open portal link uses https://billing.ganeshhardware.in rather than /s/
    expect(
      screen.getByRole("link", { name: /open portal for ganesh hardware & tools/i })
    ).toHaveAttribute("href", "https://billing.ganeshhardware.in");

    // Verify approved domain resolves purely Ganesh branding with zero Himgiri defaults
    const resolvedGanesh = await resolvePublicStoreBranding({
      domain: "billing.ganeshhardware.in",
    });
    expect(resolvedGanesh?.name).toBe("Ganesh Hardware & Tools");
    expect(resolvedGanesh?.branding.store_name).toBe("Ganesh Hardware & Tools");
    expect(resolvedGanesh?.branding.store_name).not.toContain("Himgiri");
    expect(resolvedGanesh?.theme.color_scheme).toBe("cobalt");
  });

  it("never pre-fills Himgiri slogan or contact defaults inside BrandingStudio for a separate Store Owner", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BrandingStudio
            orgId="woodzire-org-99"
            org={{
              id: "woodzire-org-99",
              name: "Woodzire",
              legal_name: "Woodzire",
              address: "",
              phone: "9528050221",
              email: "ashwin@woodzire.business",
              gstin: "09BWPPB2005Q1Z9",
              pan: "BWPPB2005Q",
              state: "Uttar Pradesh",
              state_code: "09",
              invoice_prefix: "INV",
              logo_url: "",
              brand_slug: "woodzire",
              custom_domain: "biller.woodzire.com",
              tax_rate: 18,
              business_type: "Furniture",
              is_primary_seller: false,
            }}
            onUpdateOrganization={vi.fn(async () => null)}
            onOpenInvoiceCustomizer={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const taglineInput = await screen.findByPlaceholderText(/your custom slogan/i);
    await waitFor(() => {
      expect((taglineInput as HTMLInputElement).value).toBe("Furniture");
    });
    expect((taglineInput as HTMLInputElement).value).not.toContain("STRONGER");
    expect(screen.getByRole("link", { name: /open portal/i })).toHaveAttribute(
      "href",
      "https://biller.woodzire.com"
    );
  });
});
