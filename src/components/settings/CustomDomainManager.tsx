import { useEffect, useState } from "react";
import type { OrgData } from "@/hooks/useOrganization";
import {
  buildRequiredDnsRecords,
  DEFAULT_A_TARGET,
  DEFAULT_CNAME_TARGET,
  domainVerificationService,
  isApexDomain,
  type DnsRecordSpec,
  type DomainVerificationStatus,
  type VercelVerificationChallenge,
} from "@/services/domainVerificationService";
import { buildStorePortalUrl, normalizeCustomDomain, slugifyBrandSlug } from "@/utils/storeBrandUrl";
import { HIMGIRI_VERCEL_HOST } from "@/config/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from "lucide-react";

interface CustomDomainManagerProps {
  orgId: string;
  storeName: string;
  brandSlug?: string;
  customDomain?: string;
  customDomainStatus?: DomainVerificationStatus;
  customDomainVerificationToken?: string;
  customDomainVerifiedAt?: string | null;
  customDomainDnsTarget?: string | null;
  customDomainLastError?: string | null;
  onOrgPatched?: (patch: Partial<OrgData>) => Promise<unknown> | void;
}

const STATUS_BADGE_MAP: Record<
  DomainVerificationStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  verified: {
    label: "Verified & Connected",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
    icon: CheckCircle2,
  },
  pending_verification: {
    label: "Pending DNS Verification",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
    icon: Clock,
  },
  failed: {
    label: "Verification Failed",
    className: "bg-destructive/15 text-destructive border-destructive/30",
    icon: AlertCircle,
  },
  unconfigured: {
    label: "Not Connected",
    className: "bg-muted text-muted-foreground border-border",
    icon: Globe,
  },
};

