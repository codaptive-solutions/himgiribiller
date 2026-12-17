import { useEffect, useState, useCallback, useRef } from "react";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { useOrganization } from "@/hooks/useOrganization";
import { useAuth } from "@/contexts/AuthContext";
import {
  buildInvoiceDraftFromMartOrder,
  type MartLiveOrder,
} from "@/lib/martOrdersBridge";
import { documentsService } from "@/services/documentsService";
import { productsService } from "@/services/productsService";
import { partiesService } from "@/services/partiesService";
import { networkInvoicingService } from "@/services/networkInvoicingService";
import { playNetworkChimeAndVibrate } from "@/hooks/useNetworkInvoices";
import { toast } from "sonner";
import type { BusinessDocument } from "@/types/documents";

export function useMartLiveOrders() {
  const { org, orgId, isPrimarySeller } = useOrganization();
  const { user } = useAuth();
  const [orders, setOrders] = useState<MartLiveOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(false);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const initialRef = useRef(false);

  const fetchMirrorOrders = useCallback(async () => {
    if (!isSupabaseConfigured || !isPrimarySeller) {
      setOrders([]);
      setLoading(false);
      return;
    }

    try {
      const [{ data: mirrorRows, error }, { data: linkRows }] = await Promise.all([
        supabase
          .from("mart_orders_mirror")
          .select("*")
          .order("mart_created_at", { ascending: false })
          .limit(150),
        orgId
          ? supabase
              .from("mart_order_invoice_links")
              .select("mart_order_id, document_id, network_invoice_id")
              .eq("org_id", orgId)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      if (error) throw error;

      const linkMap = new Map(
        (linkRows || []).map((l: any) => [
          l.mart_order_id,
          { documentId: l.document_id, networkInvoiceId: l.network_invoice_id },
        ])
      );

      const mapped: MartLiveOrder[] = (mirrorRows || []).map((r: any) => {
        const link = linkMap.get(r.id);
        return {
          ...r,
          items: Array.isArray(r.items) ? r.items : [],
          subtotal: Number(r.subtotal || 0),
          discount: Number(r.discount || 0),
          delivery_charge: Number(r.delivery_charge || 0),
          total: Number(r.total || 0),
          linked_document_id: link?.documentId || null,
          linked_network_invoice_id: link?.networkInvoiceId || null,
        };
      });

      if (initialRef.current) {
        for (const o of mapped) {
          if (!knownIdsRef.current.has(o.id)) {
            knownIdsRef.current.add(o.id);
            playNetworkChimeAndVibrate();
            toast.info(`New Live Order #${o.order_number}`, {
              description: `${o.customer_name} • ₹${o.total.toLocaleString("en-IN")}`,
            });
          }
        }
      } else {
        mapped.forEach((o) => knownIdsRef.current.add(o.id));
        initialRef.current = true;
      }

      setOrders(mapped);
    } catch (err) {
      console.warn("[useMartLiveOrders] fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, [isPrimarySeller, orgId]);

  const syncFromMart = useCallback(async () => {
    if (!isSupabaseConfigured || !isPrimarySeller) return;
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke("mart-orders-bridge", {
        body: { action: "sync_from_mart" },
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      await fetchMirrorOrders();
      toast.success(`Synced ${data?.syncedCount ?? 0} live orders`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sync live orders");
    } finally {
      setSyncing(false);
    }
  }, [isPrimarySeller, fetchMirrorOrders]);

  const updateOrderStatus = useCallback(
    async (order: MartLiveOrder, status: string, remark = "") => {
      if (!isPrimarySeller) {
        toast.error("Live Store Orders is only available for Himgiri.");
        return false;
      }
      try {
        const { data, error } = await supabase.functions.invoke("mart-orders-bridge", {
          body: {
            action: "update_status",
            orderId: order.id,
            status,
            remark,
            customerName: order.customer_name,
            deliveryAddress: order.delivery_address,
          },
        });
        if (error) throw new Error(error.message);
        if (data?.error) throw new Error(data.error);

        toast.success(
          `Order #${order.order_number} → ${status.toUpperCase()}${
            data?.stockflowSynced ? " (Synced to Store & Factory)" : " (Synced to Store)"
          }`
        );
        await fetchMirrorOrders();
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to update order status");
        return false;
      }
    },
    [fetchMirrorOrders, isPrimarySeller]
  );

  const convertOrderToInvoice = useCallback(
    async (order: MartLiveOrder, sendToNetwork = true): Promise<BusinessDocument | null> => {
      if (!org || !orgId || !isPrimarySeller) return null;
      if (order.linked_document_id) {
        toast.info("This Mart order already has a linked GST Sales Invoice.");
        return null;
      }

      const [catalogProducts, customers] = await Promise.all([
        productsService.list(orgId).catch(() => []),
        partiesService.listCustomers(orgId).catch(() => []),
      ]);

      const matchedCustomer = customers.find(
        (c) =>
          (order.user_id && c.mart_user_id === order.user_id) ||
          (order.gstin && c.gstin && c.gstin.toUpperCase() === order.gstin.toUpperCase()) ||
          (order.customer_phone &&
            c.phone &&
            c.phone.replace(/\D/g, "").slice(-10) ===
              order.customer_phone.replace(/\D/g, "").slice(-10))
      );

      const { items, totals, isInterState, defaultTaxType, effectiveStepRate, effectiveLitreRate } =
        buildInvoiceDraftFromMartOrder(order, org.state_code, {
          products: catalogProducts,
          fallbackStepRate: matchedCustomer?.step_rate || 0,
          fallbackLitreRate: matchedCustomer?.litre_rate || 0,
        });
      const docNumber = await documentsService.nextNumber(orgId, "sales_invoice");
      const nowIso = new Date().toISOString();
      const isPaid =
        order.payment_method?.toLowerCase() === "upi" ||
        order.payment_method?.toLowerCase() === "prepaid";

      const doc = await documentsService.saveDocument(
        {
          organizationId: orgId,
          docType: "sales_invoice",
          defaultTaxType,
          documentNumber: docNumber,
          referenceNumber: order.order_number,
          partyId: matchedCustomer?.id,
          partyName: order.company_name || order.customer_name,
          partyPhone: order.customer_phone,
          partyEmail: order.customer_email,
          partyGstin: order.gstin,
          partyAddress: order.delivery_address,
          placeOfSupply: isInterState
            ? order.state || "27-Maharashtra"
            : `${org.state_code || "09"}-${org.state || "Uttar Pradesh"}`,
          docDate: nowIso.split("T")[0],
          dueDate: nowIso.split("T")[0],
          paymentTerms: isPaid ? "Paid" : "Due on Receipt",
          paymentMethod: order.payment_method || "Credit",
          items,
          subtotal: totals.rawSubtotal,
          discountTotal: totals.totalDiscount,
          taxableTotal: totals.taxableTotal,
          cgstTotal: totals.cgstTotal,
          sgstTotal: totals.sgstTotal,
          igstTotal: totals.igstTotal,
          taxTotal: totals.taxTotal,
          roundOff: totals.roundOff,
          grandTotal: totals.grandTotal,
          paidAmount: isPaid ? totals.grandTotal : 0,
          balanceDue: isPaid ? 0 : totals.grandTotal,
          status: isPaid ? "paid" : "unpaid",
          notes: `Generated from Live Mart Order #${order.order_number}${
            effectiveStepRate > 0 ? ` • Partner Step Rate: ₹${effectiveStepRate}/step` : ""
          }${
            effectiveLitreRate > 0 ? ` • Tank Rate: ₹${effectiveLitreRate}/L` : ""
          }`,
          martOrderId: order.id,
          created_at: nowIso,
        },
        user?.id
      );

      let networkInvoiceId: string | null = null;
      if (sendToNetwork) {
        const matchedBuyer = await networkInvoicingService.findConnectedOrganization({
          phone: order.customer_phone,
          gstin: order.gstin,
          name: order.company_name || order.customer_name,
          excludeOrgId: orgId,
        });
        if (matchedBuyer) {
          const netInv = await networkInvoicingService.sendNetworkInvoice({
            senderOrg: org,
            senderUserId: user?.id,
            document: doc,
            recipientOrg: matchedBuyer,
          });
          networkInvoiceId = netInv.id;
        }
      }

      if (isSupabaseConfigured) {
        await supabase.from("mart_order_invoice_links").upsert(
          {
            mart_order_id: order.id,
            org_id: orgId,
            document_id: doc.id,
            network_invoice_id: networkInvoiceId,
            created_by: user?.id || null,
          },
          { onConflict: "mart_order_id,org_id" }
        );
      }

      toast.success(
        networkInvoiceId
          ? `GST Invoice #${docNumber} created & dispatched via B2B Network!`
          : `GST Invoice #${docNumber} created for ${order.order_number}!`
      );
      await fetchMirrorOrders();
      return doc;
    },
    [org, orgId, user?.id, fetchMirrorOrders]
  );

  useEffect(() => {
    fetchMirrorOrders();
    if (!isSupabaseConfigured || !isPrimarySeller) return;

    const channel = supabase
      .channel("biller-mart-orders-live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "mart_orders_mirror" },
        () => fetchMirrorOrders()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "mart_order_invoice_links" },
        () => fetchMirrorOrders()
      )
      .subscribe((status) => {
        setIsRealtimeConnected(status === "SUBSCRIBED");
      });

    const interval = setInterval(fetchMirrorOrders, 20_000);
    return () => {
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [fetchMirrorOrders, isPrimarySeller]);

  return {
    orders,
    loading,
    syncing,
    isRealtimeConnected,
    syncFromMart,
    updateOrderStatus,
    convertOrderToInvoice,
    refresh: fetchMirrorOrders,
  };
}
