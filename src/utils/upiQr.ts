import QRCode from "qrcode";
import type { BankAccountRecord } from "@/hooks/useStoreSettings";

export interface UpiQrPayload {
  uri: string | null;
  vpa: string | null;
  payeeName: string;
}

/**
 * Resolves the UPI VPA and `upi://pay` URI for a bank account and invoice total.
 */
export function buildUpiPaymentUri(
  account: BankAccountRecord | null | undefined,
  totalAmount: number,
  options?: { payeeName?: string; invoiceNo?: string }
): UpiQrPayload {
  if (!account) {
    return { uri: null, vpa: null, payeeName: "" };
  }

  const trimmedUpi = (account.upiId || "").trim();
  const trimmedAc = (account.accountNumber || "").trim();
  const trimmedIfsc = (account.ifscCode || "").trim().toLowerCase();

  const vpa =
    trimmedUpi ||
    (trimmedAc && trimmedIfsc ? `${trimmedAc}@${trimmedIfsc}.ifsc.npci` : null);

  const payeeName =
    (account.accountHolderName || options?.payeeName || account.accountName || "Merchant").trim();

  if (!vpa) {
    return { uri: null, vpa: null, payeeName };
  }

  const params = new URLSearchParams();
  params.set("pa", vpa);
  params.set("pn", payeeName);
  if (Number.isFinite(totalAmount) && totalAmount > 0) {
    params.set("am", totalAmount.toFixed(2));
  }
  params.set("cu", "INR");
  if (options?.invoiceNo?.trim()) {
    params.set("tn", `Invoice ${options.invoiceNo.trim()}`);
  }

  return {
    uri: `upi://pay?${params.toString()}`,
    vpa,
    payeeName,
  };
}

/**
 * Generates a PNG data URL for the given UPI URI.
 */
export async function generateUpiQrDataUrl(uri: string, width = 180): Promise<string> {
  return QRCode.toDataURL(uri, {
    width,
    margin: 1,
    errorCorrectionLevel: "M",
  });
}
