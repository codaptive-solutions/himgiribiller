import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import type {
  NetworkInvoice,
  NetworkNotification,
  ConnectedOrgInfo,
} from "@/types/networkInvoicing";
import type { BusinessDocument, DocumentLineItem } from "@/types/documents";
import { documentsService } from "@/services/documentsService";
import { partiesService } from "@/services/partiesService";
import {
  productsService,
  getLocalCachedProducts,
  setLocalCachedProducts,
  notifyStockUpdated,
} from "@/services/productsService";
import { getLocalOrgRegistry, type OrgData } from "@/hooks/useOrganization";
import { generateSafeUuid } from "@/lib/utils";
import { inferLadderHsn } from "@/utils/bundlePricing";

const STORAGE_INVOICES_KEY = "himgiri_biller_network_invoices_v1";
const STORAGE_NOTIFICATIONS_KEY = "himgiri_biller_network_notifications_v1";

const IS_TEST_ENV =
  typeof import.meta !== "undefined" && (import.meta as any).env?.MODE === "test";

let networkChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== "undefined" && "BroadcastChannel" in window && !IS_TEST_ENV) {
    networkChannel = new BroadcastChannel("himgiri_biller_network_channel");
  }
} catch {
  // ignore
}

export function normalizePhoneNumber(phone?: string | null): string {
  if (!phone) return "";
  const digits = phone.replace(/[^0-9]/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function isUuid(id?: string | null): boolean {
  if (!id || typeof id !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id.trim());
}

const GENERIC_BUSINESS_STOP_WORDS = new Set([
  "pvt", "ltd", "limited", "private", "enterprises", "enterprise",
  "wholesale", "retail", "retailer", "wholesaler", "supermarket",
  "store", "stores", "shop", "shops", "trading", "traders", "trader",
  "services", "service", "company", "corp", "corporation", "llp",
  "agency", "mart", "supplies", "supply", "holdings", "group", "and", "the",
]);

export function isBusinessNameMatch(nameA?: string | null, nameB?: string | null): boolean {
  if (!nameA || !nameB) return false;
  const cleanA = nameA.trim().toLowerCase().replace(/[^\w\s]/g, "");
  const cleanB = nameB.trim().toLowerCase().replace(/[^\w\s]/g, "");
  if (!cleanA || !cleanB) return false;
  if (cleanA === cleanB) return true;

  const shorter = cleanA.length <= cleanB.length ? cleanA : cleanB;
  const longer = cleanA.length > cleanB.length ? cleanA : cleanB;
  if (shorter.length >= 3 && !GENERIC_BUSINESS_STOP_WORDS.has(shorter)) {
    if (longer.includes(shorter)) return true;
  }

  const wordsA = cleanA
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !GENERIC_BUSINESS_STOP_WORDS.has(w));
  const wordsB = cleanB
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !GENERIC_BUSINESS_STOP_WORDS.has(w));

  return wordsA.some((wa) => wordsB.includes(wa));
}

export function isInvoiceForOrg(
  inv: NetworkInvoice,
  orgId: string,
  orgPhone?: string,
  orgGstin?: string,
  orgName?: string,
  userName?: string,
  userEmail?: string,
  userPhone?: string
): boolean {
  if (!orgId) return false;
  // STRICT MULTI-TENANT ISOLATION: Sender org NEVER receives its own outward bill as inward
  if (inv.senderOrgId && inv.senderOrgId === orgId) return false;
  if (inv.recipientOrgId && inv.recipientOrgId === orgId) return true;

  const cleanPhone = normalizePhoneNumber(orgPhone) || normalizePhoneNumber(userPhone);
  if (cleanPhone && inv.recipientPhone && normalizePhoneNumber(inv.recipientPhone) === cleanPhone) {
    return true;
  }

  const cleanGstin = (orgGstin || "").toUpperCase().trim();
  if (cleanGstin && inv.recipientGstin && inv.recipientGstin.toUpperCase().trim() === cleanGstin) {
    return true;
  }

  if (isBusinessNameMatch(inv.recipientOrgName, orgName)) return true;
  if (userName && isBusinessNameMatch(inv.recipientOrgName, userName)) return true;

  if (userEmail) {
    const cleanEmail = userEmail.trim().toLowerCase();
    if (inv.recipientEmail && inv.recipientEmail.trim().toLowerCase() === cleanEmail) return true;
    const prefix = cleanEmail.split("@")[0];
    if (prefix && prefix.length >= 3 && isBusinessNameMatch(inv.recipientOrgName, prefix)) {
      return true;
    }
  }

  return false;
}

