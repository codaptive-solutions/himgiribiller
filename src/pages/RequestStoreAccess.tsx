import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import CredSmartLogo from "@/assets/credsmart-logo.jpg";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { createPlatformDefaultBrandingPreset, PLATFORM_METADATA } from "@/config/brand";
import { accessRequestsService, type StoreAccessRequest } from "@/services/accessRequestsService";
import { detectPortalHostMode, normalizeCustomDomain, slugifyBrandSlug } from "@/utils/storeBrandUrl";
import { toast } from "sonner";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

export default function RequestStoreAccess() {
  const _platformBrand = createPlatformDefaultBrandingPreset();
  const portalMode = detectPortalHostMode();
  if (portalMode.isCustomDomainHost) {
    return <Navigate to="/" replace />;
  }

  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [gstin, setGstin] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("Uttar Pradesh");
  const [stateCode, setStateCode] = useState("09");
  const [address, setAddress] = useState("");
  const [desiredSlug, setDesiredSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [desiredDomain, setDesiredDomain] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<StoreAccessRequest | null>(null);

  const handleBusinessNameChange = (val: string) => {
    setBusinessName(val);
    if (!slugTouched) {
      setDesiredSlug(slugifyBrandSlug(val));
    }
  };

  const handleGstinChange = (val: string) => {
    const clean = val.toUpperCase();
    setGstin(clean);
    if (/^\d{2}/.test(clean)) {
      setStateCode(clean.slice(0, 2));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await accessRequestsService.submitRequest({
        ownerName,
        ownerEmail,
        ownerPhone,
        businessName,
        businessType,
        gstin,
        city,
        state: stateName,
        stateCode,
        address,
        desiredSlug,
        desiredDomain,
        notes,
      });
      setSubmittedRequest(created);
      toast.success("Store access request submitted for Tool Owner approval.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit access request.");
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setSubmittedRequest(null);
    setOwnerName("");
    setOwnerEmail("");
    setOwnerPhone("");
    setBusinessName("");
    setBusinessType("");
    setGstin("");
    setCity("");
    setAddress("");
    setDesiredSlug("");
    setSlugTouched(false);
    setDesiredDomain("");
    setNotes("");
  };

  const previewSlug = slugifyBrandSlug(desiredSlug || businessName) || "your-store";
  const previewDomain = normalizeCustomDomain(desiredDomain).replace(/^www\./, "");

  return (
    <div className="min-h-screen bg-background py-8 px-4 flex flex-col items-center">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col items-start gap-1.5">
            <div className="flex items-center gap-3">
              <div className="rounded-xl border border-border/60 bg-white px-3 py-1.5 shadow-sm">
                <img
                  src={CredSmartLogo}
                  alt={PLATFORM_METADATA.appName}
                  className="h-9 sm:h-11 w-auto object-contain"
                />
              </div>
              <div>
                <p className="text-sm font-black text-foreground">{PLATFORM_METADATA.appName}</p>
                <p className="text-[11px] text-muted-foreground">{_platformBrand.tagline}</p>
              </div>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Official Store Onboarding Portal •{" "}
              <span className="font-mono font-medium text-foreground">{PLATFORM_METADATA.domain}</span>
            </span>
          </div>

          <Button variant="outline" size="sm" asChild className="gap-1.5 w-fit">
            <Link to="/auth">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Sign In
            </Link>
          </Button>
        </div>

        {!submittedRequest && (
          <Card className="border-primary/25 bg-gradient-to-r from-primary/[0.05] via-background to-orange-500/[0.05]">
            <CardContent className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-black text-foreground flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-primary" />
                  Why Launch Your Store on {PLATFORM_METADATA.legalName}?
                </p>
                <a
                  href={PLATFORM_METADATA.websiteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  credsmart.online
                </a>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-muted-foreground">
                <div className="rounded-lg border border-border/60 bg-background/80 p-2.5">
                  <p className="font-bold text-foreground">100% Own Store Brand</p>
                  <p>Connect your domain (billing.yourshop.com) with zero third-party brand bleed.</p>
                </div>
                <div className="rounded-lg border border-border/60 bg-background/80 p-2.5">
                  <p className="font-bold text-foreground">GST, E-Way &amp; Bulk Tools</p>
                  <p>Tax invoices, GSTR reports, NIC JSON, plus fast Excel &amp; PDF import/export.</p>
                </div>
                <div className="rounded-lg border border-border/60 bg-background/80 p-2.5">
                  <p className="font-bold text-foreground">Tool Owner Approved</p>
                  <p>Dedicated Store Owner login &amp; verified DNS onboarding support.</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {submittedRequest ? (
          <Card className="shadow-elevation-2 border-emerald-500/30">
            <CardHeader className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-lg font-black">
                    Store Access Request Submitted
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Pending review and approval by the {PLATFORM_METADATA.name} Tool Owner.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="rounded-xl border border-border bg-muted/20 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] text-muted-foreground">Business / Store Name</p>
                  <p className="font-bold text-foreground">{submittedRequest.businessName}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Applicant Email</p>
                  <p className="font-mono font-medium text-foreground">{submittedRequest.ownerEmail}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Preferred Portal URL</p>
                  <p className="font-mono text-foreground">
                    https://{PLATFORM_METADATA.domain}/s/{submittedRequest.desiredSlug || "store"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">Status</p>
                  <Badge variant="outline" className="bg-amber-500/10 text-amber-700 border-amber-500/30 gap-1">
                    <Clock className="w-3 h-3" />
                    Pending Tool Owner Approval
                  </Badge>
                </div>
                {submittedRequest.desiredDomain && (
                  <div className="sm:col-span-2">
                    <p className="text-[11px] text-muted-foreground">Requested Custom Domain</p>
                    <p className="font-mono font-semibold text-primary">{submittedRequest.desiredDomain}</p>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border/70 bg-background p-4 space-y-2">
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  What happens next?
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-muted-foreground leading-relaxed">
                  <li>
                    Our Tool Owner reviews your shop details in the{" "}
                    <span className="font-mono text-foreground">{PLATFORM_METADATA.domain}</span> Admin Console.
                  </li>
                  <li>
                    Upon approval, your isolated store workspace and Store Owner login are provisioned.
                  </li>
                  <li>
                    Opening your custom domain (or <span className="font-mono">/s/{submittedRequest.desiredSlug}</span>) will load strictly your custom store branding.
                  </li>
                </ol>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button asChild>
                  <Link to="/auth">Return to Sign In</Link>
                </Button>
                <Button variant="outline" onClick={resetForm}>
                  Submit Another Request
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="shadow-elevation-2">
            <CardHeader className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-lg font-black flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-primary" />
                  Request Store / Business Access
                </CardTitle>
                <Badge variant="outline" className="text-[11px] gap-1 bg-primary/10 text-primary border-primary/25">
                  <Sparkles className="w-3 h-3" />
                  Tool Owner Approval
                </Badge>
              </div>
              <CardDescription className="text-xs leading-relaxed">
                Apply to launch your own GST invoicing &amp; inventory portal on{" "}
                <span className="font-semibold text-foreground">{PLATFORM_METADATA.appName}</span>{" "}
                with custom branding and optional custom domain routing.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="req-owner-name">Owner Full Name *</Label>
                    <Input
                      id="req-owner-name"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="e.g. Rajesh Verma"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="req-owner-email">Owner Email *</Label>
                    <Input
                      id="req-owner-email"
                      type="email"
                      required
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      placeholder="e.g. rajesh@yourshop.com"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="req-business-name">Shop / Store / Business Name *</Label>
                    <Input
                      id="req-business-name"
                      required
                      value={businessName}
                      onChange={(e) => handleBusinessNameChange(e.target.value)}
                      placeholder="e.g. Ganesh Hardware & Tools"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="req-owner-phone">Phone / WhatsApp</Label>
                    <Input
                      id="req-owner-phone"
                      value={ownerPhone}
                      onChange={(e) => setOwnerPhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="req-business-type">Business Category</Label>
                    <Input
                      id="req-business-type"
                      value={businessType}
                      onChange={(e) => setBusinessType(e.target.value)}
                      placeholder="e.g. Wholesale Hardware, Traders"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="req-gstin">GSTIN (Optional)</Label>
                    <Input
                      id="req-gstin"
                      value={gstin}
                      onChange={(e) => handleGstinChange(e.target.value)}
                      placeholder="15-character GSTIN"
                      maxLength={15}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="req-city">City</Label>
                    <Input
                      id="req-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g. Jaipur"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="req-state">State</Label>
                    <Input
                      id="req-state"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      placeholder="e.g. Rajasthan"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="req-state-code">State Code</Label>
                    <Input
                      id="req-state-code"
                      value={stateCode}
                      onChange={(e) => setStateCode(e.target.value)}
                      placeholder="e.g. 08"
                      maxLength={2}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="req-address">Shop / Office Address</Label>
                  <Input
                    id="req-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, Market, PIN Code"
                  />
                </div>

                <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                    <Globe className="w-4 h-4 text-primary" />
                    Branded Store Portal &amp; Custom Domain
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="req-slug" className="text-xs">Preferred Portal Slug</Label>
                      <Input
                        id="req-slug"
                        value={desiredSlug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setDesiredSlug(e.target.value);
                        }}
                        placeholder="e.g. ganesh-hardware"
                      />
                      <p className="text-[10px] font-mono text-muted-foreground truncate">
                        https://{PLATFORM_METADATA.domain}/s/{previewSlug}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="req-domain" className="text-xs">Custom Domain (Optional)</Label>
                      <Input
                        id="req-domain"
                        value={desiredDomain}
                        onChange={(e) => setDesiredDomain(e.target.value)}
                        placeholder="e.g. billing.yourshop.com"
                      />
                      <p className="text-[10px] text-muted-foreground">
                        {previewDomain
                          ? `Shows your store's custom branding on ${previewDomain} once DNS verified.`
                          : "We generate CNAME/A & TXT verification records after approval."}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="req-notes">Additional Notes (Optional)</Label>
                  <Textarea
                    id="req-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Mention expected staff count, branding preferences, or domain setup help needed..."
                  />
                </div>

                <Button type="submit" className="w-full gap-2" disabled={submitting}>
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                  Submit Request for Tool Owner Approval
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <div className="text-center text-[11px] text-muted-foreground pt-2">
          Powered by{" "}
          <a
            href={PLATFORM_METADATA.websiteUrl}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-foreground hover:text-primary hover:underline"
          >
            {PLATFORM_METADATA.legalName}
          </a>{" "}
          • Admin Portal at{" "}
          <span className="font-mono">{PLATFORM_METADATA.domain}</span>
        </div>
      </div>
    </div>
  );
}
