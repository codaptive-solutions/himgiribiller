import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import type { BusinessDocument } from "@/types/documents";
import { readActiveBrandSnapshot, STORE_METADATA } from "@/config/brand";
import { numberToIndianRupees } from "@/utils/numberToWords";

function getShareBrandIdentity() {
  const brand = readActiveBrandSnapshot();
  const isScratch = Boolean(brand.is_custom_scratch);
  const name = brand.store_name?.trim() || (isScratch ? "Invoice" : STORE_METADATA.name);
  const legal = brand.legal_name?.trim() || (isScratch ? "" : STORE_METADATA.legalName);
  const gst = isScratch ? "" : STORE_METADATA.gstNumber;
  const address = isScratch ? "" : STORE_METADATA.address;
  const fileTag = name
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase() || "INVOICE";
  return { name, legal, gst, address, fileTag, footerNote: brand.whatsapp_footer?.trim() || "" };
}

export async function captureElementToA4PdfBlob(element: HTMLElement): Promise<Blob> {
  const captureId = `pdf-capture-${Date.now()}`;
  element.setAttribute("data-pdf-capture", captureId);
  try {
    if (typeof document !== "undefined" && "fonts" in document) {
      await document.fonts.ready;
    }

    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      windowWidth: 1024,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDoc) => {
        const target = clonedDoc.querySelector<HTMLElement>(
          `[data-pdf-capture="${captureId}"]`
        );
        if (!target) return;

        target.style.width = "794px";
        target.style.minWidth = "794px";
        target.style.maxWidth = "794px";
        target.style.padding = "24px";
        target.style.backgroundColor = "#ffffff";
        target.style.overflow = "visible";
        target.style.maxHeight = "none";
        target.style.boxSizing = "border-box";

        target
          .querySelectorAll<HTMLElement>(".overflow-x-auto, .overflow-y-auto, table")
          .forEach((node) => {
            node.style.overflow = "visible";
            node.style.maxHeight = "none";
            if (node.tagName === "TABLE") {
              node.style.width = "100%";
              node.style.minWidth = "0";
            }
          });
      },
    });

    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = 0;
    pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 1) {
      position = heightLeft - imgHeight;
      pdf.addPage();
      pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    return pdf.output("blob");
  } finally {
    element.removeAttribute("data-pdf-capture");
  }
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function generateInvoicePdfBlob(
  doc: BusinessDocument,
  element?: HTMLElement | null
): Promise<Blob> {
  if (element) {
    try {
      return await captureElementToA4PdfBlob(element);
    } catch {
      // fall through to vector jsPDF fallback
    }
  }

  const shareBrand = getShareBrandIdentity();
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  pdf.setFontSize(16);
  pdf.text(shareBrand.name, 14, 18);
  pdf.setFontSize(9);
  const subParts = [shareBrand.legal, shareBrand.gst ? `GSTIN: ${shareBrand.gst}` : ""].filter(Boolean);
  if (subParts.length > 0) {
    pdf.text(subParts.join(" | "), 14, 24);
  }
  if (shareBrand.address) {
    pdf.text(shareBrand.address, 14, 29);
  }

  pdf.setFontSize(12);
  pdf.text(`Invoice: ${doc.documentNumber}`, 14, 40);
  pdf.setFontSize(10);
  pdf.text(`Date: ${doc.docDate}`, 140, 40);
  let y = 47;
  pdf.text(`Bill To: ${doc.partyName}`, 14, y);
  y += 6;
  if (
    doc.billingAddress &&
    doc.partyAddress &&
    doc.billingAddress.trim() !== doc.partyAddress.trim()
  ) {
    pdf.text(`Ship To: ${doc.partyName} — ${doc.billingAddress}`.slice(0, 95), 14, y);
    y += 6;
  }
  if (doc.partyGstin) {
    pdf.text(`GSTIN: ${doc.partyGstin}`, 14, y);
    y += 6;
  }

  y = Math.max(y + 5, 64);
  pdf.setFontSize(9);
  pdf.text("Item", 14, y);
  pdf.text("HSN", 105, y);
  pdf.text("Qty", 132, y);
  pdf.text("Total (INR)", 165, y);
  y += 4;
  pdf.line(14, y, 196, y);
  y += 6;

  for (const it of doc.items) {
    pdf.text(String(it.productName).slice(0, 48), 14, y);
    pdf.text(it.hsn || "76169990", 105, y);
    pdf.text(String(it.quantity), 132, y);
    pdf.text(it.lineTotal.toFixed(2), 165, y);
    y += 6;
    if (y > 265) {
      pdf.addPage();
      y = 20;
    }
  }

  y += 4;
  pdf.line(14, y, 196, y);
  y += 8;
  pdf.setFontSize(11);
  pdf.text(`Grand Total: INR ${doc.grandTotal.toFixed(2)}`, 14, y);
  y += 6;
  pdf.setFontSize(9);
  pdf.text(numberToIndianRupees(doc.grandTotal), 14, y);

  return pdf.output("blob");
}

export async function downloadInvoicePdf(doc: BusinessDocument, element?: HTMLElement | null) {
  const shareBrand = getShareBrandIdentity();
  const blob = await generateInvoicePdfBlob(doc, element);
  triggerBlobDownload(blob, `${doc.documentNumber}_${shareBrand.fileTag}.pdf`);
}

export function shareInvoiceOnWhatsApp(doc: BusinessDocument) {
  const shareBrand = getShareBrandIdentity();
  const phoneDigits = (doc.partyPhone || "").replace(/[^0-9]/g, "");
  const formattedPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;
  const headerLine = shareBrand.legal ? `${shareBrand.name} (${shareBrand.legal})` : shareBrand.name;
  const text = encodeURIComponent(
    `*${headerLine}*\n` +
      `Tax Invoice: *${doc.documentNumber}*\n` +
      `Date: ${doc.docDate}\n` +
      `Party: ${doc.partyName}\n` +
      `Taxable: ₹${doc.taxableTotal.toFixed(2)} | GST: ₹${doc.taxTotal.toFixed(2)}\n` +
      `*Grand Total: ₹${doc.grandTotal.toFixed(2)}*\n` +
      `Status: ${doc.status.toUpperCase()}` +
      (shareBrand.footerNote ? `\n${shareBrand.footerNote}` : "")
  );
  const base = formattedPhone
    ? `https://wa.me/${formattedPhone}?text=${text}`
    : `https://wa.me/?text=${text}`;
  window.open(base, "_blank", "noopener,noreferrer");
}