export function isNotificationForOrg(
  n: NetworkNotification,
  orgId: string,
  orgPhone?: string,
  orgGstin?: string,
  orgName?: string,
  userName?: string,
  userEmail?: string,
  userPhone?: string
): boolean {
  if (!orgId || !n) return false;
  const senderOrgId = n.data?.senderOrgId;
  if (
    senderOrgId &&
    senderOrgId === orgId &&
    (n.type === "sale_invoice_received" || n.category === "inward")
  ) {
    return false;
  }

  if (n.recipientOrgId === orgId) return true;

  const cleanPhone = normalizePhoneNumber(orgPhone) || normalizePhoneNumber(userPhone);
  if (cleanPhone && n.recipientPhone && normalizePhoneNumber(n.recipientPhone) === cleanPhone) {
    return true;
  }

  const cleanGstin = (orgGstin || "").toUpperCase().trim();
  if (cleanGstin && n.recipientGstin && n.recipientGstin.toUpperCase().trim() === cleanGstin) {
    return true;
  }

  if (isBusinessNameMatch(n.recipientOrgName, orgName)) return true;
  if (userName && isBusinessNameMatch(n.recipientOrgName, userName)) return true;
  if (userEmail) {
    const prefix = userEmail.trim().toLowerCase().split("@")[0];
    if (prefix && prefix.length >= 3 && isBusinessNameMatch(n.recipientOrgName, prefix)) return true;
  }

  return false;
}

let b2bRealtimeChannel: ReturnType<typeof supabase.channel> | null = null;

export function getOrCreateB2BRealtimeChannel() {
  if (typeof window === "undefined" || IS_TEST_ENV || !isSupabaseConfigured) return null;
  if (!b2bRealtimeChannel) {
    b2bRealtimeChannel = supabase.channel("himgiri_b2b_network_realtime", {
      config: { broadcast: { self: true, ack: false } },
    });
  }
  return b2bRealtimeChannel;
}

async function broadcastViaSupabase(event: string, payload: unknown) {
  if (typeof window === "undefined" || IS_TEST_ENV || !isSupabaseConfigured) return;
  try {
    const channel = getOrCreateB2BRealtimeChannel();
    if (!channel) return;
    if (channel.state === "closed" || channel.state === "errored") {
      channel.subscribe();
    }
    const start = Date.now();
    while (channel.state !== "joined" && Date.now() - start < 2500) {
      await new Promise((r) => setTimeout(r, 50));
    }
    await channel.send({ type: "broadcast", event, payload });
  } catch (err) {
    console.warn("[B2B Realtime] Broadcast warning:", err);
  }
}

function dispatchNetworkEvents(type: string, payload?: unknown) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("himgiri_network_update", { detail: { type, payload } }));
  }
  if (networkChannel) {
    try {
      networkChannel.postMessage({ type, payload, timestamp: Date.now() });
    } catch {
      // ignore
    }
  }
  if (!IS_TEST_ENV) {
    broadcastViaSupabase(type, payload);
  }
}

