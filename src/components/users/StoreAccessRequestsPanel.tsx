import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ACCESS_REQUESTS_CHANGED_EVENT,
  accessRequestsService,
  type StoreAccessRequest,
} from "@/services/accessRequestsService";
import { PLATFORM_METADATA } from "@/config/brand";
import { slugifyBrandSlug, normalizeCustomDomain } from "@/utils/storeBrandUrl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import {
  Building2,
  CheckCircle2,
  Clock,
  Globe,
  Inbox,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

interface StoreAccessRequestsPanelProps {
  onApproved?: () => Promise<unknown> | void;
}

function generateInitialPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "CredSmart#";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function StoreAccessRequestsPanel({ onApproved }: StoreAccessRequestsPanelProps) {
  const [requests, setRequests] = useState<StoreAccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending" | "all" | "approved" | "rejected">("pending");

  const [approveTarget, setApproveTarget] = useState<StoreAccessRequest | null>(null);
  const [appStoreName, setAppStoreName] = useState("");
  const [appSlug, setAppSlug] = useState("");
  const [appDomain, setAppDomain] = useState("");
  const [appGstin, setAppGstin] = useState("");
  const [appOwnerName, setAppOwnerName] = useState("");
  const [appOwnerEmail, setAppOwnerEmail] = useState("");
  const [appOwnerPhone, setAppOwnerPhone] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [appEnableStepRate, setAppEnableStepRate] = useState(false);
  const [appEnableLitreRate, setAppEnableLitreRate] = useState(false);
  const [approving, setApproving] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<StoreAccessRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const list = await accessRequestsService.listRequests();
      setRequests(list);
    } catch (err: any) {
      toast.error(err?.message || "Could not load store access requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    const handler = () => {
      loadRequests();
    };
    window.addEventListener(ACCESS_REQUESTS_CHANGED_EVENT, handler);
    return () => window.removeEventListener(ACCESS_REQUESTS_CHANGED_EVENT, handler);
  }, [loadRequests]);

  const counts = useMemo(() => {
    return {
      pending: requests.filter((r) => r.status === "pending").length,
      approved: requests.filter((r) => r.status === "approved").length,
      rejected: requests.filter((r) => r.status === "rejected").length,
      all: requests.length,
    };
  }, [requests]);

  const filtered = useMemo(() => {
    if (filter === "all") return requests;
    return requests.filter((r) => r.status === filter);
  }, [requests, filter]);

  const openApproveDialog = (req: StoreAccessRequest) => {
    setApproveTarget(req);
    setAppStoreName(req.businessName);
    setAppSlug(req.desiredSlug || slugifyBrandSlug(req.businessName));
    setAppDomain(req.desiredDomain || "");
    setAppGstin(req.gstin || "");
    setAppOwnerName(req.ownerName);
    setAppOwnerEmail(req.ownerEmail);
    setAppOwnerPhone(req.ownerPhone || "");
    setAppPassword(generateInitialPassword());
    setAppEnableStepRate(false);
    setAppEnableLitreRate(false);
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveTarget) return;
    setApproving(true);
    try {
      const result = await accessRequestsService.approveRequest({
        requestId: approveTarget.id,
        storeName: appStoreName,
        brandSlug: slugifyBrandSlug(appSlug || appStoreName),
        customDomain: normalizeCustomDomain(appDomain).replace(/^www\./, ""),
        storeGstin: appGstin,
        ownerName: appOwnerName,
        ownerEmail: appOwnerEmail,
        ownerPhone: appOwnerPhone,
        ownerPassword: appPassword,
        enableStepRate: appEnableStepRate,
        enableLitreRate: appEnableLitreRate,
      });
      toast.success(
        `Approved "${result.request.businessName}" and created Store Owner account for ${result.storeOwner.email}.`
      );
      setApproveTarget(null);
      await loadRequests();
      await onApproved?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to approve access request.");
    } finally {
      setApproving(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setRejecting(true);
    try {
      await accessRequestsService.rejectRequest(rejectTarget.id, rejectReason);
      toast.success(`Rejected access request for "${rejectTarget.businessName}".`);
      setRejectTarget(null);
      setRejectReason("");
      await loadRequests();
    } catch (err: any) {
      toast.error(err?.message || "Failed to reject access request.");
    } finally {
      setRejecting(false);
    }
  };

  return (
    <Card className="border-primary/25 shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-black flex items-center gap-2">
              <Inbox className="w-4 h-4 text-primary" />
              Store Access Requests (Tool Owner Approval)
              {counts.pending > 0 && (
                <Badge className="bg-amber-500 text-white hover:bg-amber-600 text-[11px]">
                  {counts.pending} Pending
                </Badge>
              )}
            </CardTitle>
            <CardDescription className="text-xs">
              Review applications submitted from{" "}
              <span className="font-mono text-foreground">{PLATFORM_METADATA.domain}/request-access</span>{" "}
              and provision isolated {PLATFORM_METADATA.name} Store Owners with custom branding &amp; domains.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadRequests}
            disabled={loading}
            className="gap-1.5 w-fit"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2">
          {(["pending", "approved", "rejected", "all"] as const).map((tab) => (
            <Button
              key={tab}
              type="button"
              size="sm"
              variant={filter === tab ? "default" : "outline"}
              onClick={() => setFilter(tab)}
              className="h-7 text-[11px] capitalize"
            >
              {tab} ({counts[tab]})
            </Button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="space-y-3 text-xs">
        {loading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading access requests...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-6 rounded-xl border border-dashed border-border text-center text-muted-foreground">
            {filter === "pending"
              ? "No pending store access requests right now."
              : `No ${filter === "all" ? "" : filter + " "}store access requests found.`}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((req) => (
              <div
                key={req.id}
                className="rounded-xl border border-border bg-muted/20 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-foreground flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
                      {req.businessName}
                    </span>
                    {req.businessType && (
                      <Badge variant="outline" className="text-[10px]">
                        {req.businessType}
                      </Badge>
                    )}
                    {req.status === "pending" && (
                      <Badge
                        variant="outline"
                        className="text-[10px] bg-amber-500/15 text-amber-700 border-amber-500/30 gap-1"
                      >
                        <Clock className="w-3 h-3" />
                        Pending Approval
                      </Badge>
                    )}
                    {req.status === "approved" && (
                      <Badge
                        variant="outline"
                        className="text-[10px] bg-emerald-500/15 text-emerald-700 border-emerald-500/30 gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Approved
                      </Badge>
                    )}
                    {req.status === "rejected" && (
                      <Badge
                        variant="outline"
                        className="text-[10px] bg-destructive/15 text-destructive border-destructive/30 gap-1"
                      >
                        <XCircle className="w-3 h-3" />
                        Rejected
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="font-medium text-foreground">{req.ownerName}</span>
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Mail className="w-3 h-3" />
                      {req.ownerEmail}
                    </span>
                    {req.ownerPhone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" />
                        {req.ownerPhone}
                      </span>
                    )}
                    {req.gstin && <span className="font-mono">GSTIN: {req.gstin}</span>}
                    {(req.city || req.state) && (
                      <span>{[req.city, req.state].filter(Boolean).join(", ")}</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {req.desiredSlug && (
                      <span className="font-mono px-2 py-0.5 rounded bg-background border border-border">
                        /s/{req.desiredSlug}
                      </span>
                    )}
                    {req.desiredDomain && (
                      <span className="inline-flex items-center gap-1 font-mono px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/25">
                        <Globe className="w-3 h-3" />
                        {req.desiredDomain}
                      </span>
                    )}
                  </div>

                  {req.notes && (
                    <p className="text-[11px] text-muted-foreground italic">“{req.notes}”</p>
                  )}
                  {req.status === "rejected" && req.rejectionReason && (
                    <p className="text-[11px] text-destructive">
                      Rejection note: {req.rejectionReason}
                    </p>
                  )}
                </div>

                {req.status === "pending" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => openApproveDialog(req)}
                      className="gap-1.5"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Approve &amp; Provision
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRejectTarget(req);
                        setRejectReason("");
                      }}
                      className="gap-1 text-destructive border-destructive/30 hover:bg-destructive/10"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {/* Approve & Provision Store Dialog */}
      <Dialog open={Boolean(approveTarget)} onOpenChange={(o) => !o && setApproveTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              Approve &amp; Provision Store Owner
            </DialogTitle>
            <DialogDescription className="text-xs">
              Verify or adjust store details, custom domain, and initial Store Owner credentials.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmApprove} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Store Name *</Label>
                <Input
                  required
                  value={appStoreName}
                  onChange={(e) => setAppStoreName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Portal Slug *</Label>
                <Input
                  required
                  value={appSlug}
                  onChange={(e) => setAppSlug(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Assigned Custom Domain</Label>
                <Input
                  value={appDomain}
                  onChange={(e) => setAppDomain(e.target.value)}
                  placeholder="e.g. billing.theirshop.com"
                />
              </div>
              <div className="space-y-1">
                <Label>GSTIN</Label>
                <Input
                  value={appGstin}
                  onChange={(e) => setAppGstin(e.target.value.toUpperCase())}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Owner Name *</Label>
                <Input
                  required
                  value={appOwnerName}
                  onChange={(e) => setAppOwnerName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Owner Email *</Label>
                <Input
                  type="email"
                  required
                  value={appOwnerEmail}
                  onChange={(e) => setAppOwnerEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Phone</Label>
                <Input
                  value={appOwnerPhone}
                  onChange={(e) => setAppOwnerPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-primary" />
                  Initial Store Owner Password *
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 text-[11px]"
                  onClick={() => setAppPassword(generateInitialPassword())}
                >
                  Regenerate
                </Button>
              </div>
              <Input
                required
                minLength={6}
                value={appPassword}
                onChange={(e) => setAppPassword(e.target.value)}
                placeholder="Minimum 6 characters"
              />
            </div>

            <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
              <p className="font-semibold text-foreground text-xs">
                Pricing Modules for Store
              </p>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-foreground">Per-Step Rate (Ladders)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Allow ₹/step party pricing and ladder step calculations.
                  </p>
                </div>
                <Switch
                  checked={appEnableStepRate}
                  onCheckedChange={setAppEnableStepRate}
                  aria-label="Enable Per-Step Rate for requested store"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/60">
                <div>
                  <p className="font-medium text-foreground">Per-Litre Rate (Water Tanks)</p>
                  <p className="text-[11px] text-muted-foreground">
                    Allow tank capacity (L) and ₹/Litre party pricing.
                  </p>
                </div>
                <Switch
                  checked={appEnableLitreRate}
                  onCheckedChange={setAppEnableLitreRate}
                  aria-label="Enable Per-Litre Rate for requested store"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setApproveTarget(null)}
                disabled={approving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={approving} className="gap-1.5">
                {approving && <Loader2 className="w-4 h-4 animate-spin" />}
                Approve &amp; Create Store
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reject Request Dialog */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Store Access Request</DialogTitle>
            <DialogDescription className="text-xs">
              Provide an optional reason for rejecting &ldquo;{rejectTarget?.businessName}&rdquo;.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmReject} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Reason (Optional)</Label>
              <Input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Invalid GSTIN or duplicate store request"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRejectTarget(null)}
                disabled={rejecting}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={rejecting} className="gap-1.5">
                {rejecting && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirm Reject
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
