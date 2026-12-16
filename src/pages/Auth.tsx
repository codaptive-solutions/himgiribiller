import { useEffect, useState } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getBrandInitials,
  readActiveBrandSnapshot,
  STORE_METADATA,
  writeActiveBrandSnapshot,
} from "@/config/brand";
import {
  extractStoreTargetFromLocation,
  resolvePublicStoreBranding,
  setPortalStorePreference,
  slugifyBrandSlug,
  type PublicStoreBrandingPayload,
} from "@/utils/storeBrandUrl";
import { toast } from "sonner";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";

interface AuthProps {
  brandSlug?: string;
}

export default function Auth({ brandSlug: propBrandSlug }: AuthProps) {
  const { brandSlug: paramBrandSlug } = useParams<{ brandSlug?: string }>();
  const location = useLocation();
  const { user, signIn, signUpWithInviteKey, isConfigured } = useAuth();
  const [loading, setLoading] = useState(false);

  const [portalStore, setPortalStore] = useState<PublicStoreBrandingPayload | null>(null);
  const [portalNotFound, setPortalNotFound] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [regName, setRegName] = useState("");
  const [regCompany, setRegCompany] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regGstin, setRegGstin] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [inviteKey, setInviteKey] = useState("");

  const urlTarget = extractStoreTargetFromLocation({
    pathname: location.pathname,
    search: location.search,
  });
  const effectiveSlug = slugifyBrandSlug(propBrandSlug || paramBrandSlug || urlTarget.slug);
  const effectiveDomain = urlTarget.domain;

  useEffect(() => {
    let active = true;
    if (!effectiveSlug && !effectiveDomain) {
      setPortalStore(null);
      setPortalNotFound(false);
      return;
    }

    resolvePublicStoreBranding({
      slug: effectiveSlug || undefined,
      domain: effectiveDomain || undefined,
    }).then((resolved) => {
      if (!active) return;
      if (resolved) {
        setPortalStore(resolved);
        setPortalNotFound(false);
        setPortalStorePreference(resolved.org_id, resolved.brand_slug);
        writeActiveBrandSnapshot(resolved.branding, resolved.org_id);
        window.dispatchEvent(new CustomEvent("himgiri_portal_changed", { detail: resolved }));
      } else {
        setPortalStore(null);
        setPortalNotFound(Boolean(effectiveSlug));
      }
    });

    return () => {
      active = false;
    };
  }, [effectiveSlug, effectiveDomain]);

  const fallbackSnapshot = readActiveBrandSnapshot();
  const activeBrand = portalStore?.branding || fallbackSnapshot;
  const brandName =
    activeBrand.store_name?.trim() || portalStore?.name || STORE_METADATA.appName;
  const brandLegalLine = portalStore
    ? [portalStore.legal_name || portalStore.name, portalStore.gstin ? `GSTIN ${portalStore.gstin}` : ""]
        .filter(Boolean)
        .join(" • ")
    : activeBrand.is_custom_scratch
    ? [activeBrand.legal_name, activeBrand.support_email || activeBrand.website]
        .filter(Boolean)
        .join(" • ")
    : `${activeBrand.legal_name || STORE_METADATA.legalName} • GSTIN ${STORE_METADATA.gstNumber}`;

  if (user && !effectiveSlug) {
    return <Navigate to="/" replace />;
  }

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
          {brandLegalLine && (
            <p className="text-xs text-muted-foreground max-w-sm">
              {brandLegalLine}
            </p>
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
                "Sign in with your account or register as a B2B Partner using an Invite Key."}
            </CardDescription>
          </CardHeader>
          <CardContent>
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
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