function mapRowToNetworkInvoice(row: any): NetworkInvoice {
  return {
    id: row.id,
    senderOrgId: row.sender_org_id,
    senderOrgName: row.sender_org_name,
    senderOrgPhone: row.sender_org_phone || undefined,
    senderOrgEmail: row.sender_org_email || undefined,
    senderOrgGstin: row.sender_org_gstin || undefined,
    senderOrgAddress: row.sender_org_address || undefined,
    senderUserId: row.sender_user_id || undefined,
    senderUserName: row.sender_user_name || undefined,
    recipientOrgId: row.recipient_org_id || undefined,
    recipientOrgName: row.recipient_org_name,
    recipientPhone: row.recipient_phone || undefined,
    recipientEmail: row.recipient_email || undefined,
    recipientGstin: row.recipient_gstin || undefined,
    recipientAddress: row.recipient_address || undefined,
    sourceDocumentId: row.source_document_id || undefined,
    martOrderId: row.mart_order_id || undefined,
    invoiceNumber: row.invoice_number,
    docDate: row.doc_date,
    dueDate: row.due_date || undefined,
    paymentTerms: row.payment_terms || undefined,
    paymentMethod: row.payment_method || "Credit",
    items: Array.isArray(row.items) ? row.items : [],
    subtotal: Number(row.subtotal || 0),
    discountTotal: Number(row.discount_total || 0),
    taxableTotal: Number(row.taxable_total || 0),
    cgstTotal: Number(row.cgst_total || 0),
    sgstTotal: Number(row.sgst_total || 0),
    igstTotal: Number(row.igst_total || 0),
    taxTotal: Number(row.tax_total || 0),
    roundOff: Number(row.round_off || 0),
    grandTotal: Number(row.grand_total || 0),
    notes: row.notes || undefined,
    terms: row.terms || undefined,
    status: row.status,
    purchaseInvoiceId: row.purchase_invoice_id || undefined,
    purchaseInvoiceNumber: row.purchase_invoice_number || undefined,
    rejectionReason: row.rejection_reason || undefined,
    created_at: row.created_at,
    updated_at: row.updated_at || undefined,
    approved_at: row.approved_at || undefined,
    rejected_at: row.rejected_at || undefined,
  };
}

function mapRowToNotification(row: any): NetworkNotification {
  return {
    id: row.id,
    recipientOrgId: row.recipient_org_id || row.org_id,
    recipientOrgName: row.recipient_org_name || undefined,
    recipientPhone: row.recipient_phone || undefined,
    recipientGstin: row.recipient_gstin || undefined,
    recipientUserId: row.recipient_user_id || undefined,
    type: row.type,
    category: row.category || "inward",
    title: row.title,
    message: row.message,
    status: row.status,
    actionStatus: row.action_status,
    networkInvoiceId: row.network_invoice_id || undefined,
    actionUrl: row.action_url || undefined,
    actionLabel: row.action_label || undefined,
    data: row.data || undefined,
    created_at: row.created_at,
  };
}

