import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SalesInvoicePreview } from "@/components/invoices/SalesInvoicePreview";
import { TaxInvoiceModal } from "@/components/invoices/TaxInvoiceModal";
import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import type { BankAccountRecord } from "@/hooks/useStoreSettings";
import type { BusinessDocument } from "@/types/documents";

const sellerOrg: OrgData = {
  id: "org-1",
  name: "Himgiri Ladders",
  legal_name: "KIESHNA ENTERPRISES",
  address: "Plot no 236, UK-2, Ecotech-3 GREATER NOIDA",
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
  id: "party-1",
  org_id: "org-1",
  party_type: "customer",
  name: "M/S RIDDHI VRIDDHI & CO.",
  phone: "9219038674",
  email: "",
  address: "NEAR BARIAR NO. 6, NEAR HANUMAN MANDIR, BAHADRABAD, HARIDWAR",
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

const bankAccount: BankAccountRecord = {
  id: "bank-1",
  accountName: "KIESHNA ENTERPRISES",
  accountHolderName: "KIESHNA ENTERPRISES",
  ifscCode: "IDFB0020169",
  accountNumber: "50629366644",
  bankName: "IDFC FIRST BANK",
  branchName: "DADRI BRANCH",
  upiId: "kieshnaenterprises@idfc",
  openingBalance: "0",
  asOfDate: "2026-01-01",
  hasBankDetails: true,
};

describe("Boxed GST Tax Invoice Design", () => {
  it("renders TAX INVOICE layout with metadata grid, step sub-units, HSN summary, bank details, and UPI QR", () => {
    render(
      <SalesInvoicePreview
        mode="sales"
        org={sellerOrg}
        invoiceNumber="KE/26-27/304"
        invoiceDate="2026-12-14"
        ewayBillNumber="471810223194"
        vehicleNumber="UP16QT9830"
        placeOfSupply="Uttarakhand"
        party={buyerParty}
        lines={[
          {
            id: "line-1",
            productName: "IRON LADDER 5 STEP",
            hsn: "7326",
            quantity: 15,
            unit: "PCS",
            rate: 1398.3,
            discountPercent: 0,
            taxRate: 18,
            taxableAmount: 20974.5,
            igstAmount: 3775.41,
            cgstAmount: 0,
            sgstAmount: 0,
            lineTotal: 24749.91,
            steps: 5,
            stepRate: 279.66,
          },
          {
            id: "line-2",
            productName: "ALLUMINIUM LADDER 7 STEP",
            hsn: "7616",
            quantity: 10,
            unit: "PCS",
            rate: 2669.49,
            discountPercent: 0,
            taxRate: 18,
            taxableAmount: 26694.9,
            igstAmount: 4805.08,
            cgstAmount: 0,
            sgstAmount: 0,
            lineTotal: 31499.98,
            steps: 7,
            stepRate: 381.36,
          },
        ]}
        subtotal={47669.4}
        taxableTotal={47669.4}
        cgstTotal={0}
        sgstTotal={0}
        igstTotal={8580.49}
        taxTotal={8580.49}
        isInterState={true}
        additionalCharges={[]}
        additionalChargesBase={0}
        additionalChargesTax={0}
        discountAmount={0}
        roundOff={0.11}
        grandTotal={56250}
        amountReceived={0}
        balanceAmount={56250}
        showNotes={false}
        notes=""
        showTerms={true}
        terms={
          "1. Goods once sold will not be taken back or exchanged\n2. All disputes are subject to [GAUTAM BUDDHA NAGAR] jurisdiction only"
        }
        bankAccount={bankAccount}
        qrCodeDataUrl="data:image/png;base64,iVBORw0KGgo="
        qrVpa="kieshnaenterprises@idfc"
        signatureDataUrl={null}
      />
    );

    expect(screen.getByText("TAX INVOICE")).toBeInTheDocument();
    expect(screen.getByText("ORIGINAL")).toBeInTheDocument();
    expect(screen.getByText("KE/26-27/304")).toBeInTheDocument();
    expect(screen.getByText("14/12/2026")).toBeInTheDocument();
    expect(screen.getByText("471810223194")).toBeInTheDocument();
    expect(screen.getByText("UP16QT9830")).toBeInTheDocument();

    expect(screen.getByText("BILL TO")).toBeInTheDocument();
    expect(screen.getByText("SHIP TO")).toBeInTheDocument();
    expect(screen.getAllByText("M/S RIDDHI VRIDDHI & CO.")).toHaveLength(2);

    // Step sub-units & per-NOS rate
    expect(screen.getByText("75 NOS")).toBeInTheDocument();
    expect(screen.getByText("₹279.66/NOS")).toBeInTheDocument();

    // Tax & total rows
    expect(screen.getByText("IGST @18%")).toBeInTheDocument();
    expect(screen.getByText("Round Off")).toBeInTheDocument();
    expect(screen.getByText("TOTAL")).toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();

    // HSN/SAC table
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(2);
    const hsnTable = tables[1];
    expect(within(hsnTable).getByText("HSN/SAC")).toBeInTheDocument();
    expect(within(hsnTable).getByText("7326")).toBeInTheDocument();
    expect(within(hsnTable).getByText("7616")).toBeInTheDocument();
    expect(within(hsnTable).getByText("IGST")).toBeInTheDocument();

    // Bank Details, QR, Terms, Authorised Signatory
    expect(screen.getByText("Bank Details")).toBeInTheDocument();
    expect(screen.getByText("IDFB0020169")).toBeInTheDocument();
    expect(screen.getByText("50629366644")).toBeInTheDocument();
    expect(screen.getByText("Payment QR Code")).toBeInTheDocument();
    expect(screen.getByText("kieshnaenterprises@idfc")).toBeInTheDocument();
    expect(screen.getByText("Terms and Conditions")).toBeInTheDocument();
    expect(screen.getByText("Authorised Signatory For KIESHNA ENTERPRISES")).toBeInTheDocument();
  });

  it("renders CGST and SGST breakdown columns for intra-state invoices", () => {
    render(
      <SalesInvoicePreview
        mode="sales"
        org={sellerOrg}
        invoiceNumber="INV-2026-050"
        invoiceDate="2026-12-15"
        party={{ ...buyerParty, state: "Uttar Pradesh", state_code: "09", gstin: "09ADIPV6751A2ZJ" }}
        lines={[
          {
            id: "line-1",
            productName: "IRON LADDER 5 STEP",
            hsn: "7326",
            quantity: 2,
            unit: "PCS",
            rate: 1000,
            discountPercent: 0,
            taxRate: 18,
            taxableAmount: 2000,
            cgstAmount: 180,
            sgstAmount: 180,
            igstAmount: 0,
            lineTotal: 2360,
          },
        ]}
        subtotal={2000}
        taxableTotal={2000}
        cgstTotal={180}
        sgstTotal={180}
        igstTotal={0}
        taxTotal={360}
        isInterState={false}
        additionalCharges={[]}
        additionalChargesBase={0}
        additionalChargesTax={0}
        discountAmount={0}
        roundOff={0}
        grandTotal={2360}
        amountReceived={0}
        balanceAmount={2360}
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

    expect(screen.getByText("CGST @9%")).toBeInTheDocument();
    expect(screen.getByText("SGST @9%")).toBeInTheDocument();
    const hsnTable = screen.getAllByRole("table")[1];
    expect(within(hsnTable).getByText("CGST")).toBeInTheDocument();
    expect(within(hsnTable).getByText("SGST")).toBeInTheDocument();
  });

  it("recovers corrupted object-spread bank_accounts setting without throwing u.find error in TaxInvoiceModal", async () => {
    localStorage.setItem(
      "himgiri_biller_setting_bank_accounts",
      JSON.stringify({ "0": bankAccount })
    );

    const doc: BusinessDocument = {
      id: "doc-bank-recover",
      organizationId: "org-1",
      docType: "sales_invoice",
      documentNumber: "KE/26-27/305",
      partyName: "M/S RIDDHI VRIDDHI & CO.",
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

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <TaxInvoiceModal open={true} onOpenChange={() => {}} document={doc} />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("IDFB0020169")).toBeInTheDocument();
    expect(screen.getByText("50629366644")).toBeInTheDocument();
    localStorage.removeItem("himgiri_biller_setting_bank_accounts");
  });
});
