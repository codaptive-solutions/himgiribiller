import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  buildRequiredDnsRecords,
  DEFAULT_A_TARGET,
  DEFAULT_CNAME_TARGET,
  domainVerificationService,
  extractSubdomainHostLabel,
  isApexDomain,
  isCloudflareProxyIp,
  isValidCustomDomain,
  isVercelIp,
} from "@/services/domainVerificationService";
import { CustomDomainManager } from "@/components/settings/CustomDomainManager";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";
import { usersService } from "@/services/usersService";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "user-tool-owner",
      email: "founder@platform.test",
      user_metadata: { full_name: "Tool Founder" },
    },
    profile: {
      user_id: "user-tool-owner",
      full_name: "Tool Founder",
      email: "founder@platform.test",
      phone: "9999900001",
      company_name: "Platform",
      gstin: "",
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
      org: null,
      orgId: null,
      organizations: [],
      userRole: "tool_owner",
      isToolOwner: true,
      isPrimarySeller: false,
      isAdminOrManager: true,
      loading: false,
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
  },
  createEphemeralSupabaseClient: vi.fn(),
}));

describe("Custom Domain Assignment, DNS Records & Live Verification", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("generates accurate CNAME/A and TXT DNS records for subdomains and apex ccTLDs", () => {
    expect(isValidCustomDomain("billing.acmemetals.com")).toBe(true);
    expect(isValidCustomDomain("acmemetals.co.in")).toBe(true);
    expect(isValidCustomDomain("localhost")).toBe(false);
    expect(isValidCustomDomain("192.168.1.1")).toBe(false);
    expect(isCloudflareProxyIp("104.21.32.111")).toBe(true);
    expect(isCloudflareProxyIp("172.67.151.19")).toBe(true);
    expect(isVercelIp("76.76.21.21")).toBe(true);
    expect(isVercelIp("216.198.79.3")).toBe(true);
    expect(isVercelIp("104.21.32.111")).toBe(false);

    expect(isApexDomain("acmemetals.com")).toBe(true);
    expect(isApexDomain("acmemetals.co.in")).toBe(true);
    expect(isApexDomain("billing.acmemetals.co.in")).toBe(false);
    expect(extractSubdomainHostLabel("billing.acmemetals.co.in")).toBe("billing");

    const subRecords = buildRequiredDnsRecords({
      domain: "billing.acmemetals.com",
      verificationToken: "hbv_testtoken123",
    });
    expect(subRecords).toHaveLength(2);
    expect(subRecords[0]).toMatchObject({
      recordType: "CNAME",
      hostLabel: "billing",
      targetValue: DEFAULT_CNAME_TARGET,
    });
    expect(subRecords[1]).toMatchObject({
      recordType: "TXT",
      hostLabel: "_biller-verify.billing",
      targetValue: "biller-domain-verify=hbv_testtoken123",
    });

    const apexRecords = buildRequiredDnsRecords({
      domain: "acmemetals.co.in",
      verificationToken: "hbv_apextoken456",
    });
    expect(apexRecords[0]).toMatchObject({
      recordType: "A",
      hostLabel: "@",
      targetValue: DEFAULT_A_TARGET,
    });
    expect(apexRecords[1]).toMatchObject({
      recordType: "TXT",
      hostLabel: "_biller-verify",
      targetValue: "biller-domain-verify=hbv_apextoken456",
    });
  });

  it("configures domain, enforces uniqueness, and verifies TXT + CNAME records via DNS-over-HTTPS", async () => {
    const storeA = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Alpha Store",
      brandSlug: "alpha-store",
      ownerName: "Asha",
      ownerEmail: "asha@alpha.test",
      ownerPassword: "password123",
    });
    const storeB = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Beta Store",
      brandSlug: "beta-store",
      ownerName: "Rohan",
      ownerEmail: "rohan@beta.test",
      ownerPassword: "password123",
    });

    const configRes = await domainVerificationService.configureDomain({
      orgId: storeA.storeOwner.orgId,
      domain: "https://bill.alphastore.in/login",
    });

    expect(configRes.orgPatch.custom_domain).toBe("bill.alphastore.in");
    expect(configRes.orgPatch.custom_domain_status).toBe("pending_verification");
    const token = configRes.orgPatch.custom_domain_verification_token!;
    expect(token).toMatch(/^hbv_/);

    // Prevent assigning the same domain to Store B
    await expect(
      domainVerificationService.configureDomain({
        orgId: storeB.storeOwner.orgId,
        domain: "bill.alphastore.in",
      })
    ).rejects.toThrow(/already assigned/i);

    // 1) Failing DoH check (missing TXT + wrong CNAME)
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ Status: 0, Answer: [] }),
    })) as any;

    const failedRes = await domainVerificationService.verifyDomain({
      orgId: storeA.storeOwner.orgId,
      domain: "bill.alphastore.in",
      verificationToken: token,
    });
    expect(failedRes.verified).toBe(false);
    expect(failedRes.status).toBe("failed");
    expect(failedRes.records.every((r) => r.matched === false)).toBe(true);

    // 2) Passing DoH check (both CNAME and TXT match)
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("type=TXT") && url.includes("_biller-verify.bill.alphastore.in")) {
        return {
          ok: true,
          json: async () => ({
            Status: 0,
            Answer: [{ type: 16, data: `"biller-domain-verify=${token}"` }],
          }),
        } as any;
      }
      if (url.includes("type=CNAME") && url.includes("name=bill.alphastore.in")) {
        return {
          ok: true,
          json: async () => ({
            Status: 0,
            Answer: [{ type: 5, data: `${DEFAULT_CNAME_TARGET}.` }],
          }),
        } as any;
      }
      return { ok: true, json: async () => ({ Status: 0, Answer: [] }) } as any;
    }) as any;

    const passRes = await domainVerificationService.verifyDomain({
      orgId: storeA.storeOwner.orgId,
      domain: "bill.alphastore.in",
      verificationToken: token,
    });
    expect(passRes.verified).toBe(true);
    expect(passRes.status).toBe("verified");
    expect(passRes.records.every((r) => r.matched === true)).toBe(true);

    await domainVerificationService.disconnectDomain({ orgId: storeA.storeOwner.orgId });
    const dir = await usersService.listStoreOwners();
    const updatedStoreA = dir.storeOwners.find((o) => o.orgId === storeA.storeOwner.orgId);
    expect(updatedStoreA?.customDomain).toBe("");
    expect(updatedStoreA?.customDomainStatus).toBe("unconfigured");
  });

  it("lets Tool Owner open Domain & DNS modal, assign a domain, inspect records, and verify DNS live in UI", async () => {
    const created = await usersService.createStoreOwner({
      mode: "new_store",
      storeName: "Orion Steel",
      brandSlug: "orion-steel",
      ownerName: "Vikram",
      ownerEmail: "vikram@orion.test",
      ownerPassword: "password123",
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("type=CNAME")) {
        return {
          ok: true,
          json: async () => ({
            Status: 0,
            Answer: [{ type: 5, data: `${DEFAULT_CNAME_TARGET}.` }],
          }),
        } as any;
      }
      if (url.includes("type=TXT")) {
        const stored = JSON.parse(localStorage.getItem("himgiri_biller_registered_orgs_cache") || "[]");
        const orgRow = stored.find((o: any) => o.id === created.storeOwner.orgId);
        const tok = orgRow?.custom_domain_verification_token || "";
        return {
          ok: true,
          json: async () => ({
            Status: 0,
            Answer: [{ type: 16, data: `"biller-domain-verify=${tok}"` }],
          }),
        } as any;
      }
      return { ok: true, json: async () => ({ Status: 0, Answer: [] }) } as any;
    }) as any;

    render(
      <MemoryRouter>
        <StoreOwnerManagementSection />
      </MemoryRouter>
    );

    const domainBtn = await screen.findByRole("button", { name: /domain & dns/i });
    fireEvent.click(domainBtn);

    const dialog = await screen.findByRole("dialog");
    const domainInput = within(dialog).getByPlaceholderText(/e\.g\. billing\.acmemetals\.com/i);
    fireEvent.change(domainInput, { target: { value: "portal.orionsteel.in" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /assign domain & get dns records/i }));

    await waitFor(() => {
      expect(within(dialog).getByText("Pending DNS Verification")).toBeInTheDocument();
      expect(within(dialog).getByText(DEFAULT_CNAME_TARGET)).toBeInTheDocument();
      expect(within(dialog).getByText("_biller-verify.portal")).toBeInTheDocument();
      expect(within(dialog).getByText("_biller-verify.portal.orionsteel.in")).toBeInTheDocument();
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /verify dns records/i }));

    await waitFor(() => {
      expect(within(dialog).getByText("Verified & Connected")).toBeInTheDocument();
      expect(within(dialog).getAllByText("Matched")).toHaveLength(2);
      expect(
        within(dialog).getByText(/Hosting Binding Required on Vercel/i)
      ).toBeInTheDocument();
    });

    // Standalone CustomDomainManager also renders clean verified state
    const standalone = render(
      <CustomDomainManager
        orgId={created.storeOwner.orgId}
        storeName="Orion Steel"
        brandSlug="orion-steel"
        customDomain="portal.orionsteel.in"
        customDomainStatus="verified"
        customDomainVerificationToken="hbv_sample"
      />
    );
    expect(within(standalone.container).getByText("Verified & Connected")).toBeInTheDocument();
  }, 15000);
});
