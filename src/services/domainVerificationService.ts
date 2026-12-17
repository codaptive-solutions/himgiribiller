import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import {
  getLocalOrgRegistry,
  saveLocalOrgRegistry,
  type OrgData,
} from "@/hooks/useOrganization";
import { normalizeCustomDomain } from "@/utils/storeBrandUrl";
import { HIMGIRI_VERCEL_HOST, isHimgiriOrganization, PLATFORM_HOSTS } from "@/config/brand";
import { notifyStoreOwnersChanged } from "@/services/usersService";

export type DomainVerificationStatus =
  | "unconfigured"
  | "pending_verification"
  | "verified"
  | "failed";

export interface DnsRecordSpec {
  id: string;
  recordType: "CNAME" | "A" | "TXT";
  hostLabel: string;
  fqdn: string;
  targetValue: string;
  ttl: string;
  purpose: string;
  matched?: boolean;
  observed?: string[];
}

export interface VercelVerificationChallenge {
  type: string;
  domain: string;
  value: string;
}

export interface DomainVerificationResult {
  verified: boolean;
  status: DomainVerificationStatus;
  message: string;
  checkedAt: string;
  org?: Partial<OrgData>;
  records: DnsRecordSpec[];
  vercelSynced?: boolean;
  vercelAttached?: boolean;
  vercelVerified?: boolean;
  vercelSyncDetail?: string;
  vercelVerificationRecords?: VercelVerificationChallenge[];
  cloudflareProxied?: boolean;
}

export const DEFAULT_CNAME_TARGET = "cname.vercel-dns.com";
export const DEFAULT_A_TARGET = "76.76.21.21";

export function isVercelIp(ip: string): boolean {
  const clean = ip.trim();
  if (!clean) return false;
  if (/^76\.76\.21\.\d{1,3}$/.test(clean)) return true;
  if (/^216\.198\.79\.\d{1,3}$/.test(clean)) return true;
  if (/^64\.29\.17\.\d{1,3}$/.test(clean)) return true;
  return false;
}

export function isCloudflareProxyIp(ip: string): boolean {
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 104 && b >= 16 && b <= 31) return true;
  if (a === 172 && b >= 64 && b <= 71) return true;
  if (a === 162 && (b === 158 || b === 159)) return true;
  if (a === 188 && b === 114) return true;
  if (a === 198 && b === 41) return true;
  if (a === 190 && b === 93) return true;
  return false;
}

