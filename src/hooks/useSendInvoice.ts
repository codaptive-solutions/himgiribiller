import { useState } from "react";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import type { BusinessDocument } from "@/types/documents";
import { toast } from "sonner";

export function useSendInvoice() {
  const [sending, setSending] = useState(false);

  const sendEmailInvoice = async (doc: BusinessDocument) => {
    if (!isSupabaseConfigured) {
      toast.error("Email service is not configured yet.");
      return false;
    }
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-order-invoice", {
        body: {
          invoiceNumber: doc.documentNumber,
          customerEmail: doc.partyEmail,
          customerName: doc.partyName,
          companyName: doc.partyName,
          gstin: doc.partyGstin,
          deliveryAddress: doc.partyAddress,
          paymentMethod: doc.paymentMethod,
          items: doc.items.map((it) => ({
            name: it.productName,
            hsnCode: it.hsn,
            quantity: it.quantity,
            price: it.rate,
            taxableAmount: it.taxableAmount,
            lineTotal: it.lineTotal,
          })),
          taxableTotal: doc.taxableTotal,
          cgstTotal: doc.cgstTotal,
          sgstTotal: doc.sgstTotal,
          igstTotal: doc.igstTotal,
          grandTotal: doc.grandTotal,
        },
      });
      if (error || data?.error) {
        throw new Error(error?.message || data?.error);
      }
      toast.success(`Tax Invoice ${doc.documentNumber} emailed successfully.`);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Email dispatch failed");
      return false;
    } finally {
      setSending(false);
    }
  };

  return { sendEmailInvoice, sending };
}