export const networkInvoicingService = {
  getLocalInvoices(): NetworkInvoice[] {
    try {
      const raw = localStorage.getItem(STORAGE_INVOICES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveLocalInvoices(invoices: NetworkInvoice[]) {
    try {
      localStorage.setItem(STORAGE_INVOICES_KEY, JSON.stringify(invoices));
    } catch {
      // ignore
    }
  },

  getLocalNotifications(): NetworkNotification[] {
    try {
      const raw = localStorage.getItem(STORAGE_NOTIFICATIONS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveLocalNotifications(notifs: NetworkNotification[]) {
    try {
      localStorage.setItem(STORAGE_NOTIFICATIONS_KEY, JSON.stringify(notifs));
    } catch {
      // ignore
    }
  },

  ingestIncomingNetworkInvoice(
    inv: NetworkInvoice,
    notif?: NetworkNotification,
    currentOrgId?: string
  ) {
    if (currentOrgId && inv.senderOrgId === currentOrgId) return;
    const invoices = this.getLocalInvoices();
    if (!invoices.some((i) => i.id === inv.id)) {
      this.saveLocalInvoices([inv, ...invoices]);
    }
    if (notif) {
      const notifs = this.getLocalNotifications();
      if (!notifs.some((n) => n.id === notif.id)) {
        this.saveLocalNotifications([notif, ...notifs]);
      }
    }
  },

  async findConnectedOrganization(criteria: {
    orgId?: string;
    phone?: string;
    email?: string;
    gstin?: string;
    name?: string;
    excludeOrgId?: string;
  }): Promise<ConnectedOrgInfo | null> {
    const cleanPhone = normalizePhoneNumber(criteria.phone);
    const cleanGstin = (criteria.gstin || "").toUpperCase().trim();
    const cleanName = (criteria.name || "").trim().toLowerCase();

    for (const o of getLocalOrgRegistry()) {
      if (!o?.id || (criteria.excludeOrgId && o.id === criteria.excludeOrgId)) continue;
      if (
        (criteria.orgId && o.id === criteria.orgId) ||
        (cleanGstin && o.gstin?.toUpperCase().trim() === cleanGstin) ||
        (cleanPhone && normalizePhoneNumber(o.phone) === cleanPhone) ||
        (cleanName && isBusinessNameMatch(o.name, cleanName))
      ) {
        return {
          id: o.id,
          name: o.name,
          phone: o.phone,
          email: o.email,
          gstin: o.gstin,
          address: o.address,
          stateCode: o.state_code,
          businessType: o.business_type,
          isRegisteredOnPlatform: true,
        };
      }
    }

    if (!isSupabaseConfigured || IS_TEST_ENV) return null;

    const { data, error } = await supabase.rpc("lookup_network_organization", {
      p_query: cleanName.length >= 3 ? cleanName : null,
      p_phone: cleanPhone.length === 10 ? cleanPhone : null,
      p_gstin: cleanGstin.length >= 10 ? cleanGstin : null,
      p_exclude_org_id: isUuid(criteria.excludeOrgId) ? criteria.excludeOrgId : null,
    });

    if (!error && Array.isArray(data) && data.length > 0) {
      const match = data[0];
      return {
        id: match.id,
        name: match.name,
        phone: match.phone || undefined,
        email: match.email || undefined,
        gstin: match.gstin || undefined,
        address: match.address || undefined,
        stateCode: match.state_code || undefined,
        businessType: match.business_type || undefined,
        isRegisteredOnPlatform: true,
      };
    }

    return null;
  },

  async sendNetworkInvoice(params: {
    senderOrg: OrgData;
    senderUserId?: string;
    senderUserName?: string;
    document: BusinessDocument;
    recipientOrg?: ConnectedOrgInfo | null;
  }): Promise<NetworkInvoice> {
    const { senderOrg, senderUserId, senderUserName, document: doc, recipientOrg } = params;

    if (recipientOrg?.id && recipientOrg.id === senderOrg.id) {
      throw new Error("Cannot send a B2B Network invoice to your own organization.");
    }

    const nowIso = new Date().toISOString();
    const id = generateSafeUuid();
    const notifId = generateSafeUuid();

    const networkInv: NetworkInvoice = {
      id,
      senderOrgId: senderOrg.id,
      senderOrgName: senderOrg.name,
      senderOrgPhone: senderOrg.phone,
      senderOrgEmail: senderOrg.email,
      senderOrgGstin: senderOrg.gstin,
      senderOrgAddress: senderOrg.address,
      senderUserId,
      senderUserName,
      recipientOrgId: recipientOrg?.id,
      recipientOrgName: recipientOrg?.name || doc.partyName,
      recipientPhone: recipientOrg?.phone || doc.partyPhone,
      recipientEmail: recipientOrg?.email || doc.partyEmail,
      recipientGstin: recipientOrg?.gstin || doc.partyGstin,
      recipientAddress: recipientOrg?.address || doc.partyAddress,
      sourceDocumentId: isUuid(doc.id) ? doc.id : undefined,
      martOrderId: isUuid(doc.martOrderId) ? doc.martOrderId : undefined,
      invoiceNumber: doc.documentNumber,
      docDate: doc.docDate,
      dueDate: doc.dueDate,
      paymentTerms: doc.paymentTerms,
      paymentMethod: doc.paymentMethod,
      items: doc.items,
      subtotal: doc.subtotal,
      discountTotal: doc.discountTotal,
      taxableTotal: doc.taxableTotal,
      cgstTotal: doc.cgstTotal,
      sgstTotal: doc.sgstTotal,
      igstTotal: doc.igstTotal,
      taxTotal: doc.taxTotal,
      roundOff: doc.roundOff,
      grandTotal: doc.grandTotal,
      notes: doc.notes,
      terms: doc.terms,
      status: "pending",
      created_at: nowIso,
    };

    const notif: NetworkNotification = {
      id: notifId,
      recipientOrgId: recipientOrg?.id || senderOrg.id,
      recipientOrgName: networkInv.recipientOrgName,
      recipientPhone: networkInv.recipientPhone,
      recipientGstin: networkInv.recipientGstin,
      type: "sale_invoice_received",
      category: "inward",
      title: `Inward B2B Bill #${doc.documentNumber} from ${senderOrg.name}`,
      message: `${senderOrg.name} issued Sales Invoice #${doc.documentNumber} for ₹${doc.grandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}. Approve to auto-inward into Purchases & Stock.`,
      status: "unread",
      actionStatus: "pending",
      networkInvoiceId: id,
      actionUrl: "/network",
      actionLabel: "Review & Inward",
      data: {
        senderOrgId: senderOrg.id,
        senderOrgName: senderOrg.name,
        senderOrgGstin: senderOrg.gstin,
        senderOrgPhone: senderOrg.phone,
        recipientPartyName: networkInv.recipientOrgName,
        recipientPhone: networkInv.recipientPhone,
        recipientGstin: networkInv.recipientGstin,
        invoiceNumber: doc.documentNumber,
        grandTotal: doc.grandTotal,
        itemsCount: doc.items.length,
        docDate: doc.docDate,
      },
      created_at: nowIso,
    };

    if (isSupabaseConfigured && !IS_TEST_ENV) {
      const { error: invErr } = await supabase.from("network_invoices").insert({
        id,
        org_id: senderOrg.id,
        sender_org_id: senderOrg.id,
        sender_org_name: senderOrg.name,
        sender_org_phone: senderOrg.phone || "",
        sender_org_email: senderOrg.email || "",
        sender_org_gstin: senderOrg.gstin || "",
        sender_org_address: senderOrg.address || "",
        sender_user_id: senderUserId || null,
        sender_user_name: senderUserName || "",
        recipient_org_id: recipientOrg?.id || null,
        recipient_org_name: networkInv.recipientOrgName,
        recipient_phone: normalizePhoneNumber(networkInv.recipientPhone),
        recipient_email: networkInv.recipientEmail || "",
        recipient_gstin: (networkInv.recipientGstin || "").toUpperCase().trim(),
        recipient_address: networkInv.recipientAddress || "",
        source_document_id: networkInv.sourceDocumentId || null,
        mart_order_id: networkInv.martOrderId || null,
        invoice_number: networkInv.invoiceNumber,
        doc_date: networkInv.docDate,
        due_date: networkInv.dueDate || null,
        payment_terms: networkInv.paymentTerms || "",
        payment_method: networkInv.paymentMethod || "Credit",
        items: networkInv.items,
        subtotal: networkInv.subtotal,
        discount_total: networkInv.discountTotal,
        taxable_total: networkInv.taxableTotal,
        cgst_total: networkInv.cgstTotal,
        sgst_total: networkInv.sgstTotal,
        igst_total: networkInv.igstTotal,
        tax_total: networkInv.taxTotal,
        round_off: networkInv.roundOff || 0,
        grand_total: networkInv.grandTotal,
        notes: networkInv.notes || "",
        terms: networkInv.terms || "",
        status: "pending",
      });

      if (invErr) throw new Error(invErr.message);

      await supabase.from("network_notifications").insert({
        id: notifId,
        org_id: senderOrg.id,
        recipient_org_id: recipientOrg?.id || null,
        recipient_org_name: networkInv.recipientOrgName,
        recipient_phone: normalizePhoneNumber(networkInv.recipientPhone),
        recipient_gstin: (networkInv.recipientGstin || "").toUpperCase().trim(),
        type: notif.type,
        category: "inward",
        title: notif.title,
        message: notif.message,
        status: "unread",
        action_status: "pending",
        network_invoice_id: id,
        action_url: "/network",
        action_label: "Review & Inward",
        data: notif.data,
      });
    }

    this.saveLocalInvoices([networkInv, ...this.getLocalInvoices()]);
    this.saveLocalNotifications([notif, ...this.getLocalNotifications()]);
    dispatchNetworkEvents("INVOICE_CREATED", { networkInvoice: networkInv, notification: notif });
    return networkInv;
  },

  async fetchAllInvoicesForOrg(
    orgId: string,
    orgPhone?: string,
    orgGstin?: string,
    orgName?: string,
    userName?: string,
    userEmail?: string,
    userPhone?: string
  ): Promise<{ inward: NetworkInvoice[]; outward: NetworkInvoice[] }> {
    let rows: NetworkInvoice[] = this.getLocalInvoices();

    if (isSupabaseConfigured && !IS_TEST_ENV) {
      const { data, error } = await supabase
        .from("network_invoices")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);

      if (!error && data) {
        rows = data.map(mapRowToNetworkInvoice);
        this.saveLocalInvoices(rows);
      }
    }

    const outward = rows.filter((inv) => inv.senderOrgId === orgId);
    const inward = rows.filter((inv) =>
      isInvoiceForOrg(inv, orgId, orgPhone, orgGstin, orgName, userName, userEmail, userPhone)
    );

    return { inward, outward };
  },

  async fetchNotificationsForOrg(
    orgId: string,
    orgPhone?: string,
    orgGstin?: string,
    orgName?: string,
    userName?: string,
    userEmail?: string,
    userPhone?: string
  ): Promise<NetworkNotification[]> {
    let rows = this.getLocalNotifications();

    if (isSupabaseConfigured && !IS_TEST_ENV) {
      const { data, error } = await supabase
        .from("network_notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (!error && data) {
        rows = data.map(mapRowToNotification);
        this.saveLocalNotifications(rows);
      }
    }

    return rows.filter((n) =>
      isNotificationForOrg(n, orgId, orgPhone, orgGstin, orgName, userName, userEmail, userPhone)
    );
  },

  async approveNetworkInvoice(
    networkInvoiceId: string,
    recipientOrg: OrgData,
    userId?: string
  ): Promise<{ purchaseInvoice: BusinessDocument }> {
    const { inward } = await this.fetchAllInvoicesForOrg(
      recipientOrg.id,
      recipientOrg.phone,
      recipientOrg.gstin,
      recipientOrg.name
    );
    const inv = inward.find((i) => i.id === networkInvoiceId);
    if (!inv) throw new Error("Network invoice not found for this organization.");
    if (inv.senderOrgId === recipientOrg.id) {
      throw new Error("Self-inward blocked: sender cannot approve its own sales invoice.");
    }
    if (inv.status === "approved") {
      throw new Error("This network invoice has already been approved and inwarded.");
    }

    // 1. Match or Auto-Create Supplier in Buyer's Org
    const suppliers = await partiesService.listSuppliers(recipientOrg.id);
    const cleanSenderGstin = (inv.senderOrgGstin || "").trim().toUpperCase();
    const cleanSenderPhone = normalizePhoneNumber(inv.senderOrgPhone);
    let supplier = suppliers.find(
      (s) =>
        (cleanSenderGstin && s.gstin.toUpperCase().trim() === cleanSenderGstin) ||
        (cleanSenderPhone && normalizePhoneNumber(s.phone) === cleanSenderPhone) ||
        s.name.trim().toLowerCase() === inv.senderOrgName.trim().toLowerCase()
    );

    if (!supplier) {
      supplier = await partiesService.createSupplier(recipientOrg.id, {
        name: inv.senderOrgName,
        phone: inv.senderOrgPhone || "",
        email: inv.senderOrgEmail || "",
        address: inv.senderOrgAddress || "",
        gstin: inv.senderOrgGstin || "",
        linked_org_id: isUuid(inv.senderOrgId) ? inv.senderOrgId : null,
      });
    }

    // 2. Match or Auto-Create Products in Buyer's Catalog
    const existingProducts = await productsService.list(recipientOrg.id);
    const localCached = getLocalCachedProducts(recipientOrg.id);
    const mappedItems: DocumentLineItem[] = [];

    for (let idx = 0; idx < inv.items.length; idx++) {
      const it = inv.items[idx];
      const cleanBarcode = (it.barcode || "").trim();
      const cleanName = (it.productName || "").trim();

      let product =
        (cleanBarcode &&
          (existingProducts.find((p) => p.barcode === cleanBarcode) ||
            localCached.find((p) => p.barcode === cleanBarcode))) ||
        existingProducts.find(
          (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
        ) ||
        localCached.find(
          (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
        );

      if (!product && cleanName) {
        product = await productsService.create(recipientOrg.id, {
          name: cleanName,
          barcode: cleanBarcode,
          sku: it.sku || `SKU-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
          hsn_code: it.hsn || inferLadderHsn(cleanName),
          unit: it.unit || "PCS",
          purchase_price: Number(it.rate || 0),
          selling_price: Number(it.rate || 0),
          mrp: Number(it.rate || 0),
          gst_rate: Number(it.taxRate ?? 18),
          stock_quantity: 0,
        });
        existingProducts.push(product);
      }

      if (product) {
        setLocalCachedProducts(recipientOrg.id, existingProducts);
      }

      mappedItems.push({
        ...it,
        id: `pi-item-${Date.now()}-${idx}`,
        productId: product?.id,
      });
    }

    // 3. Generate Purchase Invoice PI-YYYY-XXX and save (also adjusts stock & supplier Khata)
    const purchaseNumber = await documentsService.nextNumber(
      recipientOrg.id,
      "purchase_invoice"
    );
    const nowIso = new Date().toISOString();
    const isCredit = (inv.paymentMethod || "Credit").toLowerCase() === "credit";

    const purchaseDoc = await documentsService.saveDocument(
      {
        organizationId: recipientOrg.id,
        docType: "purchase_invoice",
        documentNumber: purchaseNumber,
        referenceNumber: inv.invoiceNumber,
        partyId: supplier.id,
        partyType: "supplier",
        partyName: inv.senderOrgName,
        partyPhone: inv.senderOrgPhone,
        partyEmail: inv.senderOrgEmail,
        partyGstin: inv.senderOrgGstin,
        partyAddress: inv.senderOrgAddress,
        placeOfSupply: `${recipientOrg.state_code || "09"}-${recipientOrg.state || "Uttar Pradesh"}`,
        docDate: inv.docDate || nowIso.split("T")[0],
        dueDate: inv.dueDate || inv.docDate || nowIso.split("T")[0],
        paymentTerms: inv.paymentTerms || "Due on Receipt",
        paymentMethod: inv.paymentMethod || "Credit",
        items: mappedItems,
        subtotal: inv.subtotal,
        discountTotal: inv.discountTotal,
        taxableTotal: inv.taxableTotal,
        cgstTotal: inv.cgstTotal,
        sgstTotal: inv.sgstTotal,
        igstTotal: inv.igstTotal,
        taxTotal: inv.taxTotal,
        roundOff: inv.roundOff || 0,
        grandTotal: inv.grandTotal,
        paidAmount: isCredit ? 0 : inv.grandTotal,
        balanceDue: isCredit ? inv.grandTotal : 0,
        status: isCredit ? "unpaid" : "paid",
        notes: `Auto-inwarded from B2B Sales Invoice #${inv.invoiceNumber} (${inv.senderOrgName})`,
        terms: inv.terms,
        created_at: nowIso,
      },
      userId,
      { skipInwardRequest: true }
    );

    notifyStockUpdated(recipientOrg.id);

    // 4. Update network_invoices & notifications + notify Seller
    if (isSupabaseConfigured && !IS_TEST_ENV) {
      await supabase
        .from("network_invoices")
        .update({
          status: "approved",
          purchase_invoice_id: purchaseDoc.id,
          purchase_invoice_number: purchaseDoc.documentNumber,
          approved_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", inv.id);

      await supabase
        .from("network_notifications")
        .update({
          status: "read",
          action_status: "approved",
          message: `Approved: Invoice #${inv.invoiceNumber} recorded as Purchase #${purchaseDoc.documentNumber}.`,
        })
        .eq("network_invoice_id", inv.id);

      await supabase.from("network_notifications").insert({
        id: generateSafeUuid(),
        org_id: recipientOrg.id,
        recipient_org_id: inv.senderOrgId,
        recipient_org_name: inv.senderOrgName,
        recipient_phone: normalizePhoneNumber(inv.senderOrgPhone),
        recipient_gstin: inv.senderOrgGstin || "",
        type: "sale_invoice_approved",
        category: "inward",
        title: `${recipientOrg.name} Approved Invoice #${inv.invoiceNumber}`,
        message: `${recipientOrg.name} approved your Sales Invoice #${inv.invoiceNumber} and inwarded it as #${purchaseDoc.documentNumber}.`,
        status: "unread",
        action_status: "approved",
        network_invoice_id: inv.id,
        data: {
          senderOrgId: recipientOrg.id,
          senderOrgName: recipientOrg.name,
          invoiceNumber: inv.invoiceNumber,
          purchaseInvoiceNumber: purchaseDoc.documentNumber,
          grandTotal: inv.grandTotal,
        },
      });
    }

    dispatchNetworkEvents("INVOICE_APPROVED", {
      networkInvoiceId: inv.id,
      purchaseInvoiceNumber: purchaseDoc.documentNumber,
    });

    return { purchaseInvoice: purchaseDoc };
  },

  async rejectNetworkInvoice(
    networkInvoiceId: string,
    recipientOrg: OrgData,
    reason = "Declined by recipient"
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    if (isSupabaseConfigured && !IS_TEST_ENV) {
      await supabase
        .from("network_invoices")
        .update({
          status: "rejected",
          rejection_reason: reason,
          rejected_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", networkInvoiceId);

      await supabase
        .from("network_notifications")
        .update({ status: "read", action_status: "rejected" })
        .eq("network_invoice_id", networkInvoiceId);
    }
    dispatchNetworkEvents("INVOICE_REJECTED", { networkInvoiceId, reason });
  },

  async markNotificationRead(notificationId: string): Promise<void> {
    if (isSupabaseConfigured && !IS_TEST_ENV && isUuid(notificationId)) {
      await supabase
        .from("network_notifications")
        .update({ status: "read" })
        .eq("id", notificationId);
    }
    const updated = this.getLocalNotifications().map((n) =>
      n.id === notificationId ? { ...n, status: "read" as const } : n
    );
    this.saveLocalNotifications(updated);
  },
};