function extractRootDomain(domain: string): string {
  const parts = normalizeCustomDomain(domain).split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const tailTwo = parts.slice(-2).join(".");
  if (TWO_LEVEL_TLDS.has(tailTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return parts.slice(-2).join(".");
}

const TWO_LEVEL_TLDS = new Set([
  "co.in",
  "com.in",
  "org.in",
  "net.in",
  "firm.in",
  "ind.in",
  "gen.in",
  "co.uk",
  "org.uk",
  "com.au",
  "net.au",
  "co.nz",
  "co.za",
  "com.sg",
]);

export function isValidCustomDomain(raw?: string | null): boolean {
  const domain = normalizeCustomDomain(raw);
  if (!domain || domain.length > 253) return false;
  if (domain === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain);
}

export function isApexDomain(domain: string): boolean {
  const clean = normalizeCustomDomain(domain);
  const parts = clean.split(".").filter(Boolean);
  if (parts.length <= 2) return true;
  const tailTwo = parts.slice(-2).join(".");
  if (TWO_LEVEL_TLDS.has(tailTwo)) {
    return parts.length <= 3;
  }
  return false;
}

export function extractSubdomainHostLabel(domain: string): string {
  const clean = normalizeCustomDomain(domain);
  if (isApexDomain(clean)) return "@";
  const parts = clean.split(".").filter(Boolean);
  const tailTwo = parts.slice(-2).join(".");
  const rootPartsCount = TWO_LEVEL_TLDS.has(tailTwo) ? 3 : 2;
  return parts.slice(0, parts.length - rootPartsCount).join(".") || "@";
}

export function generateDomainVerificationToken(): string {
  const bytes = new Uint8Array(10);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `hbv_${hex}`;
}

export function buildRequiredDnsRecords(params: {
  domain: string;
  verificationToken: string;
  dnsTarget?: string | null;
}): DnsRecordSpec[] {
  const domain = normalizeCustomDomain(params.domain);
  if (!domain) return [];

  const apex = isApexDomain(domain);
  const subLabel = extractSubdomainHostLabel(domain);
  const cleanTarget =
    normalizeCustomDomain(params.dnsTarget) || (apex ? DEFAULT_A_TARGET : DEFAULT_CNAME_TARGET);
  const token = (params.verificationToken || "").trim() || "hbv_pending";

  const routingRecord: DnsRecordSpec = apex
    ? {
        id: "routing",
        recordType: "A",
        hostLabel: "@",
        fqdn: domain,
        targetValue: cleanTarget,
        ttl: "Auto",
        purpose: "Points your root domain traffic & SSL certificate to this portal",
      }
    : {
        id: "routing",
        recordType: "CNAME",
        hostLabel: subLabel,
        fqdn: domain,
        targetValue: cleanTarget,
        ttl: "Auto",
        purpose: "Routes your custom store subdomain with automatic HTTPS",
      };

  const txtHostLabel = apex ? "_biller-verify" : `_biller-verify.${subLabel}`;
  const txtFqdn = `_biller-verify.${domain}`;
  const txtRecord: DnsRecordSpec = {
    id: "txt",
    recordType: "TXT",
    hostLabel: txtHostLabel,
    fqdn: txtFqdn,
    targetValue: `biller-domain-verify=${token}`,
    ttl: "300",
    purpose: "Proves ownership of this domain for this Store Owner workspace",
  };

  return [routingRecord, txtRecord];
}

export async function queryDohRecords(
  name: string,
  rrtype: "TXT" | "CNAME" | "A"
): Promise<string[]> {
  const cleanName = name.replace(/\.$/, "");
  const endpoints = [
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(cleanName)}&type=${rrtype}`,
    `https://dns.google/resolve?name=${encodeURIComponent(cleanName)}&type=${rrtype}`,
  ];

  for (const url of endpoints) {
    try {
      const resp = await fetch(url, {
        headers: { Accept: "application/dns-json" },
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const answers = Array.isArray(data?.Answer) ? data.Answer : [];
      const typeCode = rrtype === "A" ? 1 : rrtype === "CNAME" ? 5 : 16;
      const vals = answers
        .filter((a: any) => a?.type === typeCode && typeof a?.data === "string")
        .map((a: any) => {
          const raw = String(a.data).trim();
          if (rrtype === "TXT") {
            return raw.replace(/^"+|"+$/g, "").replace(/"\s*"/g, "");
          }
          if (rrtype === "CNAME") {
            return raw.replace(/\.$/, "").toLowerCase();
          }
          return raw;
        })
        .filter(Boolean);
      if (vals.length > 0 || data?.Status === 0) {
        return vals;
      }
    } catch {
      // try next DNS-over-HTTPS provider
    }
  }
  return [];
}

function updateLocalRegistryDomain(orgId: string, patch: Partial<OrgData>): OrgData | null {
  const list = getLocalOrgRegistry();
  let updatedRow: OrgData | null = null;
  const next = list.map((o) => {
    if (o.id !== orgId) return o;
    updatedRow = { ...o, ...patch };
    return updatedRow;
  });
  if (updatedRow) {
    saveLocalOrgRegistry(next);
  }
  return updatedRow;
}

async function parseFnError(error: any, data: any): Promise<{ unavailable: boolean; message: string }> {
  const ctx = error?.context;
  const status = typeof ctx?.status === "number" ? ctx.status : undefined;
  if (data?.error && typeof data.error === "string") {
    return { unavailable: status === 404, message: data.error };
  }
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.json();
      if (body?.error) return { unavailable: status === 404, message: String(body.error) };
    } catch {
      // ignore non-json error response
    }
  }
  const msg = String(error?.message || "");
  const name = String(error?.name || "");
  const unavailable =
    status === 404 ||
    name === "FunctionsFetchError" ||
    name === "FunctionsRelayError" ||
    /failed to send|fetch|network|404|not found/i.test(msg);
  return { unavailable, message: msg || "Domain service request failed." };
}

export const domainVerificationService = {
  async configureDomain(params: {
    orgId: string;
    domain: string;
    dnsTarget?: string;
    regenerateToken?: boolean;
    existingToken?: string;
    existingStatus?: DomainVerificationStatus;
    existingDomain?: string;
    onOrgPatched?: (patch: Partial<OrgData>) => Promise<unknown> | void;
  }): Promise<{
    orgPatch: Partial<OrgData>;
    records: DnsRecordSpec[];
    vercelSynced?: boolean;
    vercelAttached?: boolean;
    vercelVerified?: boolean;
    vercelSyncDetail?: string;
    vercelVerificationRecords?: VercelVerificationChallenge[];
  }> {
    const cleanDomain = normalizeCustomDomain(params.domain);
    if (!isValidCustomDomain(cleanDomain)) {
      throw new Error(
        "Please enter a valid domain or subdomain (for example: billing.yourstore.com)."
      );
    }

    if ((PLATFORM_HOSTS as readonly string[]).includes(cleanDomain)) {
      throw new Error(
        `"${cleanDomain}" is reserved for the CredSmart Platform Admin Portal.`
      );
    }

    const localOrgs = getLocalOrgRegistry();
    const targetOrg = localOrgs.find((o) => o.id === params.orgId);
    if (cleanDomain === HIMGIRI_VERCEL_HOST && targetOrg && !isHimgiriOrganization(targetOrg)) {
      throw new Error(`"${HIMGIRI_VERCEL_HOST}" is reserved exclusively for the Himgiri Store.`);
    }

    const apex = isApexDomain(cleanDomain);
    const cleanTarget =
      normalizeCustomDomain(params.dnsTarget) || (apex ? DEFAULT_A_TARGET : DEFAULT_CNAME_TARGET);

    const dupLocal = localOrgs.find(
      (o) => o.id !== params.orgId && normalizeCustomDomain(o.custom_domain) === cleanDomain
    );
    if (dupLocal) {
      throw new Error(`Domain "${cleanDomain}" is already assigned to "${dupLocal.name}".`);
    }

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("verify-store-domain", {
        body: {
          action: "configure",
          orgId: params.orgId,
          customDomain: cleanDomain,
          dnsTarget: cleanTarget,
          regenerateToken: Boolean(params.regenerateToken),
        },
      });

      if (!fnErr && fnData?.ok && fnData.org) {
        const orgRow = fnData.org as OrgData;
        const orgPatch: Partial<OrgData> = {
          custom_domain: orgRow.custom_domain,
          custom_domain_status: orgRow.custom_domain_status,
          custom_domain_verification_token: orgRow.custom_domain_verification_token,
          custom_domain_verified_at: orgRow.custom_domain_verified_at,
          custom_domain_dns_target: orgRow.custom_domain_dns_target,
          custom_domain_last_error: orgRow.custom_domain_last_error,
        };
        updateLocalRegistryDomain(params.orgId, orgPatch);
        await params.onOrgPatched?.(orgPatch);
        notifyStoreOwnersChanged();
        return {
          orgPatch,
          records: buildRequiredDnsRecords({
            domain: cleanDomain,
            verificationToken: orgRow.custom_domain_verification_token || "",
            dnsTarget: orgRow.custom_domain_dns_target,
          }),
          vercelSynced: Boolean(fnData.vercelSync?.ok),
          vercelAttached: Boolean(fnData.vercelSync?.attached),
          vercelVerified: Boolean(fnData.vercelSync?.verifiedByVercel),
          vercelSyncDetail:
            typeof fnData.vercelSync?.detail === "string" ? fnData.vercelSync.detail : undefined,
          vercelVerificationRecords: Array.isArray(fnData.vercelSync?.verificationRecords)
            ? fnData.vercelSync.verificationRecords
            : undefined,
        };
      }

      if (fnErr || fnData?.error) {
        const parsed = await parseFnError(fnErr, fnData);
        if (!parsed.unavailable) throw new Error(parsed.message);
      }
    }

    const isPlatformManagedVercel = cleanDomain === HIMGIRI_VERCEL_HOST;
    const domainChanged = normalizeCustomDomain(params.existingDomain) !== cleanDomain;
    const token =
      params.regenerateToken || !params.existingToken
        ? generateDomainVerificationToken()
        : params.existingToken;
    const nextStatus: DomainVerificationStatus = isPlatformManagedVercel
      ? "verified"
      : domainChanged || params.regenerateToken
        ? "pending_verification"
        : params.existingStatus || "pending_verification";

    const orgPatch: Partial<OrgData> = {
      custom_domain: cleanDomain,
      custom_domain_verification_token: token,
      custom_domain_dns_target: cleanTarget,
      custom_domain_status: nextStatus,
      custom_domain_verified_at: isPlatformManagedVercel
        ? new Date().toISOString()
        : domainChanged || params.regenerateToken
          ? null
          : undefined,
      custom_domain_last_error: "",
    };

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { error } = await supabase
        .from("organizations")
        .update({
          ...orgPatch,
          updated_at: new Date().toISOString(),
        })
        .eq("id", params.orgId);
      if (error) throw new Error(error.message);
    }

    updateLocalRegistryDomain(params.orgId, orgPatch);
    await params.onOrgPatched?.(orgPatch);
    notifyStoreOwnersChanged();

    return {
      orgPatch,
      records: buildRequiredDnsRecords({
        domain: cleanDomain,
        verificationToken: token,
        dnsTarget: cleanTarget,
      }),
    };
  },

  async verifyDomain(params: {
    orgId: string;
    domain: string;
    verificationToken?: string;
    dnsTarget?: string | null;
    onOrgPatched?: (patch: Partial<OrgData>) => Promise<unknown> | void;
  }): Promise<DomainVerificationResult> {
    const cleanDomain = normalizeCustomDomain(params.domain);
    if (!isValidCustomDomain(cleanDomain)) {
      throw new Error("Please assign a valid custom domain before running DNS verification.");
    }

    if ((PLATFORM_HOSTS as readonly string[]).includes(cleanDomain)) {
      throw new Error(`"${cleanDomain}" is reserved for the CredSmart Platform Admin Portal.`);
    }

    const token = (params.verificationToken || "").trim() || generateDomainVerificationToken();
    if (cleanDomain === HIMGIRI_VERCEL_HOST) {
      const nowIso = new Date().toISOString();
      const orgPatch: Partial<OrgData> = {
        custom_domain: cleanDomain,
        custom_domain_verification_token: token,
        custom_domain_dns_target: cleanDomain,
        custom_domain_status: "verified",
        custom_domain_verified_at: nowIso,
        custom_domain_last_error: "",
        custom_domain_last_checked_at: nowIso,
      };
      if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
        await supabase
          .from("organizations")
          .update({ ...orgPatch, updated_at: nowIso })
          .eq("id", params.orgId);
      }
      updateLocalRegistryDomain(params.orgId, orgPatch);
      await params.onOrgPatched?.(orgPatch);
      notifyStoreOwnersChanged();
      return {
        verified: true,
        status: "verified",
        message: `Platform-managed host "${cleanDomain}" is verified for Himgiri Store.`,
        checkedAt: nowIso,
        org: orgPatch,
        records: [],
      };
    }

    const apex = isApexDomain(cleanDomain);
    const cleanTarget =
      normalizeCustomDomain(params.dnsTarget) || (apex ? DEFAULT_A_TARGET : DEFAULT_CNAME_TARGET);

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("verify-store-domain", {
        body: {
          action: "verify",
          orgId: params.orgId,
          customDomain: cleanDomain,
          dnsTarget: cleanTarget,
        },
      });

      if (!fnErr && fnData?.ok && fnData.org) {
        const orgRow = fnData.org as OrgData;
        const orgPatch: Partial<OrgData> = {
          custom_domain: orgRow.custom_domain,
          custom_domain_status: orgRow.custom_domain_status,
          custom_domain_verification_token: orgRow.custom_domain_verification_token,
          custom_domain_verified_at: orgRow.custom_domain_verified_at,
          custom_domain_dns_target: orgRow.custom_domain_dns_target,
          custom_domain_last_error: orgRow.custom_domain_last_error,
          custom_domain_last_checked_at: orgRow.custom_domain_last_checked_at,
        };
        updateLocalRegistryDomain(params.orgId, orgPatch);
        await params.onOrgPatched?.(orgPatch);
        notifyStoreOwnersChanged();

        const baseRecords = buildRequiredDnsRecords({
          domain: cleanDomain,
          verificationToken: orgRow.custom_domain_verification_token || token,
          dnsTarget: orgRow.custom_domain_dns_target || cleanTarget,
        });
        const checks = fnData.checks || {};
        const enriched = baseRecords.map((rec) => {
          if (rec.id === "routing" && checks.routing) {
            return {
              ...rec,
              matched: Boolean(checks.routing.matched),
              observed: Array.isArray(checks.routing.observed) ? checks.routing.observed : [],
            };
          }
          if (rec.id === "txt" && checks.txt) {
            return {
              ...rec,
              matched: Boolean(checks.txt.matched),
              observed: Array.isArray(checks.txt.observed) ? checks.txt.observed : [],
            };
          }
          return rec;
        });

        return {
          verified: Boolean(fnData.verified),
          status: (fnData.status || orgRow.custom_domain_status || "failed") as DomainVerificationStatus,
          message: String(fnData.message || ""),
          checkedAt: orgRow.custom_domain_last_checked_at || new Date().toISOString(),
          org: orgPatch,
          records: enriched,
          vercelSynced: Boolean(fnData.vercelSync?.ok),
          vercelAttached: Boolean(fnData.vercelSync?.attached),
          vercelVerified: Boolean(fnData.vercelSync?.verifiedByVercel),
          vercelSyncDetail:
            typeof fnData.vercelSync?.detail === "string" ? fnData.vercelSync.detail : undefined,
          vercelVerificationRecords: Array.isArray(fnData.vercelSync?.verificationRecords)
            ? fnData.vercelSync.verificationRecords
            : undefined,
          cloudflareProxied: Boolean(fnData.cloudflareProxied),
        };
      }

      if (fnErr || fnData?.error) {
        const parsed = await parseFnError(fnErr, fnData);
        if (!parsed.unavailable) throw new Error(parsed.message);
      }
    }

    // Fallback direct DoH verification (Cloudflare / Google DNS-over-HTTPS)
    const records = buildRequiredDnsRecords({
      domain: cleanDomain,
      verificationToken: token,
      dnsTarget: cleanTarget,
    });
    const rootDomain = extractRootDomain(cleanDomain);
    const txtFqdn = `_biller-verify.${cleanDomain}`;
    const txtRootSub = `_biller-verify.${rootDomain}`;
    const expectedTxt = `biller-domain-verify=${token}`;

    const [txtSubVals, txtDomainVals, txtRootVals, cnameVals, aVals] = await Promise.all([
      queryDohRecords(txtFqdn, "TXT"),
      queryDohRecords(cleanDomain, "TXT"),
      txtRootSub !== txtFqdn ? queryDohRecords(txtRootSub, "TXT") : Promise.resolve([] as string[]),
      apex ? Promise.resolve([] as string[]) : queryDohRecords(cleanDomain, "CNAME"),
      queryDohRecords(cleanDomain, "A"),
    ]);

    const observedTxt = Array.from(new Set([...txtSubVals, ...txtDomainVals, ...txtRootVals]));
    const txtMatched = observedTxt.some((v) => v.includes(expectedTxt));

    const cloudflareProxied = aVals.some(isCloudflareProxyIp);
    const observedRouting = apex ? aVals : cnameVals.length > 0 ? cnameVals : aVals;
    const routingMatched = apex
      ? aVals.some((ip) => ip === cleanTarget || isVercelIp(ip))
      : cnameVals.some(
          (val) =>
            val === cleanTarget ||
            val === DEFAULT_CNAME_TARGET ||
            val.endsWith(".vercel-dns.com") ||
            /\.vercel-dns-\d+\.com$/i.test(val) ||
            val === HIMGIRI_VERCEL_HOST
        ) || aVals.some(isVercelIp);

    const verified = txtMatched && routingMatched;
    const nowIso = new Date().toISOString();
    const reasons: string[] = [];
    if (!routingMatched) {
      if (cloudflareProxied) {
        reasons.push(
          `Cloudflare Proxy (Orange Cloud) detected on "${cleanDomain}" (${observedRouting.join(", ")}) — switch Proxy status to DNS Only (Grey Cloud) or ensure Full (Strict) SSL points to Vercel.`
        );
      } else {
        reasons.push(
          `${apex ? "A" : "CNAME"} record on "${cleanDomain}" must point to ${cleanTarget} (observed: ${
            observedRouting.length ? observedRouting.join(", ") : "none"
          }).`
        );
      }
    }
    if (!txtMatched) {
      reasons.push(
        `TXT ownership record "${expectedTxt}" not found on "${txtFqdn}" (observed: ${
          observedTxt.length ? observedTxt.join(", ") : "none"
        }).`
      );
    }

    const nextStatus: DomainVerificationStatus = verified ? "verified" : "failed";
    const lastError = reasons.join(" ");
    const orgPatch: Partial<OrgData> = {
      custom_domain: cleanDomain,
      custom_domain_verification_token: token,
      custom_domain_dns_target: cleanTarget,
      custom_domain_status: nextStatus,
      custom_domain_verified_at: verified ? nowIso : null,
      custom_domain_last_error: lastError,
      custom_domain_last_checked_at: nowIso,
    };

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      await supabase
        .from("organizations")
        .update({ ...orgPatch, updated_at: nowIso })
        .eq("id", params.orgId);
    }

    updateLocalRegistryDomain(params.orgId, orgPatch);
    await params.onOrgPatched?.(orgPatch);
    notifyStoreOwnersChanged();

    return {
      verified,
      status: nextStatus,
      message: verified
        ? `Domain "${cleanDomain}" is verified and active.`
        : lastError || "DNS records could not be verified yet.",
      checkedAt: nowIso,
      org: orgPatch,
      vercelSynced: false,
      cloudflareProxied,
      records: records.map((rec) =>
        rec.id === "routing"
          ? { ...rec, matched: routingMatched, observed: observedRouting }
          : { ...rec, matched: txtMatched, observed: observedTxt }
      ),
    };
  },

  async getVercelDomainStatus(orgId: string, domain: string): Promise<{
    attached: boolean;
    verified: boolean;
    detail?: string;
    challenges?: VercelVerificationChallenge[];
  } | null> {
    const clean = normalizeCustomDomain(domain);
    if (!orgId || !clean || clean === HIMGIRI_VERCEL_HOST) return null;
    if (!isSupabaseConfigured || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return null;
    }
    try {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("verify-store-domain", {
        body: { action: "vercel_status", orgId, customDomain: clean },
      });
      if (fnErr || !fnData?.ok || !fnData?.vercelSync) return null;
      return {
        attached: Boolean(fnData.vercelSync.attached),
        verified: Boolean(fnData.vercelSync.verifiedByVercel),
        detail:
          typeof fnData.vercelSync.detail === "string" ? fnData.vercelSync.detail : undefined,
        challenges: Array.isArray(fnData.vercelSync.verificationRecords)
          ? fnData.vercelSync.verificationRecords
          : undefined,
      };
    } catch {
      return null;
    }
  },

  async disconnectDomain(params: {
    orgId: string;
    onOrgPatched?: (patch: Partial<OrgData>) => Promise<unknown> | void;
  }): Promise<void> {
    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { data: fnData, error: fnErr } = await supabase.functions.invoke("verify-store-domain", {
        body: { action: "disconnect", orgId: params.orgId },
      });
      if (!fnErr && fnData?.ok && fnData.org) {
        const orgRow = fnData.org as OrgData;
        const orgPatch: Partial<OrgData> = {
          custom_domain: "",
          custom_domain_status: "unconfigured",
          custom_domain_verified_at: null,
          custom_domain_last_error: "",
          custom_domain_last_checked_at: null,
        };
        updateLocalRegistryDomain(params.orgId, orgPatch);
        await params.onOrgPatched?.(orgPatch);
        notifyStoreOwnersChanged();
        return;
      }
      if (fnErr || fnData?.error) {
        const parsed = await parseFnError(fnErr, fnData);
        if (!parsed.unavailable) throw new Error(parsed.message);
      }
    }

    const orgPatch: Partial<OrgData> = {
      custom_domain: "",
      custom_domain_status: "unconfigured",
      custom_domain_verified_at: null,
      custom_domain_last_error: "",
      custom_domain_last_checked_at: null,
    };

    if (isSupabaseConfigured && (typeof navigator === "undefined" || navigator.onLine)) {
      const { error } = await supabase
        .from("organizations")
        .update({ ...orgPatch, updated_at: new Date().toISOString() })
        .eq("id", params.orgId);
      if (error) throw new Error(error.message);
    }

    updateLocalRegistryDomain(params.orgId, orgPatch);
    await params.onOrgPatched?.(orgPatch);
    notifyStoreOwnersChanged();
  },
};
