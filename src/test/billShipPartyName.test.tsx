import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CreateSalesInvoice from "@/pages/CreateSalesInvoice";
import { SalesInvoicePreview } from "@/components/invoices/SalesInvoicePreview";
import { SavedReceiptPreviewModal } from "@/components/invoices/SavedReceiptPreviewModal";
import { TaxInvoiceModal } from "@/components/invoices/TaxInvoiceModal";
import { DEFAULT_INVOICE_QUICK_SETTINGS } from "@/hooks/useStoreSettings";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import type { BusinessDocument } from "@/types/documents";

const { mockOrg, mockParty } = vi.hoisted(() => ({
  mockOrg: {
    id: "org-1",
    name: "Himgiri Ladders",
    legal_name: "Kieshna Enterprise",
    gstin: "09HFHPB4839F1ZB",
    phone: "9599224945",
    email: "codaptivesolutions@gmail.com",
    address: "Plot No 236, Ecotech 3, Greater Noida",
    city: "Greater Noida",
    state: "Uttar Pradesh",
    state_code: "09",
    pincode: "201306",
    logo_url: null,
    is_primary_seller: true,
  } as OrgData,
  mockParty: {
    id: "party-1",
    org_id: "org-1",
    party_type: "customer",
    name: "KIESHNA ENTERPRISES",
    company_name: "KIESHNA ENTERPRISES",
    phone: "",
    email: "",
    address: "LAKE ROAD, NEAR TATA POWER, SHIVA INDUSTRIAL ESTATE",
    city: "Mumbai",
    state: "Maharashtra",
    state_code: "27",
    pincode: "400078",
    gstin: "27HFHPB4839F1ZD",
    pan: "HFHPB4839F",
    opening_balance: 0,
    balance_type: "receivable",
    is_active: true,
  } as PartyRecord,
}));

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
      createCustomer: vi.fn(),
      updateCustomer: vi.fn().mockImplementation(async (_orgId, _id, patch) => ({
        ...mockParty,
        ...patch,
      })),
      createSupplier: vi.fn(),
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
      peekNextNumber: vi.fn().mockResolvedValue("INV-2026-019"),
      saveDocument: vi.fn(),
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