export function CustomDomainManager({
  orgId,
  storeName,
  brandSlug,
  customDomain = "",
  customDomainStatus = "unconfigured",
  customDomainVerificationToken = "",
  customDomainVerifiedAt = null,
  customDomainDnsTarget = "",
  customDomainLastError = "",
  onOrgPatched,
}: CustomDomainManagerProps) {
  const [domainInput, setDomainInput] = useState(customDomain || "");
  const [dnsTargetInput, setDnsTargetInput] = useState(customDomainDnsTarget || "");
  const [showTargetOverride, setShowTargetOverride] = useState(Boolean(customDomainDnsTarget));
  const [activeDomain, setActiveDomain] = useState(customDomain || "");
  const [status, setStatus] = useState<DomainVerificationStatus>(
    customDomainStatus || (customDomain ? "pending_verification" : "unconfigured")
  );
  const [token, setToken] = useState(customDomainVerificationToken || "");
  const [verifiedAt, setVerifiedAt] = useState<string | null>(customDomainVerifiedAt || null);
  const [lastError, setLastError] = useState(customDomainLastError || "");
  const [records, setRecords] = useState<DnsRecordSpec[]>(() =>
    customDomain
      ? buildRequiredDnsRecords({
          domain: customDomain,
          verificationToken: customDomainVerificationToken || "",
          dnsTarget: customDomainDnsTarget,
        })
      : []
  );

  const [configuring, setConfiguring] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [vercelSyncState, setVercelSyncState] = useState<{
    synced: boolean | null;
    attached?: boolean;
    verified?: boolean;
    detail?: string;
    challenges?: VercelVerificationChallenge[];
  }>({ synced: null });

  useEffect(() => {
    setDomainInput(customDomain || "");
    setActiveDomain(customDomain || "");
    setDnsTargetInput(customDomainDnsTarget || "");
    setStatus(customDomainStatus || (customDomain ? "pending_verification" : "unconfigured"));
    setToken(customDomainVerificationToken || "");
    setVerifiedAt(customDomainVerifiedAt || null);
    setLastError(customDomainLastError || "");
    setRecords(
      customDomain
        ? buildRequiredDnsRecords({
            domain: customDomain,
            verificationToken: customDomainVerificationToken || "",
            dnsTarget: customDomainDnsTarget,
          })
        : []
    );
    if (customDomain && normalizeCustomDomain(customDomain) !== HIMGIRI_VERCEL_HOST) {
      let active = true;
      domainVerificationService.getVercelDomainStatus(orgId, customDomain).then((vState) => {
        if (!active || !vState) return;
        setVercelSyncState({
          synced: vState.attached && vState.verified,
          attached: vState.attached,
          verified: vState.verified,
          detail: vState.detail,
          challenges: vState.challenges,
        });
      });
      return () => {
        active = false;
      };
    } else {
      setVercelSyncState({ synced: null });
    }
  }, [
    orgId,
    customDomain,
    customDomainStatus,
    customDomainVerificationToken,
    customDomainVerifiedAt,
    customDomainDnsTarget,
    customDomainLastError,
  ]);

  const handleCopy = async (text: string, label: string) => {
    if (!text) return;
    await navigator.clipboard?.writeText(text).catch(() => {});
    toast.success(`Copied ${label}`);
  };

  const applyPatchLocally = (patch: Partial<OrgData>) => {
    if (patch.custom_domain !== undefined) {
      setActiveDomain(patch.custom_domain || "");
      setDomainInput(patch.custom_domain || "");
    }
    if (patch.custom_domain_status !== undefined) {
      setStatus(patch.custom_domain_status);
    }
    if (patch.custom_domain_verification_token !== undefined) {
      setToken(patch.custom_domain_verification_token || "");
    }
    if (patch.custom_domain_verified_at !== undefined) {
      setVerifiedAt(patch.custom_domain_verified_at || null);
    }
    if (patch.custom_domain_dns_target !== undefined) {
      setDnsTargetInput(patch.custom_domain_dns_target || "");
    }
    if (patch.custom_domain_last_error !== undefined) {
      setLastError(patch.custom_domain_last_error || "");
    }
  };

  const handleAssignDomain = async (regenerateToken = false) => {
    const clean = normalizeCustomDomain(domainInput);
    if (!clean) {
      toast.error("Please enter a custom domain or subdomain.");
      return;
    }
    setConfiguring(true);
    try {
      const res = await domainVerificationService.configureDomain({
        orgId,
        domain: clean,
        dnsTarget: dnsTargetInput,
        regenerateToken,
        existingToken: token,
        existingStatus: status,
        existingDomain: activeDomain,
        onOrgPatched,
      });
      applyPatchLocally(res.orgPatch);
      setRecords(res.records);
      setVercelSyncState({
        synced: typeof res.vercelSynced === "boolean" ? res.vercelSynced : null,
        attached: res.vercelAttached,
        verified: res.vercelVerified,
        detail: res.vercelSyncDetail,
        challenges: res.vercelVerificationRecords,
      });
      toast.success(
        regenerateToken
          ? "Verification token regenerated. Update your TXT record and verify."
          : `Domain "${clean}" assigned. Add the DNS records below and click Verify DNS Records.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to assign domain");
    } finally {
      setConfiguring(false);
    }
  };

  const handleVerifyDns = async () => {
    if (!activeDomain) {
      toast.error("Assign a domain first.");
      return;
    }
    setVerifying(true);
    try {
      const result = await domainVerificationService.verifyDomain({
        orgId,
        domain: activeDomain,
        verificationToken: token,
        dnsTarget: dnsTargetInput,
        onOrgPatched,
      });
      if (result.org) applyPatchLocally(result.org);
      setRecords(result.records);
      setVercelSyncState({
        synced: typeof result.vercelSynced === "boolean" ? result.vercelSynced : null,
        attached: result.vercelAttached,
        verified: result.vercelVerified,
        detail: result.vercelSyncDetail,
        challenges: result.vercelVerificationRecords,
      });
      if (result.verified) {
        toast.success(result.message);
      } else {
        toast.error(result.message || "DNS verification failed — inspect record diagnostics below.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to verify DNS records");
    } finally {
      setVerifying(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await domainVerificationService.disconnectDomain({ orgId, onOrgPatched });
      applyPatchLocally({
        custom_domain: "",
        custom_domain_status: "unconfigured",
        custom_domain_verified_at: null,
        custom_domain_last_error: "",
      });
      setRecords([]);
      toast.info("Custom domain disconnected. Built-in /s/ portal URL remains active.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to disconnect domain");
    } finally {
      setDisconnecting(false);
    }
  };

  const badgeMeta = STATUS_BADGE_MAP[status] || STATUS_BADGE_MAP.unconfigured;
  const StatusIcon = badgeMeta.icon;
  const cleanSlug = slugifyBrandSlug(brandSlug);
  const slugUrl = cleanSlug ? buildStorePortalUrl({ brandSlug: cleanSlug }) : "";
  const slugFallbackHref = cleanSlug ? `/s/${cleanSlug}` : "";
  const defaultExpectedTarget = domainInput
    ? isApexDomain(domainInput)
      ? DEFAULT_A_TARGET
      : DEFAULT_CNAME_TARGET
    : DEFAULT_CNAME_TARGET;

  return (
    <div className="space-y-4 text-xs">
      {/* Default /s/ Portal URL */}
      {slugUrl && (
        <div className="p-3 rounded-xl border border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-foreground">Default Branded Store URL</p>
            <p className="font-mono text-[11px] text-primary truncate">{slugUrl}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-[11px]"
              onClick={() => void handleCopy(slugUrl, "store URL")}
            >
              <Copy className="w-3 h-3 mr-1" />
              Copy
            </Button>
            <Button asChild type="button" size="sm" variant="outline" className="h-7 px-2.5 text-[11px]">
              <a href={slugFallbackHref} target="_blank" rel="noreferrer">
                <ExternalLink className="w-3 h-3 mr-1" />
                Open
              </a>
            </Button>
          </div>
        </div>
      )}

      {/* Domain Assignment Form */}
      <div className="p-3.5 rounded-xl border border-border space-y-3 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-bold text-foreground flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-primary" />
              Connect Custom Domain for {storeName || "Store"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Connect a branded subdomain (e.g. billing.company.com) or root domain with DNS verification.
            </p>
          </div>
          <Badge variant="outline" className={`text-[10px] gap-1 ${badgeMeta.className}`}>
            <StatusIcon className="w-3 h-3" />
            {badgeMeta.label}
          </Badge>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="e.g. billing.acmemetals.com"
            className="h-9 font-mono text-xs flex-1 min-w-0"
          />
          <Button
            type="button"
            size="sm"
            disabled={configuring}
            onClick={() => void handleAssignDomain(false)}
            className="sm:shrink-0 font-semibold"
          >
            {configuring && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
            Assign Domain &amp; Get DNS Records
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowTargetOverride((prev) => !prev)}
            className="text-[11px] text-primary hover:underline font-medium"
          >
            {showTargetOverride ? "Hide Custom DNS Target" : "Customize CNAME / A Record Target"}
          </button>
          {activeDomain && status === "verified" && (
            <a
              href={`https://${activeDomain}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              https://{activeDomain}
            </a>
          )}
        </div>

        {showTargetOverride && (
          <div className="space-y-1">
            <Label className="text-[11px]">Hosting DNS Target (Optional Override)</Label>
            <Input
              value={dnsTargetInput}
              onChange={(e) => setDnsTargetInput(e.target.value)}
              placeholder={`Default: ${defaultExpectedTarget}`}
              className="h-8 font-mono text-xs"
            />
          </div>
        )}
      </div>

      {/* Required DNS Records & Verification Controls */}
      {activeDomain && records.length > 0 && (
        <div className="rounded-xl border border-border overflow-hidden bg-card">
          <div className="px-3.5 py-2.5 border-b border-border bg-muted/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-bold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                Required DNS Records for <span className="font-mono text-primary">{activeDomain}</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                Add both records below at your DNS provider, then click Verify DNS Records.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="sm"
                onClick={() => void handleVerifyDns()}
                disabled={verifying}
                className="h-8 text-xs font-bold"
              >
                {verifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                )}
                Verify DNS Records
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleAssignDomain(true)}
                disabled={configuring || verifying}
                className="h-8 text-xs"
              >
                Rotate Token
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void handleDisconnect()}
                disabled={disconnecting}
                className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
              >
                <Unlink className="w-3.5 h-3.5 mr-1" />
                Disconnect
              </Button>
            </div>
          </div>

          {lastError && status === "failed" && (
            <div className="px-3.5 py-2.5 bg-destructive/10 border-b border-destructive/20 text-[11px] text-destructive flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{lastError}</span>
            </div>
          )}

          {verifiedAt && status === "verified" && (
            <div className="px-3.5 py-2 bg-emerald-500/10 border-b border-emerald-500/20 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                Domain verified on {new Date(verifiedAt).toLocaleString()}. Serving custom branding for{" "}
                <strong className="font-mono">{activeDomain}</strong>.
              </span>
            </div>
          )}

          {activeDomain &&
            normalizeCustomDomain(activeDomain) !== HIMGIRI_VERCEL_HOST &&
            !vercelSyncState.attached &&
            vercelSyncState.synced !== true && (
              <div className="px-3.5 py-2.5 bg-amber-500/10 border-b border-amber-500/25 text-[11px] text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                    Hosting Binding Required on Vercel (Avoids{" "}
                    <span className="font-mono">404: DEPLOYMENT_NOT_FOUND</span>)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => void handleCopy(activeDomain, "domain name")}
                  >
                    <Copy className="w-3 h-3 mr-1" />
                    Copy {activeDomain}
                  </Button>
                </div>
                <p className="leading-relaxed text-amber-800 dark:text-amber-200/90">
                  After DNS resolves to Vercel, Vercel also needs{" "}
                  <strong className="font-mono">{activeDomain}</strong> attached in{" "}
                  <strong>Vercel -&gt; Project -&gt; Settings -&gt; Domains</strong>. (To automate
                  this for all future stores, set{" "}
                  <span className="font-mono">VERCEL_API_TOKEN</span> &amp;{" "}
                  <span className="font-mono">VERCEL_PROJECT_ID</span> in Supabase Edge Function
                  secrets.)
                </p>
                {vercelSyncState.detail && (
                  <p className="text-[10px] font-mono opacity-80">
                    Sync status: {vercelSyncState.detail}
                  </p>
                )}
              </div>
            )}

          {activeDomain &&
            normalizeCustomDomain(activeDomain) !== HIMGIRI_VERCEL_HOST &&
            vercelSyncState.attached &&
            vercelSyncState.verified === false && (
              <div className="px-3.5 py-2.5 bg-blue-500/10 border-b border-blue-500/25 text-[11px] space-y-2">
                <p className="font-bold text-blue-800 dark:text-blue-200 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  Vercel Ownership Verification Required for {activeDomain} (Clears 404: DEPLOYMENT_NOT_FOUND)
                </p>
                <p className="text-blue-900/90 dark:text-blue-200/90 leading-relaxed">
                  <strong>{activeDomain}</strong> is attached to your Vercel project, but Vercel
                  requires ownership verification before routing live HTTPS traffic. Add the TXT
                  record below in your DNS provider (Cloudflare / registrar), then click{" "}
                  <strong>Verify DNS Records</strong>:
                </p>
                {vercelSyncState.challenges && vercelSyncState.challenges.length > 0 ? (
                  <div className="space-y-1.5 rounded-lg border border-blue-500/20 bg-background/80 p-2.5">
                    {vercelSyncState.challenges.map((ch, idx) => (
                      <div key={idx} className="font-mono text-[10px] flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-[9px]">{ch.type}</Badge>
                        <span>
                          Host: <strong>{ch.domain}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(ch.domain, "Vercel TXT host")}
                          className="p-0.5 rounded hover:bg-muted text-muted-foreground"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <span className="break-all">
                          Value: <strong>{ch.value}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(ch.value, "Vercel verification value")}
                          className="p-0.5 rounded hover:bg-muted text-muted-foreground"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-muted-foreground">
                    Open <strong>Vercel -&gt; Project -&gt; Settings -&gt; Domains -&gt; {activeDomain}</strong>{" "}
                    and expand the red <strong>Verification Required</strong> dropdown to copy Vercel&apos;s{" "}
                    <span className="font-mono">_vercel</span> TXT record.
                  </p>
                )}
              </div>
            )}

          {/* Cloudflare / Registrar Tip */}
          <div className="px-3.5 py-2 bg-muted/20 border-b border-border text-[10px] text-muted-foreground leading-relaxed">
            <strong>DNS Tip (Cloudflare / GoDaddy / Namecheap):</strong> Keep{" "}
            <span className="font-mono text-foreground">{records[0]?.recordType}</span> proxy set to{" "}
            <strong>DNS Only (Grey Cloud)</strong> on Cloudflare (or set Cloudflare SSL/TLS to{" "}
            <strong>Full (strict)</strong> if proxied), and add the{" "}
            <span className="font-mono text-foreground">TXT</span> verification record using the
            exact Name/Host listed in the table below.
          </div>

          {/* Desktop & Scrollable Mobile Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-xs border-collapse">
              <thead className="bg-muted/20 border-b border-border text-[10px] uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Type</th>
                  <th className="px-3 py-2 text-left">Name / Host</th>
                  <th className="px-3 py-2 text-left">Value / Points To</th>
                  <th className="px-3 py-2 text-left">TTL</th>
                  <th className="px-3 py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {records.map((rec) => (
                  <tr key={rec.id} className="align-top">
                    <td className="px-3 py-2.5">
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {rec.recordType}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 font-mono font-semibold text-foreground">
                        <span className="break-all">{rec.hostLabel}</span>
                        <button
                          type="button"
                          aria-label={`Copy ${rec.recordType} host`}
                          onClick={() => void handleCopy(rec.hostLabel, `${rec.recordType} host`)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      </div>
                      <p className="text-[10px] text-muted-foreground font-mono">{rec.fqdn}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 font-mono text-foreground">
                        <span className="break-all">{rec.targetValue}</span>
                        <button
                          type="button"
                          aria-label={`Copy ${rec.recordType} value`}
                          onClick={() => void handleCopy(rec.targetValue, `${rec.recordType} value`)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{rec.purpose}</p>
                      {rec.observed && (
                        <p className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          Observed DNS: {rec.observed.length ? rec.observed.join(", ") : "None found"}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-muted-foreground">{rec.ttl}</td>
                    <td className="px-3 py-2.5 text-right">
                      {rec.matched === true ? (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-emerald-500/15 text-emerald-700 border-emerald-500/30"
                        >
                          Matched
                        </Badge>
                      ) : rec.matched === false ? (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-destructive/15 text-destructive border-destructive/30"
                        >
                          Not Matched
                        </Badge>
                      ) : status === "verified" ? (
                        <Badge
                          variant="outline"
                          className="text-[10px] bg-emerald-500/15 text-emerald-700 border-emerald-500/30"
                        >
                          Verified
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">
                          Pending
                        </Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
