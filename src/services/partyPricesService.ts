import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";

export interface PartyProductPriceRecord {
  id: string;
  org_id: string;
  party_id: string;
  product_id: string;
  custom_price: number;
  created_at?: string;
  updated_at?: string;
}

const LOCAL_PARTY_PRICES_PREFIX = "himgiri_biller_party_product_prices_";

function readLocalPrices(orgId: string): PartyProductPriceRecord[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_PARTY_PRICES_PREFIX}${orgId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPrices(orgId: string, rows: PartyProductPriceRecord[]) {
  try {
    localStorage.setItem(`${LOCAL_PARTY_PRICES_PREFIX}${orgId}`, JSON.stringify(rows));
  } catch {
    // ignore storage errors
  }
}

export function notifyPartyPricesUpdated(orgId: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("himgiri_party_prices_changed", { detail: { orgId } }));
  }
}

function isMissingRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "PGRST205" ||
    err.code === "42P01" ||
    /party_product_prices/i.test(err.message || "")
  );
}

/**
 * Service managing per-(party, product) custom unit sales prices with Supabase persistence
 * and resilient localStorage fallback.
 */
export const partyPricesService = {
  async listForOrg(orgId: string): Promise<PartyProductPriceRecord[]> {
    if (!orgId) return [];
    if (!isSupabaseConfigured) return readLocalPrices(orgId);

    const { data, error } = await supabase
      .from("party_product_prices" as any)
      .select("*")
      .eq("org_id", orgId);

    if (error) {
      if (isMissingRelationError(error)) {
        return readLocalPrices(orgId);
      }
      throw new Error(error.message);
    }

    const mapped = (data || []).map((row: any) => ({
      ...row,
      custom_price: Number(row.custom_price || 0),
    })) as PartyProductPriceRecord[];
    writeLocalPrices(orgId, mapped);
    return mapped;
  },

  async listForParty(orgId: string, partyId: string): Promise<PartyProductPriceRecord[]> {
    if (!orgId || !partyId) return [];
    const all = await this.listForOrg(orgId);
    return all.filter((r) => r.party_id === partyId);
  },

  async listForProduct(orgId: string, productId: string): Promise<PartyProductPriceRecord[]> {
    if (!orgId || !productId) return [];
    const all = await this.listForOrg(orgId);
    return all.filter((r) => r.product_id === productId);
  },

  /**
   * Builds a lookup map of partyId -> { productId -> customPrice } for fast invoice recalculation.
   */
  buildPartyPriceMatrix(records: PartyProductPriceRecord[]): Record<string, Record<string, number>> {
    const matrix: Record<string, Record<string, number>> = {};
    for (const r of records) {
      if (!r.party_id || !r.product_id) continue;
      if (!matrix[r.party_id]) matrix[r.party_id] = {};
      matrix[r.party_id][r.product_id] = Number(r.custom_price || 0);
    }
    return matrix;
  },

  async savePricesForParty(
    orgId: string,
    partyId: string,
    entries: Array<{ product_id: string; custom_price: number | null }>
  ): Promise<void> {
    if (!orgId || !partyId || entries.length === 0) return;

    const toUpsert = entries.filter(
      (e) => e.custom_price !== null && Number.isFinite(e.custom_price) && e.custom_price >= 0
    );
    const toDeleteProductIds = entries
      .filter((e) => e.custom_price === null)
      .map((e) => e.product_id);

    const applyLocal = () => {
      const existing = readLocalPrices(orgId);
      const changedIds = new Set(entries.map((e) => e.product_id));
      const kept = existing.filter(
        (r) => !(r.party_id === partyId && changedIds.has(r.product_id))
      );
      const now = new Date().toISOString();
      const added: PartyProductPriceRecord[] = toUpsert.map((e) => ({
        id: `local-ppp-${partyId}-${e.product_id}`,
        org_id: orgId,
        party_id: partyId,
        product_id: e.product_id,
        custom_price: Math.round(Number(e.custom_price) * 100) / 100,
        created_at: now,
        updated_at: now,
      }));
      writeLocalPrices(orgId, [...kept, ...added]);
    };

    if (isSupabaseConfigured && !partyId.startsWith("local-")) {
      const now = new Date().toISOString();
      if (toDeleteProductIds.length > 0) {
        const { error: delErr } = await supabase
          .from("party_product_prices" as any)
          .delete()
          .eq("org_id", orgId)
          .eq("party_id", partyId)
          .in("product_id", toDeleteProductIds);
        if (delErr && !isMissingRelationError(delErr)) {
          throw new Error(delErr.message);
        }
      }
      if (toUpsert.length > 0) {
        const rows = toUpsert.map((e) => ({
          org_id: orgId,
          party_id: partyId,
          product_id: e.product_id,
          custom_price: Math.round(Number(e.custom_price) * 100) / 100,
          updated_at: now,
        }));
        const { error: upErr } = await supabase
          .from("party_product_prices" as any)
          .upsert(rows, { onConflict: "org_id,party_id,product_id" });
        if (upErr && !isMissingRelationError(upErr)) {
          throw new Error(upErr.message);
        }
      }
    }

    applyLocal();
    notifyPartyPricesUpdated(orgId);
  },

  async savePricesForProduct(
    orgId: string,
    productId: string,
    entries: Array<{ party_id: string; custom_price: number | null }>
  ): Promise<void> {
    if (!orgId || !productId || entries.length === 0) return;

    const toUpsert = entries.filter(
      (e) => e.custom_price !== null && Number.isFinite(e.custom_price) && e.custom_price >= 0
    );
    const toDeletePartyIds = entries
      .filter((e) => e.custom_price === null)
      .map((e) => e.party_id);

    const applyLocal = () => {
      const existing = readLocalPrices(orgId);
      const changedIds = new Set(entries.map((e) => e.party_id));
      const kept = existing.filter(
        (r) => !(r.product_id === productId && changedIds.has(r.party_id))
      );
      const now = new Date().toISOString();
      const added: PartyProductPriceRecord[] = toUpsert.map((e) => ({
        id: `local-ppp-${e.party_id}-${productId}`,
        org_id: orgId,
        party_id: e.party_id,
        product_id: productId,
        custom_price: Math.round(Number(e.custom_price) * 100) / 100,
        created_at: now,
        updated_at: now,
      }));
      writeLocalPrices(orgId, [...kept, ...added]);
    };

    if (isSupabaseConfigured && !productId.startsWith("local-")) {
      const now = new Date().toISOString();
      if (toDeletePartyIds.length > 0) {
        const { error: delErr } = await supabase
          .from("party_product_prices" as any)
          .delete()
          .eq("org_id", orgId)
          .eq("product_id", productId)
          .in("party_id", toDeletePartyIds);
        if (delErr && !isMissingRelationError(delErr)) {
          throw new Error(delErr.message);
        }
      }
      if (toUpsert.length > 0) {
        const rows = toUpsert.map((e) => ({
          org_id: orgId,
          party_id: e.party_id,
          product_id: productId,
          custom_price: Math.round(Number(e.custom_price) * 100) / 100,
          updated_at: now,
        }));
        const { error: upErr } = await supabase
          .from("party_product_prices" as any)
          .upsert(rows, { onConflict: "org_id,party_id,product_id" });
        if (upErr && !isMissingRelationError(upErr)) {
          throw new Error(upErr.message);
        }
      }
    }

    applyLocal();
    notifyPartyPricesUpdated(orgId);
  },
};
