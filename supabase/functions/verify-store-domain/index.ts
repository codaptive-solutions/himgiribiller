import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_CNAME_TARGET = "cname.vercel-dns.com";
const DEFAULT_A_TARGET = "76.76.21.21";

function isVercelIp(ip: string): boolean {
  const clean = ip.trim();
  if (!clean) return false;
  if (clean === DEFAULT_A_TARGET || clean === "76.76.21.98" || clean === "76.76.21.142") return true;
  if (/^76\.76\.21\.\d{1,3}$/.test(clean)) return true;
  if (/^216\.198\.79\.\d{1,3}$/.test(clean)) return true;
  if (/^64\.29\.17\.\d{1,3}$/.test(clean)) return true;
  return false;
}

function isCloudflareProxyIp(ip: string): boolean {
  const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  // Cloudflare Anycast IPv4 ranges used by proxied records
  if (a === 104 && b >= 16 && b <= 31) return true;
  if (a === 172 && b >= 64 && b <= 71) return true;
  if (a === 162 && (b === 158 || b === 159)) return true;
  if (a === 188 && b === 114) return true;
  if (a === 198 && b === 41) return true;
  if (a === 190 && b === 93) return true;
  return false;
}

function extractRootDomain(domain: string): string {
  const parts = domain.split(".").filter(Boolean);
  if (parts.length <= 2) return domain;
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

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeDomain(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split(":")[0]
    .replace(/\.$/, "")
    .trim();
}

function isValidDomain(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  if (domain === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) return false;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain);
}

function isApexDomain(domain: string): boolean {
  const parts = domain.split(".").filter(Boolean);
  if (parts.length <= 2) return true;
  const tailTwo = parts.slice(-2).join(".");
  if (TWO_LEVEL_TLDS.has(tailTwo)) {
    return parts.length <= 3;
  }
  return false;
}

function extractSubdomainLabel(domain: string): string {
  if (isApexDomain(domain)) return "@";
  const parts = domain.split(".").filter(Boolean);
  const tailTwo = parts.slice(-2).join(".");
  const rootPartsCount = TWO_LEVEL_TLDS.has(tailTwo) ? 3 : 2;
  return parts.slice(0, parts.length - rootPartsCount).join(".") || "@";
}

function makeVerificationToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `hbv_${hex}`;
}

async function queryDohRecords(
  name: string,
  rrtype: "TXT" | "CNAME" | "A"
): Promise<string[]> {
  const cleanName = name.replace(/\.$/, "");
  const urls = [
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(cleanName)}&type=${rrtype}`,
    `https://dns.google/resolve?name=${encodeURIComponent(cleanName)}&type=${rrtype}`,
  ];

  for (const url of urls) {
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
      // try next DoH provider
    }
  }
  return [];
}

interface VercelSyncResult {
  attempted: boolean;
  ok: boolean;
  attached?: boolean;
  verifiedByVercel?: boolean;
  misconfigured?: boolean;
  configuredBy?: string | null;
  verificationRecords?: Array<{ type: string; domain: string; value: string }>;
  reason?: string;
  detail?: string;
}