describe("Bill To and Ship To Party Name Display", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows party name in both Bill To and Ship To on CreateSalesInvoice instead of seller org name", async () => {
    renderWithProviders(<CreateSalesInvoice mode="sales" />);

    const addPartyBtn = await screen.findByRole("button", { name: /add party/i });
    fireEvent.click(addPartyBtn);

    const partyOption = await screen.findByText("KIESHNA ENTERPRISES");
    fireEvent.click(partyOption);

    await waitFor(() => {
      const partyHeadings = screen.getAllByText("KIESHNA ENTERPRISES");
      expect(partyHeadings.length).toBeGreaterThanOrEqual(2);
    });

    expect(screen.queryByText("Himgiri Ladders")).not.toBeInTheDocument();

    // Open Change Shipping Address modal and ensure default entry uses party name
    fireEvent.click(screen.getByRole("button", { name: /change shipping address/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("KIESHNA ENTERPRISES")).toBeInTheDocument();
    expect(within(dialog).queryByText("Himgiri Ladders")).not.toBeInTheDocument();

    // Add a custom shipping address and verify party name stays visible in Ship To and Preview Mode
    fireEvent.click(within(dialog).getByRole("button", { name: /add new shipping address/i }));
    const addShippingDialog = (await screen.findAllByRole("dialog")).slice(-1)[0];

    const shipNameInput = within(addShippingDialog).getByPlaceholderText("Enter Name") as HTMLInputElement;
    expect(shipNameInput.value).toBe("KIESHNA ENTERPRISES");

    fireEvent.change(shipNameInput, { target: { value: "Bhiwandi Godown" } });
    fireEvent.change(
      within(addShippingDialog).getByPlaceholderText("Enter Shipping Address"),
      { target: { value: "Plot 9, Bhiwandi Industrial Area" } }
    );
    fireEvent.click(within(addShippingDialog).getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(within(dialog).getByText("Bhiwandi Godown")).toBeInTheDocument();
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.getAllByText("KIESHNA ENTERPRISES").length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText("Bhiwandi Godown")).toBeInTheDocument();
      expect(screen.getByText("Plot 9, Bhiwandi Industrial Area")).toBeInTheDocument();
    });

    // Switch to Preview Mode and confirm both BILL TO and SHIP TO show party name
    fireEvent.click(screen.getByRole("button", { name: /preview mode/i }));

    expect(screen.getByText("BILL TO")).toBeInTheDocument();
    expect(screen.getByText("SHIP TO")).toBeInTheDocument();
    expect(screen.getAllByText("KIESHNA ENTERPRISES").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Bhiwandi Godown")).toBeInTheDocument();
    expect(screen.getByText("Plot 9, Bhiwandi Industrial Area")).toBeInTheDocument();
  }, 15000);

  it("renders party name under both BILL TO and SHIP TO in SalesInvoicePreview", () => {
    render(
      <SalesInvoicePreview
        mode="sales"
        org={mockOrg}
        invoiceNumber="INV-2026-019"
        invoiceDate="2026-12-15"
        party={mockParty}
        lines={[]}
        subtotal={0}
        taxableTotal={0}
        cgstTotal={0}
        sgstTotal={0}
        igstTotal={0}
        taxTotal={0}
        isInterState={true}
        additionalCharges={[]}
        additionalChargesBase={0}
        additionalChargesTax={0}
        discountAmount={0}
        roundOff={0}
        grandTotal={0}
        amountReceived={0}
        balanceAmount={0}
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

    expect(screen.getByText("BILL TO")).toBeInTheDocument();
    expect(screen.getByText("SHIP TO")).toBeInTheDocument();
    expect(screen.getAllByText("KIESHNA ENTERPRISES")).toHaveLength(2);
  });

  it("displays party name for both Bill To and Ship To in TaxInvoiceModal when shipping address differs", () => {
    const doc: BusinessDocument = {
      id: "doc-1",
      organizationId: "org-1",
      docType: "sales_invoice",
      documentNumber: "INV-2026-019",
      partyName: "KIESHNA ENTERPRISES",
      partyGstin: "27HFHPB4839F1ZD",
      partyAddress: "LAKE ROAD, NEAR TATA POWER",
      billingAddress: "Plot 9, Bhiwandi Industrial Area",
      billingPincode: "421302",
      placeOfSupply: "27-Maharashtra",
      docDate: "2026-12-15",
      items: [],
      subtotal: 0,
      discountTotal: 0,
      taxableTotal: 0,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 0,
      taxTotal: 0,
      roundOff: 0,
      grandTotal: 0,
      paidAmount: 0,
      balanceDue: 0,
      status: "unpaid",
      created_at: "2026-12-15T09:00:00Z",
    };

    renderWithProviders(<TaxInvoiceModal open={true} onOpenChange={vi.fn()} document={doc} />);

    expect(screen.getByText("BILL TO")).toBeInTheDocument();
    expect(screen.getByText("SHIP TO")).toBeInTheDocument();
    expect(screen.getAllByText("KIESHNA ENTERPRISES")).toHaveLength(2);
    expect(screen.getByText(/Plot 9, Bhiwandi Industrial Area, 421302/)).toBeInTheDocument();
  });

  it("displays party name on both Bill To and Ship To in SavedReceiptPreviewModal", () => {
    const savedDoc: BusinessDocument = {
      id: "doc-2",
      organizationId: "org-1",
      docType: "sales_invoice",
      documentNumber: "INV-2026-020",
      partyName: "KIESHNA ENTERPRISES",
      partyGstin: "27HFHPB4839F1ZD",
      partyAddress: "LAKE ROAD, NEAR TATA POWER",
      billingAddress: "Plot 9, Bhiwandi Industrial Area",
      billingPincode: "421302",
      placeOfSupply: "27-Maharashtra",
      docDate: "2026-12-15",
      items: [],
      subtotal: 0,
      discountTotal: 0,
      taxableTotal: 0,
      cgstTotal: 0,
      sgstTotal: 0,
      igstTotal: 0,
      taxTotal: 0,
      roundOff: 0,
      grandTotal: 0,
      paidAmount: 0,
      balanceDue: 0,
      status: "unpaid",
      created_at: "2026-12-15T09:00:00Z",
    };

    renderWithProviders(
      <SavedReceiptPreviewModal
        open={true}
        onClose={vi.fn()}
        document={savedDoc}
        mode="sales"
        org={mockOrg}
        party={null}
        previewLines={[]}
        additionalCharges={[]}
        additionalChargesBase={0}
        additionalChargesTax={0}
        discountAmount={0}
        isInterState={true}
        showDueDate={false}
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

    expect(screen.getByText("BILL TO")).toBeInTheDocument();
    expect(screen.getByText("SHIP TO")).toBeInTheDocument();
    expect(screen.getAllByText("KIESHNA ENTERPRISES")).toHaveLength(2);
    expect(screen.getByText(/Plot 9, Bhiwandi Industrial Area, 421302/)).toBeInTheDocument();
  });
});
