import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_CNAME_TARGET = "cname.vercel-dns.com";
const DEFAULT_A_TARGET = "76.76.21.21";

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

async function syncVercelProjectDomain(
  method: "POST" | "DELETE",
  domain: string
): Promise<{ attempted: boolean; ok: boolean; reason?: string; detail?: string }> {
  const token = Deno.env.get("VERCEL_API_TOKEN") || "";
  const projectId = Deno.env.get("VERCEL_PROJECT_ID") || "";
  const teamId = Deno.env.get("VERCEL_TEAM_ID") || "";
  if (!token || !projectId) {
    return {
      attempted: false,
      ok: false,
      reason: "missing_vercel_secrets",
      detail: "Set VERCEL_API_TOKEN and VERCEL_PROJECT_ID in Supabase Edge Function secrets to auto-attach domains.",
    };
  }

  const teamParam = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const url =
    method === "POST"
      ? `https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/domains${teamParam}`
      : `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}${teamParam}`;

  try {
    const resp = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      ...(method === "POST" ? { body: JSON.stringify({ name: domain }) } : {}),
    });
    const body = await resp.json().catch(() => ({}));

    if (method === "POST" && !resp.ok) {
      // Check if domain is already attached to THIS project vs another project
      const checkResp = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}${teamParam}`,
        { headers: { Authorization: `Bearer ${token}` } }
      ).catch(() => null);
      if (checkResp?.ok) {
        return {
          attempted: true,
          ok: true,
          detail: "Attached to Vercel project.",
        };
      }
    }

    return {
      attempted: true,
      ok: resp.ok,
      detail: body?.error?.message || (resp.ok ? "Synced with Vercel project." : `HTTP ${resp.status}`),
    };
  } catch (err) {
    return {
      attempted: true,
      ok: false,
      detail: err instanceof Error ? err.message : "Vercel API error",
    };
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
      const txtHostFull = apex ? `_biller-verify.${domain}` : `_biller-verify.${domain}`;
      const expectedTxt = `biller-domain-verify=${tokenVal}`;

      const [txtSubVals, txtRootVals, cnameVals, aVals] = await Promise.all([
        queryDohRecords(txtHostFull, "TXT"),
        queryDohRecords(domain, "TXT"),
        apex ? Promise.resolve([] as string[]) : queryDohRecords(domain, "CNAME"),
        queryDohRecords(domain, "A"),
      ]);

      const observedTxt = Array.from(new Set([...txtSubVals, ...txtRootVals]));
      const txtMatched = observedTxt.some((val) => val.includes(expectedTxt));

      let routingMatched = false;
      const observedRouting = apex ? aVals : cnameVals.length > 0 ? cnameVals : aVals;

      if (apex) {
        routingMatched = aVals.includes(expectedTarget) || aVals.includes(DEFAULT_A_TARGET);
      } else {
        routingMatched =
          cnameVals.some(
            (val) =>
              val === expectedTarget ||
              val === DEFAULT_CNAME_TARGET ||
              val.endsWith(".vercel-dns.com")
          ) ||
          aVals.includes(DEFAULT_A_TARGET);
      }

      const verified = txtMatched && routingMatched;
      const nowIso = new Date().toISOString();

      const failureReasons: string[] = [];
      if (!routingMatched) {
        failureReasons.push(
          `${routingType} record on "${subLabel === "@" ? domain : domain}" did not resolve to ${expectedTarget} (observed: ${
            observedRouting.length ? observedRouting.join(", ") : "none"
          }).`
        );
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

      const vercelSync = verified
        ? await syncVercelProjectDomain("POST", domain)
        : { attempted: false, ok: false, detail: "Verify DNS first before attaching to Vercel." };

      return json({
        ok: true,
        verified,
        status: nextStatus,
        org: updated,
        vercelSync,
        checks: {
          routing: {
            type: routingType,
            host: subLabel,
            expected: expectedTarget,
            observed: observedRouting,
            matched: routingMatched,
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
          ? vercelSync.ok
            ? `Domain "${domain}" is verified and attached to Vercel.`
            : `DNS verified for "${domain}". Next: add "${domain}" in Vercel Project -> Settings -> Domains (or configure VERCEL_API_TOKEN & VERCEL_PROJECT_ID).`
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
