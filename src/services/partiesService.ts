import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { extractStateCode } from "@/utils/invoiceCalculations";

export type PartyType = "customer" | "supplier";

export interface PartyRecord {
  id: string;
  org_id: string;
  party_type: PartyType;
  name: string;
  company_name?: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  state_code: string;
  pincode: string;
  gstin: string;
  pan: string;
  credit_limit?: number;
  opening_balance: number;
  balance_type: "receivable" | "payable";
  linked_org_id?: string | null;
  mart_user_id?: string | null;
  step_rate?: number;
  step_rate_source?: "manual" | "mart_sync";
  step_rate_synced_at?: string | null;
  litre_rate?: number;
  litre_rate_source?: "manual" | "mart_sync";
  apply_volume_tier_discount?: boolean;
  custom_inventory_enabled?: boolean;
  is_active: boolean;
  created_at?: string;
}

export interface CreditTransactionRecord {
  id: string;
  org_id: string;
  party_type: PartyType;
  party_id: string;
  type: "credit" | "debit" | "payment";
  amount: number;
  payment_mode: string;
  description: string;
  reference_id: string;
  reference_type: string;
  created_at: string;
}

const LOCAL_CUSTOMERS_PREFIX = "himgiri_biller_customers_";
const LOCAL_SUPPLIERS_PREFIX = "himgiri_biller_suppliers_";
const LOCAL_KHATA_PREFIX = "himgiri_biller_khata_";
const LOCAL_CUSTOM_INV_FLAGS_PREFIX = "himgiri_biller_party_custom_inv_flags_";