async function resolveVercelTeamId(
  token: string,
  projectId: string,
  explicitTeamId: string
): Promise<string> {
  if (explicitTeamId) return explicitTeamId;

  const direct = await fetch(
    `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  ).catch(() => null);
  if (direct?.ok) {
    return "";
  }

  // Check defaultTeamId from /v2/user first (fast path for single-team Hobby/Pro tokens)
  const userResp = await fetch("https://api.vercel.com/v2/user", {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  const userData: any = userResp?.ok ? await userResp.json().catch(() => null) : null;
  const defaultTeamId = String(userData?.user?.defaultTeamId || "").trim();
  if (defaultTeamId) {
    const defProbe = await fetch(
      `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}?teamId=${encodeURIComponent(defaultTeamId)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null);
    if (defProbe?.ok) return defaultTeamId;
  }

  const teamsResp = await fetch("https://api.vercel.com/v2/teams", {
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null);
  if (!teamsResp?.ok) return defaultTeamId;

  const teamsData = await teamsResp.json().catch(() => ({}));
  const teams = Array.isArray(teamsData?.teams) ? teamsData.teams : [];
  for (const t of teams) {
    const tid = String(t?.id || "").trim();
    if (!tid) continue;
    const probe = await fetch(
      `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}?teamId=${encodeURIComponent(tid)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null);
    if (probe?.ok) {
      return tid;
    }
  }
  return defaultTeamId;
}

async function syncVercelProjectDomain(
  method: "POST" | "DELETE",
  domain: string
): Promise<VercelSyncResult> {
  const token = (Deno.env.get("VERCEL_API_TOKEN") || "").trim();
  const projectId = (Deno.env.get("VERCEL_PROJECT_ID") || "").trim();
  const explicitTeamId = (Deno.env.get("VERCEL_TEAM_ID") || "").trim();
  if (!token || !projectId) {
    return {
      attempted: false,
      ok: false,
      reason: "missing_vercel_secrets",
      detail: "Set VERCEL_API_TOKEN and VERCEL_PROJECT_ID in Supabase Edge Function secrets to auto-attach domains.",
    };
  }

  try {
    const teamId = await resolveVercelTeamId(token, projectId, explicitTeamId);
    const teamParam = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";

    if (method === "DELETE") {
      const delResp = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}${teamParam}`,
        { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
      );
      const delBody = await delResp.json().catch(() => ({}));
      return {
        attempted: true,
        ok: delResp.ok || delResp.status === 404,
        attached: false,
        detail: delBody?.error?.message || "Removed from Vercel project.",
      };
    }

    const addResp = await fetch(
      `https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/domains${teamParam}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: domain }),
      }
    );
    const addBody = await addResp.json().catch(() => ({}));

    // Read authoritative domain status + trigger Vercel verification if pending
    const getResp = await fetch(
      `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}${teamParam}`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null);
    let domainObj: any = getResp?.ok ? await getResp.json().catch(() => null) : null;
    const attached = Boolean(addResp.ok || domainObj?.name);

    if (attached && domainObj && !domainObj.verified) {
      const verResp = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}/verify${teamParam}`,
        { method: "POST", headers: { Authorization: `Bearer ${token}` } }
      ).catch(() => null);
      if (verResp?.ok) {
        domainObj = await verResp.json().catch(() => domainObj);
      }
    }

    const cfgResp = await fetch(
      `https://api.vercel.com/v6/domains/${encodeURIComponent(domain)}/config${teamParam}`,
      { headers: { Authorization: `Bearer ${token}` } }
    ).catch(() => null);
    const cfgBody: any = cfgResp?.ok ? await cfgResp.json().catch(() => null) : null;

    const verificationRecords = Array.isArray(domainObj?.verification)
      ? domainObj.verification
          .filter((v: any) => v?.type && v?.domain && v?.value)
          .map((v: any) => ({
            type: String(v.type),
            domain: String(v.domain),
            value: String(v.value),
          }))
      : [];

    return {
      attempted: true,
      ok: attached,
      attached,
      verifiedByVercel: Boolean(domainObj?.verified),
      misconfigured: typeof cfgBody?.misconfigured === "boolean" ? cfgBody.misconfigured : undefined,
      configuredBy: cfgBody?.configuredBy ?? null,
      verificationRecords,
      detail:
        addBody?.error?.message ||
        (attached
          ? domainObj?.verified
            ? "Attached & verified on Vercel."
            : "Attached to Vercel project (awaiting Vercel domain verification)."
          : `HTTP ${addResp.status}`),
    };
  } catch (err) {
    return {
      attempted: true,
      ok: false,
      detail: err instanceof Error ? err.message : "Vercel API error",
    };
  }
}

