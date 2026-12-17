import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization, type OrgData } from "@/hooks/useOrganization";
import { usersService } from "@/services/usersService";
import { buildStorePortalUrl } from "@/utils/storeBrandUrl";
import type { StoreOwnerRecord } from "@/types/users";
import { CreateStoreOwnerModal } from "@/components/users/CreateStoreOwnerModal";
import { StoreAccessRequestsPanel } from "@/components/users/StoreAccessRequestsPanel";
import { CustomDomainManager } from "@/components/settings/CustomDomainManager";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { isStoreLitreRateEnabled, isStoreStepRateEnabled } from "@/config/brand";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  Copy,
  Crown,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Mail,
  Paintbrush,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";

interface StoreOwnerManagementSectionProps {
  initialCreateOpen?: boolean;
}

export function StoreOwnerManagementSection({
  initialCreateOpen = false,
}: StoreOwnerManagementSectionProps) {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { orgId, userRole, isToolOwner, switchOrganization, refresh: refreshOrgs } = useOrganization();
  const canManage = isToolOwner || userRole === "tool_owner";

  const [stores, setStores] = useState<OrgData[]>([]);
  const [storeOwners, setStoreOwners] = useState<StoreOwnerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const [modalOpen, setModalOpen] = useState(initialCreateOpen);
  const [editingOwner, setEditingOwner] = useState<StoreOwnerRecord | null>(null);
  const [domainOwner, setDomainOwner] = useState<StoreOwnerRecord | null>(null);
  const [ownerToRemove, setOwnerToRemove] = useState<StoreOwnerRecord | null>(null);
  const [removing, setRemoving] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [togglingFeatureKey, setTogglingFeatureKey] = useState<string | null>(null);

  const actorContext = useMemo(
    () => ({
      userId: user?.id || null,
      email: user?.email || profile?.email || null,
      fullName: profile?.full_name || (user?.user_metadata?.full_name as string | undefined) || null,
      phone: profile?.phone || null,
      role: userRole,
    }),
    [user?.id, user?.email, user?.user_metadata?.full_name, profile?.email, profile?.full_name, profile?.phone, userRole]
  );

  const actorRef = useRef(actorContext);
  actorRef.current = actorContext;

  const loadDirectory = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await usersService.listStoreOwners(actorRef.current);
      setStores(res.stores);
      setStoreOwners(res.storeOwners);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Store Owners");
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDirectory(false);
  }, [loadDirectory]);

  useEffect(() => {
    const onChanged = () => {
      void loadDirectory(true);
    };
    window.addEventListener("himgiri_store_owners_changed", onChanged);
    return () => window.removeEventListener("himgiri_store_owners_changed", onChanged);
  }, [loadDirectory]);

  useEffect(() => {
    if (initialCreateOpen && canManage) {
      setEditingOwner(null);
      setModalOpen(true);
    }
  }, [initialCreateOpen, canManage]);

  const filteredOwners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return storeOwners.filter((so) => {
      if (statusFilter === "active" && !so.isActive) return false;
      if (statusFilter === "inactive" && so.isActive) return false;
      if (!q) return true;
      return (
        so.fullName.toLowerCase().includes(q) ||
        so.storeName.toLowerCase().includes(q) ||
        so.email.toLowerCase().includes(q) ||
        so.phone.toLowerCase().includes(q) ||
        (so.storeGstin || "").toLowerCase().includes(q)
      );
    });
  }, [storeOwners, search, statusFilter]);

  const stats = useMemo(() => {
    const activeOwners = storeOwners.filter((so) => so.isActive).length;
    const inactiveOwners = storeOwners.length - activeOwners;
    return {
      totalStores: stores.length,
      totalOwners: storeOwners.length,
      activeOwners,
      inactiveOwners,
    };
  }, [stores, storeOwners]);

  const storeById = useMemo(() => {
    const map = new Map<string, OrgData>();
    for (const s of stores) map.set(s.id, s);
    return map;
  }, [stores]);

  const handleTogglePricingFeature = async (
    targetOrgId: string,
    storeName: string,
    feature: "step" | "litre",
    nextEnabled: boolean
  ) => {
    const featureKey = `${targetOrgId}:${feature}`;
    setTogglingFeatureKey(featureKey);
    try {
      const res = await usersService.updateStorePricingToggles(targetOrgId, {
        ...(feature === "step" ? { enableStepRate: nextEnabled } : {}),
        ...(feature === "litre" ? { enableLitreRate: nextEnabled } : {}),
      });
      setStores(res.stores);
      setStoreOwners(res.storeOwners);
      await refreshOrgs();
      const label = feature === "step" ? "Per-Step Rate" : "Per-Litre Rate";
      toast.success(`${nextEnabled ? "Enabled" : "Disabled"} ${label} for "${storeName}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update store pricing toggle");
    } finally {
      setTogglingFeatureKey(null);
    }
  };

  const handleToggleActive = async (target: StoreOwnerRecord) => {
    const key = `${target.orgId}:${target.userId}`;
    setTogglingKey(key);
    try {
      await usersService.updateStoreOwner(target.orgId, target.userId, {
        isActive: !target.isActive,
      });
      toast.success(
        target.isActive
          ? `Suspended Store Owner "${target.fullName}"`
          : `Reactivated Store Owner "${target.fullName}"`
      );
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Store Owner status");
    } finally {
      setTogglingKey(null);
    }
  };

  const handleRemove = async () => {
    if (!ownerToRemove) return;
    setRemoving(true);
    try {
      await usersService.removeStoreOwner(ownerToRemove.orgId, ownerToRemove.userId);
      toast.success(`Removed Store Owner "${ownerToRemove.fullName}" from ${ownerToRemove.storeName}`);
      setOwnerToRemove(null);
      await loadDirectory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove Store Owner");
    } finally {
      setRemoving(false);
    }
  };

  const handleSwitchStore = async (targetOrgId: string, storeName: string) => {
    await switchOrganization(targetOrgId);
    toast.success(`Switched active workspace to "${storeName}"`);
  };

  const handleCustomizeStoreBrand = async (targetOrgId: string, storeName: string) => {
    await switchOrganization(targetOrgId);
    toast.success(`Opened Branding Studio for "${storeName}"`);
    navigate("/settings");
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <StoreAccessRequestsPanel
          onApproved={async () => {
            await loadDirectory();
            await refreshOrgs();
          }}
        />
      )}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm sm:text-base font-black flex items-center gap-2">
                <Crown className="w-4 h-4 text-purple-600" />
                Tool Owner — Store Owners Directory
              </CardTitle>
              <CardDescription className="text-xs">
                Create new stores with dedicated Store Owners, assign owners to existing stores,
                suspend/reactivate accounts, or switch into any store workspace.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadDirectory()}
                disabled={loading}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              {canManage && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingOwner(null);
                    setModalOpen(true);
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Store &amp; Owner
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 text-xs">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-muted-foreground">Total Stores</p>
                <p className="text-lg font-black">{stats.totalStores}</p>
              </div>
              <Store className="w-5 h-5 text-primary" />
            </div>
            <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-muted-foreground">Store Owners</p>
                <p className="text-lg font-black">{stats.totalOwners}</p>
              </div>
              <Crown className="w-5 h-5 text-purple-600" />
            </div>
            <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-muted-foreground">Active Owners</p>
                <p className="text-lg font-black text-emerald-600">{stats.activeOwners}</p>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] text-muted-foreground">Suspended</p>
                <p className="text-lg font-black text-amber-600">{stats.inactiveOwners}</p>
              </div>
              <UserX className="w-5 h-5 text-amber-600" />
            </div>
          </div>

          {/* Search & Status Filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Store Owner by name, store, email, GSTIN, or phone..."
                className="h-9 pl-8 text-xs"
              />
            </div>
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as "all" | "active" | "inactive")}
            >
              <SelectTrigger className="h-9 sm:w-40 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active Only</SelectItem>
                <SelectItem value="inactive">Suspended Only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {error && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-destructive">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading Store Owners...</span>
            </div>
          ) : filteredOwners.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground space-y-2 border border-dashed border-border rounded-xl px-4">
              <p className="font-medium text-foreground">
                {storeOwners.length === 0
                  ? "No Store Owners created yet."
                  : "No Store Owners match your filter."}
              </p>
              {canManage && storeOwners.length === 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingOwner(null);
                    setModalOpen(true);
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create First Store &amp; Store Owner
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {filteredOwners.map((so) => {
                const key = `${so.orgId}:${so.userId}`;
                const isCurrentStore = orgId === so.orgId;
                const matchedStore = storeById.get(so.orgId);
                const stepRateEnabled =
                  matchedStore !== undefined
                    ? isStoreStepRateEnabled(matchedStore)
                    : Boolean(so.storeEnableStepRate);
                const litreRateEnabled =
                  matchedStore !== undefined
                    ? isStoreLitreRateEnabled(matchedStore)
                    : Boolean(so.storeEnableLitreRate);
                return (
                  <div
                    key={so.membershipId || key}
                    className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-card hover:bg-muted/20 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-sm text-foreground">{so.fullName}</span>
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-primary/15 text-primary border-primary/30"
                        >
                          Store Owner
                        </Badge>
                        <Badge
                          variant="outline"
                          className={
                            so.isActive
                              ? "text-[10px] bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
                              : "text-[10px] bg-muted text-muted-foreground"
                          }
                        >
                          {so.isActive ? "Active" : "Suspended"}
                        </Badge>
                        {isCurrentStore && (
                          <Badge variant="secondary" className="text-[10px]">
                            Current Store
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className={
                            stepRateEnabled
                              ? "text-[10px] bg-blue-500/10 text-blue-700 border-blue-500/30"
                              : "text-[10px] bg-muted text-muted-foreground"
                          }
                        >
                          {stepRateEnabled ? "Step Rate: ON" : "Step Rate: OFF"}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={
                            litreRateEnabled
                              ? "text-[10px] bg-cyan-500/10 text-cyan-700 border-cyan-500/30"
                              : "text-[10px] bg-muted text-muted-foreground"
                          }
                        >
                          {litreRateEnabled ? "Litre Rate: ON" : "Litre Rate: OFF"}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                          <Building2 className="w-3 h-3 text-primary shrink-0" />
                          {so.storeName}
                        </span>
                        {so.storeGstin && (
                          <span className="font-mono">GSTIN: {so.storeGstin}</span>
                        )}
                        {(so.brandSlug || so.customDomain) && (
                          <span className="inline-flex flex-wrap items-center gap-1.5 font-mono text-primary font-semibold">
                            <Link2 className="w-3 h-3 shrink-0" />
                            {so.customDomain || `/s/${so.brandSlug}`}
                            {so.customDomain && (
                              <Badge
                                variant="outline"
                                className={
                                  so.customDomainStatus === "verified"
                                    ? "text-[9px] py-0 bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
                                    : so.customDomainStatus === "failed"
                                    ? "text-[9px] py-0 bg-destructive/10 text-destructive border-destructive/30"
                                    : "text-[9px] py-0 bg-amber-500/10 text-amber-700 border-amber-500/30"
                                }
                              >
                                {so.customDomainStatus === "verified"
                                  ? "Verified"
                                  : so.customDomainStatus === "failed"
                                  ? "DNS Failed"
                                  : "Pending DNS"}
                              </Badge>
                            )}
                            <button
                              type="button"
                              aria-label={`Copy URL for ${so.storeName}`}
                              className="p-0.5 rounded hover:bg-primary/10"
                              onClick={async () => {
                                const url = buildStorePortalUrl({
                                  brandSlug: so.brandSlug,
                                  customDomain: so.customDomain,
                                });
                                await navigator.clipboard?.writeText(url).catch(() => {});
                                toast.success(`Copied URL: ${url}`);
                              }}
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                            {(so.customDomain || so.brandSlug) && (
                              <a
                                href={
                                  buildStorePortalUrl({
                                    brandSlug: so.brandSlug,
                                    customDomain: so.customDomain,
                                  }) || `/s/${so.brandSlug}`
                                }
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open portal for ${so.storeName}`}
                                className="p-0.5 rounded hover:bg-primary/10"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            {so.customDomain && so.brandSlug && (
                              <a
                                href={`/s/${so.brandSlug}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] underline text-muted-foreground hover:text-primary"
                              >
                                /s/{so.brandSlug}
                              </a>
                            )}
                          </span>
                        )}
                        {so.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3 h-3 shrink-0" />
                            {so.email}
                          </span>
                        )}
                        {so.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 shrink-0" />
                            {so.phone}
                          </span>
                        )}
                      </div>

                      {canManage && (
                        <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px]">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <Switch
                              checked={stepRateEnabled}
                              disabled={togglingFeatureKey === `${so.orgId}:step`}
                              aria-label={`Per-Step Rate for ${so.storeName}`}
                              onCheckedChange={(checked) =>
                                void handleTogglePricingFeature(
                                  so.orgId,
                                  so.storeName,
                                  "step",
                                  checked
                                )
                              }
                            />
                            <span className="font-medium text-foreground">Per-Step Rate</span>
                          </label>
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <Switch
                              checked={litreRateEnabled}
                              disabled={togglingFeatureKey === `${so.orgId}:litre`}
                              aria-label={`Per-Litre Rate for ${so.storeName}`}
                              onCheckedChange={(checked) =>
                                void handleTogglePricingFeature(
                                  so.orgId,
                                  so.storeName,
                                  "litre",
                                  checked
                                )
                              }
                            />
                            <span className="font-medium text-foreground">Per-Litre Rate</span>
                          </label>
                        </div>
                      )}
                    </div>

                    {canManage && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!isCurrentStore && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => void handleSwitchStore(so.orgId, so.storeName)}
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                            Switch Store
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => setDomainOwner(so)}
                        >
                          <Globe className="w-3 h-3 text-primary" />
                          Domain &amp; DNS
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => void handleCustomizeStoreBrand(so.orgId, so.storeName)}
                        >
                          <Paintbrush className="w-3 h-3 text-primary" />
                          Customize Brand
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => {
                            setEditingOwner(so);
                            setModalOpen(true);
                          }}
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          disabled={togglingKey === key}
                          onClick={() => void handleToggleActive(so)}
                        >
                          {so.isActive ? (
                            <>
                              <UserX className="w-3 h-3 text-amber-600" />
                              Suspend
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3 h-3 text-emerald-600" />
                              Activate
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove Store Owner ${so.fullName}`}
                          className="h-8 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setOwnerToRemove(so)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <CreateStoreOwnerModal
        open={modalOpen}
        onOpenChange={(next) => {
          setModalOpen(next);
          if (!next) setEditingOwner(null);
        }}
        stores={stores}
        actor={actorContext}
        ownerToEdit={editingOwner}
        onSaved={() => {
          void loadDirectory();
          void refreshOrgs();
        }}
      />

      <Dialog
        open={Boolean(domainOwner)}
        onOpenChange={(next) => !next && setDomainOwner(null)}
      >
        <DialogContent className="max-w-3xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-4 sm:px-5 py-3.5 border-b border-border shrink-0">
            <DialogTitle className="text-base font-bold flex items-center gap-2 pr-6">
              <Globe className="w-4 h-4 text-primary shrink-0" />
              Domain &amp; DNS Verification — {domainOwner?.storeName}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Connect a custom domain for {domainOwner?.fullName}, copy the required CNAME/A and TXT records, and verify DNS propagation.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
            {domainOwner && (
              <CustomDomainManager
                orgId={domainOwner.orgId}
                storeName={domainOwner.storeName}
                brandSlug={domainOwner.brandSlug}
                customDomain={domainOwner.customDomain}
                customDomainStatus={domainOwner.customDomainStatus}
                customDomainVerificationToken={domainOwner.customDomainVerificationToken}
                customDomainVerifiedAt={domainOwner.customDomainVerifiedAt}
                customDomainDnsTarget={domainOwner.customDomainDnsTarget}
                customDomainLastError={domainOwner.customDomainLastError}
                onOrgPatched={async () => {
                  await loadDirectory();
                  await refreshOrgs();
                }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={Boolean(ownerToRemove)}
        onOpenChange={(next) => !next && setOwnerToRemove(null)}
        title={`Remove Store Owner "${ownerToRemove?.fullName || ""}"?`}
        description={`This removes Store Owner access for ${ownerToRemove?.email || "this account"} on ${ownerToRemove?.storeName || "this store"}. Store invoices and catalog data stay preserved.`}
        deleting={removing}
        onConfirm={handleRemove}
      />
    </div>
  );
}
