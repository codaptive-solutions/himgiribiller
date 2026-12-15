import type { OrgData } from "@/hooks/useOrganization";
import type { PartyRecord } from "@/services/partiesService";
import type { BankAccountRecord } from "@/hooks/useStoreSettings";
import { formatINR } from "@/lib/utils";
import { numberToIndianRupees } from "@/utils/numberToWords";
import HimgiriLogo from "@/assets/logo.svg";
import CredSmartLogo from "@/assets/credsmart-logo.jpg";

export interface PreviewInvoiceLine {
  id: string;
  productName: string;
  hsn: string;
  quantity: number;
  unit: string;
  rate: number;
  discountPercent: number;
  taxRate: number;
  lineTotal: number;
}

export interface PreviewAdditionalCharge {
  id: string;
  name: string;
  amount: string;
  taxRate: string;
}

export interface PreviewShippingAddress {
  name?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  phone?: string;
}

interface SalesInvoicePreviewProps {
  mode?: "sales" | "purchase" | "quotation" | "delivery_challan" | "proforma_invoice";
  org: OrgData | null;
  invoiceNumber: string;
  originalInvoiceNumber?: string;
  invoiceDate: string;
  dueDate?: string;
  showDueDate?: boolean;
  poNumber?: string;
  ewayBillNumber?: string;
  vehicleNumber?: string;
  party: PartyRecord | null;
  shippingAddress?: PreviewShippingAddress | null;
  lines: PreviewInvoiceLine[];
  subtotal: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  taxTotal: number;
  isInterState: boolean;
  additionalCharges: PreviewAdditionalCharge[];
  additionalChargesBase: number;
  additionalChargesTax: number;
  discountAmount: number;
  roundOff: number;
  grandTotal: number;
  amountReceived: number;
  balanceAmount: number;
  showNotes: boolean;
  notes: string;
  showTerms: boolean;
  terms: string;
  bankAccount: BankAccountRecord | null;
  qrCodeDataUrl: string | null;
  qrVpa: string | null;
  signatureDataUrl: string | null;
}