async function probeLiveDeploymentHttps(domain: string): Promise<{
  reachable: boolean;
  isDeploymentNotFound: boolean;
  status?: number;
}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`https://${domain}/`, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
    });
    const vercelErr = resp.headers.get("x-vercel-error") || "";
    const text = await resp.text().catch(() => "");
    const isNotFound =
      vercelErr === "DEPLOYMENT_NOT_FOUND" ||
      (resp.status === 404 && /DEPLOYMENT_NOT_FOUND/i.test(text));
    const looksLikeOurSpa =
      resp.ok &&
      (/<div id="root"><\/div>/i.test(text) || /CredSmart|Himgiri/i.test(text));
    return {
      reachable: looksLikeOurSpa,
      isDeploymentNotFound: isNotFound,
      status: resp.status,
    };
  } catch {
    return { reachable: false, isDeploymentNotFound: false };
  } finally {
    clearTimeout(timeout);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Missing authorization token." }, 401);

    const { data: authData, error: authErr } = await adminClient.auth.getUser(token);
    if (authErr || !authData?.user) return json({ error: "Unauthorized session." }, 401);
    const caller = authData.user;

    const body = await req.json();
    const action = String(body?.action || "").trim();
    const orgId = String(body?.orgId || "").trim();
    if (!orgId) return json({ error: "orgId is required." }, 400);

    const [{ data: toolOwnerMem }, { data: orgMem }, { data: orgRow }] = await Promise.all([
      adminClient
        .from("organization_memberships")
        .select("id")
        .eq("user_id", caller.id)
        .eq("role", "tool_owner")
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
      adminClient
        .from("organization_memberships")
        .select("id, role, is_active")
        .eq("org_id", orgId)
        .eq("user_id", caller.id)
        .eq("is_active", true)
        .maybeSingle(),
      adminClient.from("organizations").select("*").eq("id", orgId).maybeSingle(),
    ]);

    if (!orgRow) return json({ error: "Organization not found." }, 404);

    const allowed =
      Boolean(toolOwnerMem) ||
      Boolean(orgMem && ["tool_owner", "store_owner", "admin"].includes(String(orgMem.role)));
    if (!allowed) {
      return json({ error: "Only Tool Owners, Store Owners, or Admins can manage store domains." }, 403);
    }

    if (action === "vercel_status") {
      const domain = normalizeDomain(body?.customDomain || orgRow.custom_domain);
      if (!isValidDomain(domain)) {
        return json({ ok: true, vercelSync: { attempted: false, ok: false } });
      }
      const vercelSync = await syncVercelProjectDomain("POST", domain);
      return json({ ok: true, vercelSync });
    }

    if (action === "configure") {
      const domain = normalizeDomain(body?.customDomain);
      if (!isValidDomain(domain)) {
        return json({ error: "Please enter a valid domain or subdomain (e.g. billing.yourstore.com)." }, 400);
      }

      const PLATFORM_RESERVED = [
        "billing.credsmart.online",
        "credsmart.online",
        "www.credsmart.online",
        "codaptive.online",
        "www.codaptive.online",
        "admin.codaptive.online",
        "app.codaptive.online",
      ];
      if (PLATFORM_RESERVED.includes(domain)) {
        return json(
          { error: `"${domain}" is reserved for the CredSmart Platform Admin Portal.` },
          400
        );
      }

      const isHimgiriOrg =
        Boolean(orgRow.is_primary_seller) ||
        String(orgRow.gstin || "").toUpperCase() === "09HFHPB4839F1ZB" ||
        String(orgRow.name || "").toLowerCase().includes("himgiri");

      if (domain === "himgiribiller-ochre.vercel.app" && !isHimgiriOrg) {
        return json(
          { error: `"himgiribiller-ochre.vercel.app" is reserved exclusively for the Himgiri Store.` },
          400
        );
      }

      const { data: duplicate } = await adminClient
        .from("organizations")
        .select("id, name")
        .ilike("custom_domain", domain)
        .neq("id", orgId)
        .maybeSingle();

      if (duplicate?.id) {
        return json(
          { error: `Domain "${domain}" is already assigned to "${duplicate.name}".` },
          400
        );
      }

      const isPlatformVercel = domain === "himgiribiller-ochre.vercel.app" && isHimgiriOrg;
      const domainChanged = normalizeDomain(orgRow.custom_domain) !== domain;
      const shouldRotateToken = Boolean(body?.regenerateToken) || !orgRow.custom_domain_verification_token;
      const verificationToken = shouldRotateToken
        ? makeVerificationToken()
        : String(orgRow.custom_domain_verification_token);

      const dnsTarget = isPlatformVercel
        ? domain
        : normalizeDomain(body?.dnsTarget) ||
          normalizeDomain(orgRow.custom_domain_dns_target) ||
          (isApexDomain(domain) ? DEFAULT_A_TARGET : DEFAULT_CNAME_TARGET);

      const nowIso = new Date().toISOString();
      const { data: updated, error: updErr } = await adminClient
        .from("organizations")
        .update({
          custom_domain: domain,
          custom_domain_verification_token: verificationToken,
          custom_domain_dns_target: dnsTarget,
          custom_domain_status: isPlatformVercel
            ? "verified"
            : domainChanged || shouldRotateToken
              ? "pending_verification"
              : orgRow.custom_domain_status || "pending_verification",
          custom_domain_verified_at: isPlatformVercel
            ? nowIso
            : domainChanged || shouldRotateToken
              ? null
              : orgRow.custom_domain_verified_at,
          custom_domain_last_error: "",
          updated_at: nowIso,
        })
        .eq("id", orgId)
        .select("*")
        .single();

      if (updErr) return json({ error: updErr.message }, 400);

      const vercelSync = await syncVercelProjectDomain("POST", domain);
      return json({ ok: true, org: updated, vercelSync });
    }

    if (action === "verify") {
      const domain = normalizeDomain(body?.customDomain || orgRow.custom_domain);
      if (!isValidDomain(domain)) {
        return json({ error: "No valid custom domain configured to verify." }, 400);
      }

      const isHimgiriOrg =
        Boolean(orgRow.is_primary_seller) ||
        String(orgRow.gstin || "").toUpperCase() === "09HFHPB4839F1ZB" ||
        String(orgRow.name || "").toLowerCase().includes("himgiri");

      if (domain === "himgiribiller-ochre.vercel.app" && isHimgiriOrg) {
        const nowIso = new Date().toISOString();
        const { data: updated, error: updErr } = await adminClient
          .from("organizations")
          .update({
            custom_domain: domain,
            custom_domain_dns_target: domain,
            custom_domain_status: "verified",
            custom_domain_verified_at: nowIso,
            custom_domain_last_checked_at: nowIso,
            custom_domain_last_error: "",
            updated_at: nowIso,
          })
          .eq("id", orgId)
          .select("*")
          .single();
        if (updErr) return json({ error: updErr.message }, 400);
        return json({
          ok: true,
          verified: true,
          status: "verified",
          message: `Platform-managed host "${domain}" is verified for Himgiri Store.`,
          org: updated,
          checks: { routing: { matched: true, observed: [domain] }, txt: { matched: true, observed: ["platform-managed"] } },
        });
      }

      const tokenVal =
        String(orgRow.custom_domain_verification_token || "").trim() || makeVerificationToken();
      const apex = isApexDomain(domain);
      const routingType = apex ? "A" : "CNAME";
      const expectedTarget =
        normalizeDomain(body?.dnsTarget) ||
        normalizeDomain(orgRow.custom_domain_dns_target) ||
        (apex ? DEFAULT_A_TARGET : DEFAULT_CNAME_TARGET);
      const subLabel = extractSubdomainLabel(domain);
      const rootDomain = extractRootDomain(domain);
      const txtHostFull = `_biller-verify.${domain}`;
      const txtRootSubFull = `_biller-verify.${rootDomain}`;
      const expectedTxt = `biller-domain-verify=${tokenVal}`;

      // Attach domain to Vercel first so custom domain requests don't return 404 DEPLOYMENT_NOT_FOUND
      const vercelSync = await syncVercelProjectDomain("POST", domain);

      const [txtSubVals, txtDomainVals, txtRootVerifyVals, cnameVals, aVals, initialProbe] = await Promise.all([
        queryDohRecords(txtHostFull, "TXT"),
        queryDohRecords(domain, "TXT"),
        txtRootSubFull !== txtHostFull
          ? queryDohRecords(txtRootSubFull, "TXT")
          : Promise.resolve([] as string[]),
        apex ? Promise.resolve([] as string[]) : queryDohRecords(domain, "CNAME"),
        queryDohRecords(domain, "A"),
        probeLiveDeploymentHttps(domain),
      ]);

      let liveProbe = initialProbe;
      if (vercelSync.attached && liveProbe.isDeploymentNotFound) {
        await new Promise((r) => setTimeout(r, 1500));
        liveProbe = await probeLiveDeploymentHttps(domain);
      }

      const observedTxt = Array.from(
        new Set([...txtSubVals, ...txtDomainVals, ...txtRootVerifyVals])
      );
      const txtMatched =
        observedTxt.some((val) => val.includes(expectedTxt)) ||
        Boolean(vercelSync.verifiedByVercel && vercelSync.attached && liveProbe.reachable);

      const isCloudflareProxied = aVals.some(isCloudflareProxyIp);
      const observedRouting = apex
        ? aVals
        : cnameVals.length > 0
          ? cnameVals
          : aVals;

      const directDnsMatched = apex
        ? aVals.some((ip) => ip === expectedTarget || isVercelIp(ip))
        : cnameVals.some(
            (val) =>
              val === expectedTarget ||
              val === DEFAULT_CNAME_TARGET ||
              val.endsWith(".vercel-dns.com") ||
              /\.vercel-dns-\d+\.com$/i.test(val) ||
              val === "himgiribiller-ochre.vercel.app"
          ) || aVals.some(isVercelIp);

      const proxiedToVercelMatched = Boolean(
        vercelSync.attached &&
          ((vercelSync.misconfigured === false && vercelSync.configuredBy) ||
            (isCloudflareProxied && liveProbe.reachable))
      );

      const routingMatched = directDnsMatched || proxiedToVercelMatched;

      const verified = txtMatched && routingMatched;
      const nowIso = new Date().toISOString();

      const failureReasons: string[] = [];
      if (!routingMatched) {
        if (isCloudflareProxied) {
          failureReasons.push(
            `Cloudflare Proxy (Orange Cloud) detected on "${domain}" (IPs: ${observedRouting.join(", ")})${
              liveProbe.isDeploymentNotFound
                ? " and Vercel returned 404 DEPLOYMENT_NOT_FOUND — ensure the domain is added in Vercel Project Domains"
                : liveProbe.reachable
                  ? ""
                  : " — set Cloudflare Proxy Status on this CNAME to DNS Only (Grey Cloud) or ensure Full (Strict) SSL forwards to Vercel"
            }.`
          );
        } else {
          failureReasons.push(
            `${routingType} record on "${domain}" did not resolve to ${expectedTarget} (observed: ${
              observedRouting.length ? observedRouting.join(", ") : "none"
            }).`
          );
        }
      }
      if (!txtMatched) {
        failureReasons.push(
          `TXT ownership record "${expectedTxt}" not found on "${txtHostFull}" (observed: ${
            observedTxt.length ? observedTxt.join(", ") : "none"
          }).`
        );
      }

      const nextStatus = verified ? "verified" : "failed";
      const lastError = failureReasons.join(" ");

      const { data: updated, error: updErr } = await adminClient
        .from("organizations")
        .update({
          custom_domain: domain,
          custom_domain_verification_token: tokenVal,
          custom_domain_dns_target: expectedTarget,
          custom_domain_status: nextStatus,
          custom_domain_verified_at: verified ? nowIso : null,
          custom_domain_last_error: lastError,
          custom_domain_last_checked_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", orgId)
        .select("*")
        .single();

      if (updErr) return json({ error: updErr.message }, 400);

      return json({
        ok: true,
        verified,
        status: nextStatus,
        org: updated,
        vercelSync,
        cloudflareProxied: isCloudflareProxied,
        liveReachable: liveProbe.reachable,
        checks: {
          routing: {
            type: routingType,
            host: subLabel,
            expected: expectedTarget,
            observed: observedRouting,
            matched: routingMatched,
            cloudflareProxied: isCloudflareProxied,
          },
          txt: {
            type: "TXT",
            host: apex ? "_biller-verify" : `_biller-verify.${subLabel}`,
            expected: expectedTxt,
            observed: observedTxt,
            matched: txtMatched,
          },
        },
        message: verified
          ? vercelSync.attached
            ? vercelSync.verifiedByVercel
              ? `Domain "${domain}" is verified${isCloudflareProxied ? " (via Cloudflare Proxy)" : ""} and active on Vercel.`
              : `DNS records verified, but Vercel requires domain ownership verification (_vercel TXT) before serving HTTPS traffic.`
            : `DNS verified for "${domain}". Next: ensure "${domain}" is added in Vercel Project -> Settings -> Domains.`
          : lastError,
      });
    }

    if (action === "disconnect") {
      const prevDomain = normalizeDomain(orgRow.custom_domain);
      const { data: updated, error: updErr } = await adminClient
        .from("organizations")
        .update({
          custom_domain: "",
          custom_domain_status: "unconfigured",
          custom_domain_verified_at: null,
          custom_domain_last_error: "",
          custom_domain_last_checked_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", orgId)
        .select("*")
        .single();

      if (updErr) return json({ error: updErr.message }, 400);
      if (prevDomain) {
        await syncVercelProjectDomain("DELETE", prevDomain);
      }
      return json({ ok: true, org: updated });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("verify-store-domain error:", err);
    return json({ error: err instanceof Error ? err.message : "Internal server error" }, 500);
  }
});
