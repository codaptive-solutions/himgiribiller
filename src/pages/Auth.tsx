import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { BrandLogo } from "@/components/common/BrandLogo";
import CredSmartLogo from "@/assets/credsmart-logo.jpg";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createPlatformDefaultBrandingPreset,
  getBrandInitials,
  isHimgiriOrganization,
  PLATFORM_METADATA,
  writeActiveBrandSnapshot,
} from "@/config/brand";
import {
  clearPortalStorePreference,
  detectPortalHostMode,
  resolvePublicStoreBranding,
  setPortalStorePreference,
  slugifyBrandSlug,
  type PublicStoreBrandingPayload,
} from "@/utils/storeBrandUrl";
import { toast } from "sonner";
import { ArrowRight, Building2, CheckCircle2, Globe, KeyRound, Loader2, ShieldCheck, Sparkles } from "lucide-react";

interface AuthProps {
  brandSlug?: string;
}

export default function Auth({ brandSlug: propBrandSlug }: AuthProps) {
  const { brandSlug: paramBrandSlug } = useParams<{ brandSlug?: string }>();
  const location = useLocation();
  const { user, signIn, signUpWithInviteKey, isConfigured } = useAuth();
  const [loading, setLoading] = useState(false);

  const portalMode = detectPortalHostMode({
    pathname: location.pathname,
    search: location.search,
  });
  const effectiveSlug = slugifyBrandSlug(propBrandSlug || paramBrandSlug || portalMode.slug);
  const effectiveDomain = portalMode.domain;
  const isStorePortalUrl = Boolean(effectiveSlug || effectiveDomain);

  const [portalStore, setPortalStore] = useState<PublicStoreBrandingPayload | null>(null);
  const [portalNotFound, setPortalNotFound] = useState(false);
  const [resolvingPortal, setResolvingPortal] = useState<boolean>(isStorePortalUrl);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [regName, setRegName] = useState("");
  const [regCompany, setRegCompany] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regGstin, setRegGstin] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [inviteKey, setInviteKey] = useState("");

  useEffect(() => {
    let active = true;
    if (!effectiveSlug && !effectiveDomain) {
      setPortalStore(null);
      setPortalNotFound(false);
      setResolvingPortal(false);
      clearPortalStorePreference();
      return;
    }

    setResolvingPortal(true);
    resolvePublicStoreBranding({
      slug: effectiveSlug || undefined,
      domain: effectiveDomain || undefined,
    })
      .then((resolved) => {
        if (!active) return;
        if (resolved) {
          setPortalStore(resolved);
          setPortalNotFound(false);
          setPortalStorePreference(resolved.org_id, resolved.brand_slug);
          writeActiveBrandSnapshot(resolved.branding, resolved.org_id);
          window.dispatchEvent(new CustomEvent("himgiri_portal_changed", { detail: resolved }));
        } else {
          setPortalStore(null);
          setPortalNotFound(true);
        }
      })
      .finally(() => {
        if (active) setResolvingPortal(false);
      });

    return () => {
      active = false;
    };
  }, [effectiveSlug, effectiveDomain]);

  if (user && !effectiveSlug) {
    return <Navigate to="/" replace />;
  }

  // Never flash Himgiri or stale localStorage snapshot while resolving a store domain or /s/:slug
  if (isStorePortalUrl && resolvingPortal) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
          <p className="text-xs font-medium text-muted-foreground">
            {effectiveDomain
              ? `Loading ${effectiveDomain} store portal...`
              : "Loading store portal..."}
          </p>
        </div>
      </div>
    );
  }

  // Unmapped external custom domain: show neutral Domain Not Linked screen (never fallback to Himgiri)
  if (portalNotFound && effectiveDomain && !effectiveSlug) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-md shadow-elevation-2">
          <CardHeader className="text-center space-y-2">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-muted flex items-center justify-center text-muted-foreground">
              <Globe className="w-6 h-6" />
            </div>
            <CardTitle className="text-lg font-black">Custom Domain Not Linked</CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              The domain <span className="font-mono font-semibold text-foreground">{effectiveDomain}</span>{" "}
              is not connected to an active store on {PLATFORM_METADATA.appName} yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5">
            <Button asChild className="w-full gap-1.5">
              <a href={`https://${PLATFORM_METADATA.domain}/request-access`}>
                Request Store Access on {PLATFORM_METADATA.domain}
                <ArrowRight className="w-4 h-4" />
              </a>
            </Button>
            <Button variant="outline" asChild className="w-full">
              <a href={`https://${PLATFORM_METADATA.domain}/auth`}>
                Sign In to Platform Admin
              </a>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const platformBrand = createPlatformDefaultBrandingPreset();
  const activeBrand = portalStore?.branding || platformBrand;
  const isHimgiriPortal = Boolean(
    portalStore &&
      (isHimgiriOrganization({ name: portalStore.name, gstin: portalStore.gstin }) ||
        portalMode.isHimgiriVercelHost)
  );
  const brandName =
    activeBrand.store_name?.trim() || portalStore?.name || PLATFORM_METADATA.appName;
  const brandLegalLine = portalStore
    ? [portalStore.legal_name || portalStore.name, portalStore.gstin ? `GSTIN ${portalStore.gstin}` : ""]
        .filter(Boolean)
        .join(" • ")
    : `${PLATFORM_METADATA.legalName} • ${PLATFORM_METADATA.domain}`;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (portalStore) {
      setPortalStorePreference(portalStore.org_id, portalStore.brand_slug);
    }
    setLoading(true);
    const { error } = await signIn(email, password);
    setLoading(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(`Welcome back to ${brandName}`);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (portalStore) {
      setPortalStorePreference(portalStore.org_id, portalStore.brand_slug);
    }
    setLoading(true);
    const { error } = await signUpWithInviteKey({
      email: regEmail,
      password: regPassword,
      full_name: regName,
      phone: regPhone,
      company_name: regCompany,
      gstin: regGstin,
      invite_key: inviteKey,
    });
    setLoading(false);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(`B2B Partner account created & connected to ${brandName}!`);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          {!portalStore && !portalMode.isCustomDomainHost ? (
            <div className="flex flex-col items-center gap-2">
              <div className="rounded-2xl border border-border/60 bg-white px-5 py-2.5 shadow-elevation-1">
                <img
                  src={CredSmartLogo}
                  alt={PLATFORM_METADATA.appName}
                  className="h-12 sm:h-14 w-auto object-contain"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-base font-black tracking-tight text-foreground">
                  {PLATFORM_METADATA.appName}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary border border-primary/25">
                  by CredAlert
                </span>
              </div>
            </div>
          ) : (
            <BrandLogo
              size="lg"
              customName={brandName}
              customLogoUrl={activeBrand.logo_url ?? ""}
              customTagline={activeBrand.tagline}
              badgeText={activeBrand.badge_text ?? "GST & Network"}
              showBadge={activeBrand.show_badge ?? true}
              showTagline={activeBrand.show_tagline ?? true}
              useMonogramOnly={activeBrand.use_monogram_when_no_logo}
              monogramText={activeBrand.monogram || getBrandInitials(brandName)}
            />
          )}
          {brandLegalLine && (
            <p className="text-xs text-muted-foreground max-w-sm">
              {brandLegalLine}
            </p>
          )}
          {portalStore?.custom_domain && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                portalStore.custom_domain_status === "verified"
                  ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
                  : "bg-muted text-muted-foreground border-border"
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              {portalStore.custom_domain}
              {portalStore.custom_domain_status === "verified" ? " (Verified)" : ""}
            </span>
          )}
        </div>

        {portalNotFound && effectiveSlug && (
          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
            No custom store portal matched <span className="font-mono font-bold">/s/{effectiveSlug}</span>. You can still sign in below.
          </div>
        )}

        {!isConfigured && (
          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
            Service connection is not configured yet. Please contact your administrator.
          </div>
        )}

        <Card className="shadow-elevation-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              {activeBrand.auth_heading?.trim() || `${brandName} Access`}
            </CardTitle>
            <CardDescription>
              {activeBrand.auth_subheading?.trim() ||
                (isHimgiriPortal
                  ? "Sign in with your account or register as a B2B Partner using an Invite Key."
                  : `Sign in to access your ${brandName} workspace.`)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isHimgiriPortal ? (
              <Tabs defaultValue="login">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="login">Sign In</TabsTrigger>
                  <TabsTrigger value="register">B2B Invite Signup</TabsTrigger>
                </TabsList>

                <TabsContent value="login">
                  <form onSubmit={handleLogin} className="space-y-3.5 pt-2">
                    <div className="space-y-1">
                      <Label>Email</Label>
                      <Input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Enter your email"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Password</Label>
                      <Input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>
                      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                      Sign In
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="register">
                  <form onSubmit={handleRegister} className="space-y-3 pt-2">
                    <div className="space-y-1">
                      <Label className="flex items-center gap-1">
                        <KeyRound className="w-3.5 h-3.5 text-primary" />
                        Admin Invite Key *
                      </Label>
                      <Input
                        required
                        value={inviteKey}
                        onChange={(e) => setInviteKey(e.target.value)}
                        placeholder="Enter admin invite key"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <Label>Full Name *</Label>
                        <Input required value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Your full name" />
                      </div>
                      <div className="space-y-1">
                        <Label>Phone *</Label>
                        <Input required value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="10-digit mobile number" />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <Label>Company Name *</Label>
                        <Input required value={regCompany} onChange={(e) => setRegCompany(e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <Label>GSTIN</Label>
                        <Input value={regGstin} onChange={(e) => setRegGstin(e.target.value.toUpperCase())} />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label>Email *</Label>
                      <Input type="email" required value={regEmail} onChange={(e) => setRegEmail(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label>Password *</Label>
                      <Input type="password" required minLength={6} value={regPassword} onChange={(e) => setRegPassword(e.target.value)} />
                    </div>
                    <Button type="submit" className="w-full" disabled={loading}>
                      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                      Create B2B Partner Account
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            ) : (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div className="space-y-1">
                  <Label>Email</Label>
                  <Input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter your email"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Password</Label>
                  <Input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Sign In
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        {!portalStore && !portalMode.isCustomDomainHost && (
          <Card className="border-primary/25 bg-gradient-to-br from-primary/[0.04] via-background to-orange-500/[0.04] shadow-sm">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5 text-left">
                  <div className="text-sm font-black flex items-center gap-1.5 text-foreground">
                    <Sparkles className="w-4 h-4 text-primary shrink-0" />
                    Get Your Store on CredSmart by CredAlert
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Launch an isolated POS &amp; Invoicing portal with your own branding &amp; custom domain (Tool Owner approval).
                  </p>
                </div>
                <Button size="sm" asChild className="shrink-0 gap-1.5">
                  <Link to="/request-access">
                    Request Store Access
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Custom domain (billing.yourshop.com)
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Zero-bleed store branding &amp; theme
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  GST invoices, E-Way Bill &amp; GSTR
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  Bulk Excel &amp; lossless PDF tools
                </span>
              </div>
              <div className="pt-1 border-t border-border/60 flex items-center justify-between text-[10px] text-muted-foreground">
                <span>Powered by {PLATFORM_METADATA.legalName}</span>
                <a
                  href={PLATFORM_METADATA.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-primary hover:underline"
                >
                  credsmart.online
                </a>
              </div>
            </CardContent>
          </Card>
        )}

        {portalStore && !portalStore.branding.is_custom_scratch && !isHimgiriPortal && (
          <div className="text-center text-[11px] text-muted-foreground">
            Powered by{" "}
            <a
              href={PLATFORM_METADATA.portalUrl}
              className="font-semibold text-foreground hover:text-primary underline-offset-2 hover:underline"
            >
              {PLATFORM_METADATA.legalName}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
