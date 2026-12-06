import { useCallback, useEffect, useState } from "react";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { useOrganization } from "@/hooks/useOrganization";
import { notifyStockUpdated } from "@/services/productsService";
import { toast } from "sonner";

export interface StockflowSyncResult {
  syncedCount: number;
  createdCount: number;
  updatedCount: number;
  syncedAt: string | null;
}

const SYNC_STATUS_EVENT = "himgiri_stockflow_sync_status";
const AUTO_POLL_MS = 15_000;

let sharedLastSyncedAt: string | null = null;
let sharedSyncError: string | null = null;
let sharedSyncing = false;
let sharedRealtimeConnected = false;
let inFlightSync: Promise<StockflowSyncResult | null> | null = null;
let channelSeq = 0;

const activeRealtimeChannels = new Map<
  string,
  { channel: ReturnType<typeof supabase.channel>; count: number }
>();

function emitSyncStatus() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SYNC_STATUS_EVENT, {
        detail: {
          syncing: sharedSyncing,
          lastSyncedAt: sharedLastSyncedAt,
          syncError: sharedSyncError,
          isRealtimeConnected: sharedRealtimeConnected,
        },
      })
    );
  }
}

function acquireProductsRealtimeChannel(orgId: string): () => void {
  const existing = activeRealtimeChannels.get(orgId);
  if (existing) {
    existing.count += 1;
    return () => releaseProductsRealtimeChannel(orgId);
  }

  const topic = `biller-products-realtime-${orgId}-${++channelSeq}`;
  const channel = supabase
    .channel(topic)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "products",
        filter: `org_id=eq.${orgId}`,
      },
      () => {
        notifyStockUpdated(orgId);
      }
    )
    .subscribe((status) => {
      sharedRealtimeConnected = status === "SUBSCRIBED";
      emitSyncStatus();
    });

  activeRealtimeChannels.set(orgId, { channel, count: 1 });
  return () => releaseProductsRealtimeChannel(orgId);
}

function releaseProductsRealtimeChannel(orgId: string) {
  const entry = activeRealtimeChannels.get(orgId);
  if (!entry) return;
  entry.count -= 1;
  if (entry.count <= 0) {
    activeRealtimeChannels.delete(orgId);
    sharedRealtimeConnected = false;
    emitSyncStatus();
    void supabase.removeChannel(entry.channel);
  }
}

export function useStockflowInventorySync(options?: { enableAutoPoll?: boolean }) {
  const enableAutoPoll = options?.enableAutoPoll ?? false;
  const { orgId, isPrimarySeller } = useOrganization();
  const [syncing, setSyncing] = useState(sharedSyncing);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(sharedLastSyncedAt);
  const [syncError, setSyncError] = useState<string | null>(sharedSyncError);
  const [isRealtimeConnected, setIsRealtimeConnected] = useState(sharedRealtimeConnected);

  const syncNow = useCallback(
    async (silent = false): Promise<StockflowSyncResult | null> => {
      if (!isSupabaseConfigured || !isPrimarySeller || !orgId) return null;
      if (typeof navigator !== "undefined" && !navigator.onLine) return null;

      if (inFlightSync) {
        return inFlightSync;
      }

      sharedSyncing = true;
      sharedSyncError = null;
      emitSyncStatus();

      inFlightSync = (async () => {
        try {
          const { data, error } = await supabase.functions.invoke("stockflow-inventory-bridge", {
            body: { action: "pull_finished_ladders" },
          });
          if (error) throw new Error(error.message);
          if (data?.error) throw new Error(data.error);

          const result: StockflowSyncResult = {
            syncedCount: Number(data?.syncedCount || 0),
            createdCount: Number(data?.createdCount || 0),
            updatedCount: Number(data?.updatedCount || 0),
            syncedAt: data?.syncedAt || new Date().toISOString(),
          };

          sharedLastSyncedAt = result.syncedAt;
          sharedSyncError = null;
          notifyStockUpdated(orgId);

          if (!silent) {
            toast.success(
              `Synced ${result.syncedCount} finished ladders from Stockflow (${result.createdCount} new, ${result.updatedCount} updated)`
            );
          }
          return result;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Failed to sync Stockflow inventory";
          sharedSyncError = msg;
          if (!silent) {
            toast.error(msg);
          } else {
            console.warn("[useStockflowInventorySync] background sync:", msg);
          }
          return null;
        } finally {
          sharedSyncing = false;
          inFlightSync = null;
          emitSyncStatus();
        }
      })();

      return inFlightSync;
    },
    [isPrimarySeller, orgId]
  );

  useEffect(() => {
    const onStatus = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setSyncing(Boolean(detail?.syncing));
      setLastSyncedAt(detail?.lastSyncedAt || null);
      setSyncError(detail?.syncError || null);
      setIsRealtimeConnected(Boolean(detail?.isRealtimeConnected));
    };
    window.addEventListener(SYNC_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, onStatus);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !orgId) {
      setIsRealtimeConnected(false);
      return;
    }

    const releaseChannel = acquireProductsRealtimeChannel(orgId);
    setIsRealtimeConnected(sharedRealtimeConnected);

    if (!enableAutoPoll || !isPrimarySeller) {
      return releaseChannel;
    }

    // Immediate silent pull on primary seller session start + periodic real-time fallback
    void syncNow(true);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void syncNow(true);
    }, AUTO_POLL_MS);

    return () => {
      clearInterval(interval);
      releaseChannel();
    };
  }, [enableAutoPoll, isPrimarySeller, orgId, syncNow]);

  return {
    syncing,
    lastSyncedAt,
    syncError,
    isRealtimeConnected,
    canSyncStockflow: Boolean(isPrimarySeller && isSupabaseConfigured),
    syncNow,
  };
}
