import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SalesInvoicePreview } from "@/components/invoices/SalesInvoicePreview";
import { CustomizeInvoiceModal } from "@/components/invoices/CustomizeInvoiceModal";
import {
  DEFAULT_INVOICE_DESIGN,
  normalizeInvoiceDesign,
  type BankAccountRecord,
  type InvoiceDesignSettings,
} from "@/hooks/useStoreSettings";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";

const sellerOrg: OrgData = {
  id: "org-custom-1",
  name: "Himgiri Ladders",
  legal_name: "KIESHNA ENTERPRISES",
  address: "Plot no 236, UK-2, Ecotech-3 Greater Noida",
  city: "Gautam Buddha Nagar",
  state: "Uttar Pradesh",
  state_code: "09",
  pincode: "201306",
  phone: "9599224945",
  email: "kieshnaenterprises@gmail.com",
  gstin: "09HFHPB4839F1ZB",
  pan: "HFHPB4839F",
  invoice_prefix: "KE/26-27/",
  logo_url: "",
  tax_rate: 18,
  business_type: "Wholesale Hardware & Ladders",
};

const buyerParty: PartyRecord = {
  id: "party-custom-1",
  org_id: "org-custom-1",
  party_type: "customer",
  name: "M/S RIDDHI VRIDDHI & CO.",
  phone: "9219038674",
  email: "",
  address: "Bahadrabad, Haridwar",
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

const sampleBank: BankAccountRecord = {
  id: "bank-1",
  accountName: "KIESHNA ENTERPRISES",
  accountHolderName: "KIESHNA ENTERPRISES",
  ifscCode: "IDFB0020169",
  accountNumber: "50629366644",
  bankName: "IDFC FIRST BANK",
  upiId: "kieshnaenterprises@idfc",
  openingBalance: "0",
  asOfDate: "2026-01-01",
  hasBankDetails: true,
};

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("Invoice Customization", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("normalizes partial or invalid design settings safely to defaults", () => {
    expect(normalizeInvoiceDesign(null)).toEqual(DEFAULT_INVOICE_DESIGN);
    expect(
      normalizeInvoiceDesign({
        templateStyle: "invalid" as InvoiceDesignSettings["templateStyle"],
        accentColor: "unknown" as InvoiceDesignSettings["accentColor"],
        salesInvoiceTitle: "CUSTOM BILL",
      })
    ).toMatchObject({
      templateStyle: "classic_boxed",
      accentColor: "slate",
      salesInvoiceTitle: "CUSTOM BILL",
    });
  });

  it("applies custom template, labels, section visibility toggles, watermark, and footer note to SalesInvoicePreview", () => {
    const customDesign: InvoiceDesignSettings = {
      ...DEFAULT_INVOICE_DESIGN,
      templateStyle: "modern_clean",
      accentColor: "orange",
      fontScale: "compact",
      salesInvoiceTitle: "GST RETAIL BILL",
      copyLabel: "DUPLICATE FOR TRANSPORTER",
      sellerNameMode: "brand_only",
      showShipTo: false,
      showHsnColumn: false,
      showRateColumn: false,
      showStepSubUnits: false,
      showTaxBreakdownRows: false,
      showHsnSummaryTable: false,
      showBankDetails: false,
      showPaymentQr: false,
      showTerms: false,
      showAmountInWords: false,
      showCredSmartFooter: false,
      watermarkText: "PAID COPY",
      signatureLabel: "Store Manager",
      customFooterNote: "Thank you for choosing Himgiri Ladders!",
    };

    const { container } = render(
      <SalesInvoicePreview
        mode="sales"
        org={sellerOrg}
        invoiceNumber="INV-900"
        invoiceDate="2026-12-15"
        placeOfSupply="Uttarakhand"
        party={buyerParty}
        lines={[
          {
            id: "line-1",
            productName: "IRON LADDER 5 STEP",
            hsn: "7326",
            quantity: 10,
            unit: "PCS",
            rate: 1500,
            discountPercent: 0,
            taxRate: 18,
            taxableAmount: 15000,
            igstAmount: 2700,
            lineTotal: 17700,
            steps: 5,
            stepRate: 300,
          },
        ]}
        subtotal={15000}
        taxableTotal={15000}
        cgstTotal={0}
        sgstTotal={0}
        igstTotal={2700}
        taxTotal={2700}
        isInterState={true}
        additionalCharges={[]}
        additionalChargesBase={0}
        additionalChargesTax={0}
        discountAmount={0}
        roundOff={0}
        grandTotal={17700}
        amountReceived={0}
        balanceAmount={17700}
        showNotes={false}
        notes=""
        showTerms={true}
        terms="1. Standard warranty applies"
        bankAccount={sampleBank}
        qrCodeDataUrl="data:image/png;base64,iVBORw0KGgo="
        qrVpa="kieshnaenterprises@idfc"
        signatureDataUrl={null}
        design={customDesign}
      />
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.getAttribute("data-template")).toBe("modern_clean");
    expect(wrapper.getAttribute("data-accent")).toBe("orange");

    expect(screen.getByText("GST RETAIL BILL")).toBeInTheDocument();
    expect(screen.getByText("DUPLICATE FOR TRANSPORTER")).toBeInTheDocument();
    expect(screen.getByText("Himgiri Ladders")).toBeInTheDocument();
    expect(screen.getByText("PAID COPY")).toBeInTheDocument();
    expect(screen.getByText("Store Manager For Himgiri Ladders")).toBeInTheDocument();
    expect(screen.getByText("Thank you for choosing Himgiri Ladders!")).toBeInTheDocument();

    // Hidden sections should not render
    expect(screen.queryByText("SHIP TO")).not.toBeInTheDocument();
    expect(screen.queryByText("HSN/SAC")).not.toBeInTheDocument();
    expect(screen.queryByText("Bank Details")).not.toBeInTheDocument();
    expect(screen.queryByText("Payment QR Code")).not.toBeInTheDocument();
    expect(screen.queryByText("Total Amount (in words)")).not.toBeInTheDocument();
    expect(screen.queryByText("Powered By CREDSMART")).not.toBeInTheDocument();
    expect(screen.queryByText("50 NOS")).not.toBeInTheDocument();
    expect(screen.queryByText("IGST @18%")).not.toBeInTheDocument();
  });

  it("updates live preview and persists settings when saving in CustomizeInvoiceModal", async () => {
    const onOpenChange = () => undefined;

    renderWithQuery(
      <CustomizeInvoiceModal
        open={true}
        onOpenChange={onOpenChange}
        orgId="org-custom-1"
        org={sellerOrg}
      />
    );

    expect(screen.getByText("Customize Invoice")).toBeInTheDocument();
    expect(screen.getByText("Live Invoice Preview")).toBeInTheDocument();

    // Switch template layout to Modern Clean
    fireEvent.click(screen.getByText("Modern Clean"));
    // Switch to Header tab and change Sales Invoice title
    fireEvent.click(screen.getByRole("button", { name: "Header" }));
    const titleInput = screen.getByLabelText("Sales Invoice Document Title");
    fireEvent.change(titleInput, { target: { value: "COMMERCIAL INVOICE" } });

    expect(screen.getByText("COMMERCIAL INVOICE")).toBeInTheDocument();

    // Switch to Footer tab and add custom footer note
    fireEvent.click(screen.getByRole("button", { name: "Footer" }));
    const noteInput = screen.getByLabelText("Custom Declaration / Footer Note (Optional)");
    fireEvent.change(noteInput, { target: { value: "Goods inspected before dispatch" } });
    expect(screen.getByText("Goods inspected before dispatch")).toBeInTheDocument();

    // Save customization
    fireEvent.click(screen.getByRole("button", { name: "Save Customization" }));

    await waitFor(() => {
      const storedRaw = localStorage.getItem("himgiri_biller_setting_invoice_design");
      expect(storedRaw).toBeTruthy();
      const parsed = JSON.parse(storedRaw!);
      expect(parsed.templateStyle).toBe("modern_clean");
      expect(parsed.salesInvoiceTitle).toBe("COMMERCIAL INVOICE");
      expect(parsed.customFooterNote).toBe("Goods inspected before dispatch");
    });
  });
});