function formatSlashDate(iso: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function SalesInvoicePreview({
  mode = "sales",
  org,
  invoiceNumber,
  originalInvoiceNumber,
  invoiceDate,
  dueDate,
  showDueDate,
  poNumber,
  ewayBillNumber,
  vehicleNumber,
  party,
  shippingAddress,
  lines,
  taxableTotal,
  cgstTotal,
  sgstTotal,
  igstTotal,
  taxTotal,
  isInterState,
  additionalCharges,
  additionalChargesBase,
  additionalChargesTax,
  discountAmount,
  roundOff,
  grandTotal,
  amountReceived,
  balanceAmount,
  showNotes,
  notes,
  showTerms,
  terms,
  bankAccount,
  qrCodeDataUrl,
  qrVpa,
  signatureDataUrl,
}: SalesInvoicePreviewProps) {
  const isPurchase = mode === "purchase";
  const isQuotation = mode === "quotation";
  const isDeliveryChallan = mode === "delivery_challan";
  const isProforma = mode === "proforma_invoice";
  const isNonPaymentDoc = isQuotation || isDeliveryChallan || isProforma;
  const docTitle = isPurchase
    ? "PURCHASE INVOICE"
    : isQuotation
    ? "QUOTATION / ESTIMATE"
    : isDeliveryChallan
    ? "DELIVERY CHALLAN"
    : isProforma
    ? "PROFORMA INVOICE"
    : "SALES INVOICE";
  const hasLineDiscounts = lines.some((l) => l.discountPercent > 0);
  const hasLineTax = lines.some((l) => l.taxRate > 0);
  const amountInWords =
    grandTotal === 0 ? "Zero Rupees" : numberToIndianRupees(grandTotal);

  const termsLines = terms
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const billToPartyName =
    party?.name || party?.company_name || (isPurchase ? "Supplier" : "Cash Sale");
  const showShipTo =
    !isPurchase && Boolean(party || shippingAddress?.address || shippingAddress?.name);
  const shipPartyName =
    party?.name || party?.company_name || shippingAddress?.name || "Cash Sale";
  const customShipName =
    shippingAddress?.name &&
    shippingAddress.name.trim() !== "Business Name" &&
    shippingAddress.name.trim().toLowerCase() !== shipPartyName.trim().toLowerCase()
      ? shippingAddress.name.trim()
      : "";
  const shipMobile = shippingAddress?.phone || party?.phone || (!party && org?.phone);
  const shipAddressText = shippingAddress?.address || party?.address || "";
  const shipLocationMeta = [
    shippingAddress?.city ?? party?.city,
    shippingAddress?.state ?? party?.state,
    shippingAddress?.pincode ?? party?.pincode,
  ]
    .filter(
      (part): part is string =>
        Boolean(part && !shipAddressText.toLowerCase().includes(part.toLowerCase()))
    )
    .join(", ");

  return (
    <div className="max-w-[794px] mx-auto bg-white text-slate-900 border border-slate-200 shadow-sm rounded-sm overflow-hidden">
      <div className="p-8 sm:p-10 space-y-6">
        {/* Top Document Type & Seller Header with Himgiri Ladders Logo */}
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-3 flex-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-bold tracking-wide text-slate-800 uppercase">
                {docTitle}
              </span>
              <span className="px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide border border-slate-400 text-slate-600 rounded-sm">
                ORIGINAL FOR RECIPIENT
              </span>
            </div>

            {/* Seller Details */}
            <div className="space-y-1">
              <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                {org?.name || "Himgiri Ladders"}
              </h2>
              {org?.address && (
                <p className="text-xs text-slate-600">{org.address}</p>
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-700">
                {org?.phone && (
                  <span>
                    <span className="font-semibold">Mobile:</span> {org.phone}
                  </span>
                )}
                {org?.gstin && (
                  <span>
                    <span className="font-semibold">GSTIN:</span> {org.gstin}
                  </span>
                )}
                {org?.state && (
                  <span>
                    <span className="font-semibold">State:</span> {org.state}
                    {org.state_code ? ` (${org.state_code})` : ""}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-end">
            <img
              src={org?.logo_url || HimgiriLogo}
              alt={org?.name || "Himgiri Ladders"}
              className="h-14 sm:h-16 w-auto object-contain"
            />
          </div>
        </div>

        {/* Thick Black Rule & Invoice Metadata Strip */}
        <div className="border-t-[4px] border-slate-950">
          <div className="bg-slate-100 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span>
                <span className="font-semibold text-slate-800">
                  {isQuotation
                    ? "Quotation No.:"
                    : isDeliveryChallan
                    ? "Challan No.:"
                    : isProforma
                    ? "Proforma Invoice No.:"
                    : "Invoice No.:"}
                </span>{" "}
                <span className="font-mono text-slate-900">{invoiceNumber || "1"}</span>
              </span>
              {isPurchase && originalInvoiceNumber?.trim() && (
                <span>
                  <span className="font-semibold text-slate-800">Original Inv. No.:</span>{" "}
                  <span className="font-mono text-slate-900">{originalInvoiceNumber}</span>
                </span>
              )}
              {showDueDate && dueDate && (
                <span>
                  <span className="font-semibold text-slate-800">Due Date:</span>{" "}
                  <span className="font-mono text-slate-900">
                    {formatSlashDate(dueDate)}
                  </span>
                </span>
              )}
              {poNumber?.trim() && (
                <span>
                  <span className="font-semibold text-slate-800">PO No.:</span>{" "}
                  {poNumber}
                </span>
              )}
              {ewayBillNumber?.trim() && (
                <span>
                  <span className="font-semibold text-slate-800">E-Way Bill:</span>{" "}
                  <span className="font-mono text-slate-900 break-all">{ewayBillNumber}</span>
                </span>
              )}
              {vehicleNumber?.trim() && (
                <span>
                  <span className="font-semibold text-slate-800">Vehicle No.:</span>{" "}
                  {vehicleNumber}
                </span>
              )}
            </div>
            <span>
              <span className="font-semibold text-slate-800">
                {isQuotation
                  ? "Quotation Date:"
                  : isDeliveryChallan
                  ? "Challan Date:"
                  : isProforma
                  ? "Proforma Invoice Date:"
                  : "Invoice Date:"}
              </span>{" "}
              <span className="font-mono text-slate-900">
                {formatSlashDate(invoiceDate)}
              </span>
            </span>
          </div>
        </div>

        {/* Bill To / Bill From (+ Ship To) Section */}
        <div
          className={
            showShipTo
              ? "grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs"
              : "space-y-1 text-xs"
          }
        >
          <div className="space-y-1 text-xs">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {isPurchase ? "BILL FROM" : "BILL TO"}
            </p>
            <p className="text-sm font-bold text-slate-950">{billToPartyName}</p>
            {(party?.phone || (!party && org?.phone)) && (
              <p className="text-slate-700">
                <span className="font-semibold">Mobile:</span>{" "}
                {party?.phone || org?.phone}
              </p>
            )}
            {party?.address && <p className="text-slate-600">{party.address}</p>}
            {party?.gstin && (
              <p className="text-slate-700">
                <span className="font-semibold">GSTIN:</span> {party.gstin}
              </p>
            )}
          </div>

          {showShipTo && (
            <div className="space-y-1 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                SHIP TO
              </p>
              <p className="text-sm font-bold text-slate-950">{shipPartyName}</p>
              {customShipName && (
                <p className="text-xs font-medium text-slate-800">{customShipName}</p>
              )}
              {shipMobile && (
                <p className="text-slate-700">
                  <span className="font-semibold">Mobile:</span> {shipMobile}
                </p>
              )}
              {shipAddressText && <p className="text-slate-600">{shipAddressText}</p>}
              {shipLocationMeta && <p className="text-slate-600">{shipLocationMeta}</p>}
            </div>
          )}
        </div>

        {/* Items Table */}
        <div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-y-2 border-slate-900 text-slate-800 uppercase">
                <th className="py-2 pr-3 text-left font-semibold">ITEMS</th>
                <th className="py-2 px-2 text-right font-semibold w-20">QTY.</th>
                <th className="py-2 px-2 text-right font-semibold w-24">RATE</th>
                {hasLineDiscounts && (
                  <th className="py-2 px-2 text-right font-semibold w-20">DISC.</th>
                )}
                {hasLineTax && (
                  <th className="py-2 px-2 text-right font-semibold w-20">TAX</th>
                )}
                <th className="py-2 pl-2 text-right font-semibold w-28">AMOUNT</th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr>
                  <td
                    colSpan={4 + (hasLineDiscounts ? 1 : 0) + (hasLineTax ? 1 : 0)}
                    className="h-28"
                  />
                </tr>
              ) : (
                lines.map((line) => (
                  <tr key={line.id} className="border-b border-slate-200 align-top">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">{line.productName}</p>
                      {line.hsn && (
                        <p className="text-[11px] text-slate-500">HSN: {line.hsn}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-800">
                      {line.quantity} {line.unit}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-800">
                      {formatINR(line.rate)}
                    </td>
                    {hasLineDiscounts && (
                      <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                        {line.discountPercent > 0 ? `${line.discountPercent}%` : "-"}
                      </td>
                    )}
                    {hasLineTax && (
                      <td className="py-2.5 px-2 text-right font-mono text-slate-700">
                        {line.taxRate > 0 ? `${line.taxRate}%` : "-"}
                      </td>
                    )}
                    <td className="py-2.5 pl-2 text-right font-mono font-medium text-slate-900">
                      {formatINR(line.lineTotal)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          {/* SUBTOTAL Band */}
          <div className="border-y-2 border-slate-900 py-2 flex items-center justify-between text-xs font-bold text-slate-900 uppercase">
            <span>SUBTOTAL</span>
            <span className="font-mono">{formatINR(taxableTotal)}</span>
          </div>
        </div>

        {/* Lower Split: Notes/Terms/Bank/QR on Left, Totals/Words/Signature on Right */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-1 text-xs">
          {/* Left Side */}
          <div className="md:col-span-7 space-y-4">
            {showNotes && notes.trim() && (
              <div className="space-y-1">
                <p className="font-bold uppercase text-slate-900">NOTES</p>
                <p className="text-slate-700 whitespace-pre-line leading-relaxed">
                  {notes}
                </p>
              </div>
            )}

            {showTerms && termsLines.length > 0 && (
              <div className="space-y-1">
                <p className="font-bold uppercase text-slate-900">
                  TERMS AND CONDITIONS
                </p>
                <div className="space-y-0.5 text-slate-700 leading-relaxed">
                  {termsLines.map((line, idx) => (
                    <p key={idx}>{line}</p>
                  ))}
                </div>
              </div>
            )}

            {(bankAccount || qrCodeDataUrl) && (
              <div className="flex flex-wrap items-start gap-5 pt-2">
                {bankAccount && (
                  <div className="space-y-0.5 text-[11px] text-slate-700">
                    <p className="text-xs font-bold uppercase text-slate-900">
                      BANK DETAILS
                    </p>
                    <p className="font-semibold text-slate-800">
                      {bankAccount.accountName}
                    </p>
                    {(bankAccount.bankName || bankAccount.branchName) && (
                      <p>
                        {[bankAccount.bankName, bankAccount.branchName]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    )}
                    {bankAccount.accountNumber && (
                      <p>A/c No.: {bankAccount.accountNumber}</p>
                    )}
                    {bankAccount.ifscCode && <p>IFSC: {bankAccount.ifscCode}</p>}
                    {bankAccount.accountHolderName && (
                      <p>Holder: {bankAccount.accountHolderName}</p>
                    )}
                    {bankAccount.upiId && <p>UPI ID: {bankAccount.upiId}</p>}
                  </div>
                )}

                {qrCodeDataUrl && (
                  <div className="text-center space-y-1">
                    <img
                      src={qrCodeDataUrl}
                      alt="UPI Payment QR"
                      className="w-24 h-24 border border-slate-200 rounded-sm p-1 bg-white"
                    />
                    {qrVpa && (
                      <p className="text-[10px] text-slate-600 max-w-[110px] truncate">
                        {qrVpa}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Side */}
          <div className="md:col-span-5 space-y-3">
            <div className="space-y-1.5">
              {additionalCharges.map((charge) => {
                const base = Math.max(0, Number(charge.amount) || 0);
                if (!charge.name.trim() && base === 0) return null;
                return (
                  <div key={charge.id} className="flex items-center justify-between text-slate-700">
                    <span>{charge.name || "Additional Charge"}</span>
                    <span className="font-mono">{formatINR(base)}</span>
                  </div>
                );
              })}

              {(taxTotal > 0 || additionalChargesTax > 0) && (
                <>
                  {isInterState ? (
                    <div className="flex items-center justify-between text-slate-700">
                      <span>IGST</span>
                      <span className="font-mono">
                        {formatINR(igstTotal + additionalChargesTax)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-slate-700">
                        <span>CGST</span>
                        <span className="font-mono">
                          {formatINR(cgstTotal + additionalChargesTax / 2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-700">
                        <span>SGST</span>
                        <span className="font-mono">
                          {formatINR(sgstTotal + additionalChargesTax / 2)}
                        </span>
                      </div>
                    </>
                  )}
                </>
              )}

              {discountAmount > 0 && (
                <div className="flex items-center justify-between text-slate-700">
                  <span>Discount</span>
                  <span className="font-mono">-{formatINR(discountAmount)}</span>
                </div>
              )}

              {roundOff !== 0 && (
                <div className="flex items-center justify-between text-slate-700">
                  <span>Round Off</span>
                  <span className="font-mono">
                    {roundOff > 0 ? "+" : "-"}
                    {formatINR(Math.abs(roundOff))}
                  </span>
                </div>
              )}

              <div className="border-t border-slate-900 pt-1.5 flex items-center justify-between font-bold text-slate-950">
                <span>Total Amount</span>
                <span className="font-mono">{formatINR(grandTotal)}</span>
              </div>

              {!isNonPaymentDoc && (
                <div className="border-t border-slate-200 pt-1.5 flex items-center justify-between text-slate-700">
                  <span>{isPurchase ? "Paid Amount" : "Received Amount"}</span>
                  <span className="font-mono">{formatINR(amountReceived)}</span>
                </div>
              )}

              {balanceAmount > 0 && (
                <div className="flex items-center justify-between text-slate-800 font-medium">
                  <span>Balance Amount</span>
                  <span className="font-mono">{formatINR(balanceAmount)}</span>
                </div>
              )}
            </div>

            <div className="text-right pt-2 space-y-0.5">
              <p className="font-bold text-slate-900">Total Amount (in words)</p>
              <p className="text-slate-700">{amountInWords}</p>
            </div>

            {signatureDataUrl && (
              <div className="pt-4 flex flex-col items-end text-right">
                <img
                  src={signatureDataUrl}
                  alt="Authorised Signatory"
                  className="h-14 w-auto object-contain mb-1"
                />
                <p className="text-[11px] font-semibold text-slate-800 border-t border-slate-300 pt-1 px-2">
                  Authorised Signatory
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Powered By CREDSMART Footer */}
        <div className="pt-6 border-t border-slate-200 flex items-center justify-center">
          <div className="inline-flex flex-wrap items-center justify-center gap-2.5 px-4 py-2 rounded border border-slate-200 bg-white text-xs text-slate-600">
            <span className="font-medium">Powered By CREDSMART</span>
            <img
              src={CredSmartLogo}
              alt="CREDSMART"
              className="h-9 w-auto object-contain shrink-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