function readLocalCustomInvFlags(orgId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`${LOCAL_CUSTOM_INV_FLAGS_PREFIX}${orgId}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalCustomInvFlag(orgId: string, customerId: string, enabled: boolean) {
  try {
    const current = readLocalCustomInvFlags(orgId);
    current[customerId] = enabled;
    localStorage.setItem(`${LOCAL_CUSTOM_INV_FLAGS_PREFIX}${orgId}`, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

function readLocalList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, rows: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    // ignore
  }
}

export const partiesService = {
  async listCustomers(orgId: string): Promise<PartyRecord[]> {
    if (!orgId) return [];
    if (!isSupabaseConfigured) {
      return readLocalList<PartyRecord>(`${LOCAL_CUSTOMERS_PREFIX}${orgId}`);
    }
    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("name", { ascending: true });

    if (error) throw new Error(error.message);
    const localFlags = readLocalCustomInvFlags(orgId);
    const mapped = (data || []).map((row: any) => ({
      ...row,
      step_rate: Number(row.step_rate || 0),
      litre_rate: Number(row.litre_rate || 0),
      apply_volume_tier_discount: row.apply_volume_tier_discount !== false,
      custom_inventory_enabled:
        row.custom_inventory_enabled !== undefined
          ? Boolean(row.custom_inventory_enabled)
          : Boolean(localFlags[row.id]),
      party_type: "customer" as const,
    }));
    writeLocalList(`${LOCAL_CUSTOMERS_PREFIX}${orgId}`, mapped);
    return mapped;
  },

  async listSuppliers(orgId: string): Promise<PartyRecord[]> {
    if (!orgId) return [];
    if (!isSupabaseConfigured) {
      return readLocalList<PartyRecord>(`${LOCAL_SUPPLIERS_PREFIX}${orgId}`);
    }
    const { data, error } = await supabase
      .from("suppliers")
      .select("*")
      .eq("org_id", orgId)
      .eq("is_active", true)
      .order("name", { ascending: true });

    if (error) throw new Error(error.message);
    const mapped = (data || []).map((row: any) => ({ ...row, party_type: "supplier" as const }));
    writeLocalList(`${LOCAL_SUPPLIERS_PREFIX}${orgId}`, mapped);
    return mapped;
  },

  async createCustomer(
    orgId: string,
    input: Partial<PartyRecord> & { name: string }
  ): Promise<PartyRecord> {
    const gstin = (input.gstin || "").trim().toUpperCase();
    const rowPayload = {
      org_id: orgId,
      name: input.name.trim(),
      company_name: input.company_name || input.name.trim(),
      phone: input.phone || "",
      email: input.email || "",
      address: input.address || "",
      city: input.city || "",
      state: input.state || "",
      state_code: input.state_code || extractStateCode(gstin) || "09",
      pincode: input.pincode || "",
      gstin,
      pan: input.pan || (gstin.length >= 12 ? gstin.slice(2, 12) : ""),
      credit_limit: Number(input.credit_limit || 0),
      opening_balance: Number(input.opening_balance || 0),
      balance_type: input.balance_type || "receivable",
      linked_org_id: input.linked_org_id || null,
      mart_user_id: input.mart_user_id || null,
      step_rate: Number(input.step_rate || 0),
      step_rate_source: input.step_rate_source || "manual",
      ...(Number(input.litre_rate || 0) > 0
        ? {
            litre_rate: Number(input.litre_rate || 0),
            litre_rate_source: input.litre_rate_source || "manual",
          }
        : {}),
      apply_volume_tier_discount: input.apply_volume_tier_discount !== false,
      ...(input.custom_inventory_enabled !== undefined
        ? { custom_inventory_enabled: Boolean(input.custom_inventory_enabled) }
        : {}),
    };

    if (!isSupabaseConfigured) {
      const localParty: PartyRecord = {
        ...rowPayload,
        id: `local-cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        party_type: "customer",
        is_active: true,
        created_at: new Date().toISOString(),
      };
      const existing = readLocalList<PartyRecord>(`${LOCAL_CUSTOMERS_PREFIX}${orgId}`);
      writeLocalList(`${LOCAL_CUSTOMERS_PREFIX}${orgId}`, [localParty, ...existing]);
      return localParty;
    }

    let { data, error } = await supabase
      .from("customers")
      .insert(rowPayload)
      .select("*")
      .single();

    if (
      error &&
      /custom_inventory_enabled/i.test(error.message || "") &&
      "custom_inventory_enabled" in rowPayload
    ) {
      const { custom_inventory_enabled: omittedFlag, ...fallbackPayload } = rowPayload as any;
      const retry = await supabase
        .from("customers")
        .insert(fallbackPayload)
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
      if (data && omittedFlag !== undefined) {
        writeLocalCustomInvFlag(orgId, (data as any).id, Boolean(omittedFlag));
      }
    }

    if (error || !data) throw new Error(error?.message || "Failed to create customer");
    if (input.custom_inventory_enabled !== undefined) {
      writeLocalCustomInvFlag(orgId, (data as any).id, Boolean(input.custom_inventory_enabled));
    }
    return {
      ...(data as any),
      step_rate: Number((data as any).step_rate || 0),
      litre_rate: Number((data as any).litre_rate || 0),
      custom_inventory_enabled: Boolean(
        (data as any).custom_inventory_enabled ?? input.custom_inventory_enabled
      ),
      party_type: "customer",
    };
  },

  async updateCustomer(
    orgId: string,
    customerId: string,
    patch: Partial<PartyRecord>
  ): Promise<PartyRecord> {
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.company_name !== undefined) payload.company_name = patch.company_name.trim();
    if (patch.phone !== undefined) payload.phone = patch.phone.trim();
    if (patch.email !== undefined) payload.email = patch.email.trim();
    if (patch.address !== undefined) payload.address = patch.address.trim();
    if (patch.city !== undefined) payload.city = patch.city.trim();
    if (patch.state !== undefined) payload.state = patch.state.trim();
    if (patch.state_code !== undefined) payload.state_code = patch.state_code.trim();
    if (patch.pincode !== undefined) payload.pincode = patch.pincode.trim();
    if (patch.gstin !== undefined) payload.gstin = patch.gstin.trim().toUpperCase();
    if (patch.pan !== undefined) payload.pan = patch.pan.trim().toUpperCase();
    if (patch.credit_limit !== undefined) payload.credit_limit = Math.max(0, Number(patch.credit_limit || 0));
    if (patch.opening_balance !== undefined) payload.opening_balance = Math.max(0, Number(patch.opening_balance || 0));
    if (patch.balance_type !== undefined) payload.balance_type = patch.balance_type;
    if (patch.step_rate !== undefined) payload.step_rate = Math.max(0, Number(patch.step_rate || 0));
    if (patch.step_rate_source !== undefined) payload.step_rate_source = patch.step_rate_source;
    if (patch.litre_rate !== undefined) payload.litre_rate = Math.max(0, Number(patch.litre_rate || 0));
    if (patch.litre_rate_source !== undefined) payload.litre_rate_source = patch.litre_rate_source;
    if (patch.apply_volume_tier_discount !== undefined) {
      payload.apply_volume_tier_discount = patch.apply_volume_tier_discount;
    }
    if (patch.custom_inventory_enabled !== undefined) {
      payload.custom_inventory_enabled = Boolean(patch.custom_inventory_enabled);
    }

    if (!isSupabaseConfigured || customerId.startsWith("local-")) {
      const existing = readLocalList<PartyRecord>(`${LOCAL_CUSTOMERS_PREFIX}${orgId}`);
      const found = existing.find((p) => p.id === customerId);
      const updated: PartyRecord = {
        ...(found || {
          id: customerId,
          org_id: orgId,
          party_type: "customer",
          name: String(patch.name || "Customer"),
          phone: "",
          email: "",
          address: "",
          city: "",
          state: "",
          state_code: "09",
          pincode: "",
          gstin: "",
          pan: "",
          opening_balance: 0,
          balance_type: "receivable",
          is_active: true,
        }),
        ...patch,
        party_type: "customer",
      };
      writeLocalList(
        `${LOCAL_CUSTOMERS_PREFIX}${orgId}`,
        found ? existing.map((p) => (p.id === customerId ? updated : p)) : [updated, ...existing]
      );
      return updated;
    }

    let { data, error } = await supabase
      .from("customers")
      .update(payload)
      .eq("id", customerId)
      .eq("org_id", orgId)
      .select("*")
      .single();

    if (
      error &&
      /custom_inventory_enabled/i.test(error.message || "") &&
      "custom_inventory_enabled" in payload
    ) {
      const { custom_inventory_enabled: omittedFlag, ...fallbackPayload } = payload;
      const retry = await supabase
        .from("customers")
        .update(fallbackPayload)
        .eq("id", customerId)
        .eq("org_id", orgId)
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
      if (!error && omittedFlag !== undefined) {
        writeLocalCustomInvFlag(orgId, customerId, Boolean(omittedFlag));
      }
    }

    if (error || !data) throw new Error(error?.message || "Failed to update customer");
    if (patch.custom_inventory_enabled !== undefined) {
      writeLocalCustomInvFlag(orgId, customerId, Boolean(patch.custom_inventory_enabled));
    }
    return {
      ...(data as any),
      step_rate: Number((data as any).step_rate || 0),
      litre_rate: Number((data as any).litre_rate || 0),
      custom_inventory_enabled: Boolean(
        (data as any).custom_inventory_enabled ?? patch.custom_inventory_enabled
      ),
      party_type: "customer",
    };
  },

  async syncPartnerRatesFromMart(overwriteManual = false): Promise<{
    syncedCount: number;
    createdCount: number;
    updatedCount: number;
  }> {
    if (!isSupabaseConfigured) {
      return { syncedCount: 0, createdCount: 0, updatedCount: 0 };
    }
    const { data, error } = await supabase.functions.invoke("mart-orders-bridge", {
      body: { action: "sync_partner_rates", overwriteManual },
    });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);
    return {
      syncedCount: Number(data?.syncedCount || 0),
      createdCount: Number(data?.createdCount || 0),
      updatedCount: Number(data?.updatedCount || 0),
    };
  },

  async createSupplier(
    orgId: string,
    input: Partial<PartyRecord> & { name: string }
  ): Promise<PartyRecord> {
    const gstin = (input.gstin || "").trim().toUpperCase();
    const rowPayload = {
      org_id: orgId,
      name: input.name.trim(),
      phone: input.phone || "",
      email: input.email || "",
      address: input.address || "",
      city: input.city || "",
      state: input.state || "",
      state_code: input.state_code || extractStateCode(gstin) || "09",
      pincode: input.pincode || "",
      gstin,
      pan: input.pan || (gstin.length >= 12 ? gstin.slice(2, 12) : ""),
      opening_balance: Number(input.opening_balance || 0),
      balance_type: input.balance_type || "payable",
      linked_org_id: input.linked_org_id || null,
    };

    if (!isSupabaseConfigured) {
      const localSup: PartyRecord = {
        ...rowPayload,
        id: `local-sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        party_type: "supplier",
        is_active: true,
        created_at: new Date().toISOString(),
      };
      const existing = readLocalList<PartyRecord>(`${LOCAL_SUPPLIERS_PREFIX}${orgId}`);
      writeLocalList(`${LOCAL_SUPPLIERS_PREFIX}${orgId}`, [localSup, ...existing]);
      return localSup;
    }

    const { data, error } = await supabase
      .from("suppliers")
      .insert(rowPayload)
      .select("*")
      .single();

    if (error || !data) throw new Error(error?.message || "Failed to create supplier");
    return { ...(data as any), party_type: "supplier" };
  },

  async updateSupplier(
    orgId: string,
    supplierId: string,
    patch: Partial<PartyRecord>
  ): Promise<PartyRecord> {
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.name !== undefined) payload.name = patch.name.trim();
    if (patch.phone !== undefined) payload.phone = patch.phone.trim();
    if (patch.email !== undefined) payload.email = patch.email.trim();
    if (patch.address !== undefined) payload.address = patch.address.trim();
    if (patch.city !== undefined) payload.city = patch.city.trim();
    if (patch.state !== undefined) payload.state = patch.state.trim();
    if (patch.state_code !== undefined) payload.state_code = patch.state_code.trim();
    if (patch.pincode !== undefined) payload.pincode = patch.pincode.trim();
    if (patch.gstin !== undefined) payload.gstin = patch.gstin.trim().toUpperCase();
    if (patch.pan !== undefined) payload.pan = patch.pan.trim().toUpperCase();
    if (patch.opening_balance !== undefined) {
      payload.opening_balance = Math.max(0, Number(patch.opening_balance || 0));
    }
    if (patch.balance_type !== undefined) payload.balance_type = patch.balance_type;

    if (!isSupabaseConfigured || supplierId.startsWith("local-")) {
      const existing = readLocalList<PartyRecord>(`${LOCAL_SUPPLIERS_PREFIX}${orgId}`);
      const found = existing.find((p) => p.id === supplierId);
      const updated: PartyRecord = {
        ...(found || {
          id: supplierId,
          org_id: orgId,
          party_type: "supplier",
          name: String(patch.name || "Supplier"),
          phone: "",
          email: "",
          address: "",
          city: "",
          state: "",
          state_code: "09",
          pincode: "",
          gstin: "",
          pan: "",
          opening_balance: 0,
          balance_type: "payable",
          is_active: true,
        }),
        ...patch,
        party_type: "supplier",
      };
      writeLocalList(
        `${LOCAL_SUPPLIERS_PREFIX}${orgId}`,
        found ? existing.map((p) => (p.id === supplierId ? updated : p)) : [updated, ...existing]
      );
      return updated;
    }

    const { data, error } = await supabase
      .from("suppliers")
      .update(payload)
      .eq("id", supplierId)
      .eq("org_id", orgId)
      .select("*")
      .single();

    if (error || !data) throw new Error(error?.message || "Failed to update supplier");
    return { ...(data as any), party_type: "supplier" };
  },

  async deleteParty(
    orgId: string,
    partyType: PartyType,
    partyId: string
  ): Promise<void> {
    if (!orgId || !partyId || !isSupabaseConfigured) return;
    const table = partyType === "customer" ? "customers" : "suppliers";

    const { error } = await supabase
      .from(table)
      .delete()
      .eq("id", partyId)
      .eq("org_id", orgId);

    if (error) {
      const { error: softErr } = await supabase
        .from(table)
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", partyId)
        .eq("org_id", orgId);
      if (softErr) throw new Error(softErr.message || error.message);
    }
  },

  async listTransactions(
    orgId: string,
    partyType?: PartyType,
    partyId?: string
  ): Promise<CreditTransactionRecord[]> {
    if (!orgId) return [];
    if (!isSupabaseConfigured) {
      const all = readLocalList<CreditTransactionRecord>(`${LOCAL_KHATA_PREFIX}${orgId}`);
      return all.filter(
        (t) => (!partyType || t.party_type === partyType) && (!partyId || t.party_id === partyId)
      );
    }
    let q = supabase
      .from("credit_transactions")
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });

    if (partyType) q = q.eq("party_type", partyType);
    if (partyId) q = q.eq("party_id", partyId);

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data || []) as CreditTransactionRecord[];
    if (!partyType && !partyId) {
      writeLocalList(`${LOCAL_KHATA_PREFIX}${orgId}`, rows);
    }
    return rows;
  },

  async recordTransaction(
    orgId: string,
    input: Omit<CreditTransactionRecord, "id" | "org_id" | "created_at"> & { created_at?: string },
    userId?: string
  ): Promise<CreditTransactionRecord> {
    if (!isSupabaseConfigured) {
      const localTxn: CreditTransactionRecord = {
        id: `local-txn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        org_id: orgId,
        party_type: input.party_type,
        party_id: input.party_id,
        type: input.type,
        amount: Number(input.amount || 0),
        payment_mode: input.payment_mode || "Cash",
        description: input.description || "",
        reference_id: input.reference_id || "",
        reference_type: input.reference_type || "",
        created_at: input.created_at || new Date().toISOString(),
      };
      const existing = readLocalList<CreditTransactionRecord>(`${LOCAL_KHATA_PREFIX}${orgId}`);
      writeLocalList(`${LOCAL_KHATA_PREFIX}${orgId}`, [localTxn, ...existing]);
      return localTxn;
    }

    const insertPayload: Record<string, unknown> = {
      org_id: orgId,
      party_type: input.party_type,
      party_id: input.party_id,
      type: input.type,
      amount: Number(input.amount || 0),
      payment_mode: input.payment_mode || "Cash",
      description: input.description || "",
      reference_id: input.reference_id || "",
      reference_type: input.reference_type || "",
      created_by: userId || null,
    };
    if (input.created_at) {
      insertPayload.created_at = input.created_at;
    }

    const { data, error } = await supabase
      .from("credit_transactions")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error || !data) throw new Error(error?.message || "Failed to record Khata transaction");
    return data as CreditTransactionRecord;
  },
};
