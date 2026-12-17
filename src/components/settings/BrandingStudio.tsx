import { useEffect, useRef, useState } from "react";
import {
  BRAND_FONT_OPTIONS,
  COLOR_SCHEMES,
  createBlankBrandingPreset,
  createDefaultBrandingPreset,
  createStoreDefaultBrandingPreset,
  getBrandInitials,
  isHimgiriOrganization,
  normalizeHexColor,
  STORE_METADATA,
  type BrandFontPreset,
  type BrandingSettingsValue,
} from "@/config/brand";
import {
  buildStorePortalUrl,
  normalizeCustomDomain,
  slugifyBrandSlug,
} from "@/utils/storeBrandUrl";
import type { OrgData } from "@/hooks/useOrganization";
import {
  INVOICE_ACCENT_PALETTES,
  useBrandingSettings,
  useInvoiceDesignSettings,
  useThemeSettings,
  useUpdateBrandingSettings,
  useUpdateThemeSettings,
  useUpdateWatermarkSettings,
  useWatermarkSettings,
} from "@/hooks/useStoreSettings";
import { BrandLogo } from "@/components/common/BrandLogo";
import { CustomDomainManager } from "@/components/settings/CustomDomainManager";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  Building2,
  Check,
  Copy,
  Eraser,
  ExternalLink,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  Paintbrush,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Stamp,
  Trash2,
} from "lucide-react";

interface BrandingStudioProps {
  orgId: string | null;
  org: OrgData | null;
  onUpdateOrganization: (id: string, patch: Partial<OrgData>) => Promise<OrgData | null>;
  onOpenInvoiceCustomizer: () => void;
}

function readFileAsOptimizedDataUrl(file: File, maxDim = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected file"));
    reader.onload = () => {
      const result = String(reader.result || "");
      if (file.type === "image/svg+xml" || result.length <= 120_000) {
        resolve(result);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/png", 0.9));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export function BrandingStudio({
  orgId,
  org,
  onUpdateOrganization,
  onOpenInvoiceCustomizer,
}: BrandingStudioProps) {
  const isHimgiri = Boolean(org && isHimgiriOrganization(org));
  const fallbackBranding = org ? createStoreDefaultBrandingPreset(org) : undefined;
  const defaultScheme = org && !isHimgiri ? "cobalt" : "himgiri";
  const { data: branding } = useBrandingSettings(orgId, fallbackBranding);
  const { data: theme } = useThemeSettings(orgId, defaultScheme);
  const { data: watermark } = useWatermarkSettings(orgId);
  const { data: invoiceDesign } = useInvoiceDesignSettings(orgId);

  const updateBranding = useUpdateBrandingSettings(orgId);
  const updateTheme = useUpdateThemeSettings(orgId);
  const updateWatermark = useUpdateWatermarkSettings(orgId);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const faviconInputRef = useRef<HTMLInputElement>(null);
  const hasUserEditedRef = useRef(false);
  const hydratedOrgRef = useRef<string | null | undefined>(orgId);

  if (hydratedOrgRef.current !== orgId) {
    hydratedOrgRef.current = orgId;
    hasUserEditedRef.current = false;
  }

  const markDirty = () => {
    hasUserEditedRef.current = true;
  };

  const [studioTab, setStudioTab] = useState<"identity" | "theme" | "business" | "screens">(
    "identity"
  );
  const [savingAll, setSavingAll] = useState(false);

  // Brand identity fields
  const [storeName, setStoreName] = useState("");
  const [tagline, setTagline] = useState("");
  const [badgeText, setBadgeText] = useState("");
  const [monogram, setMonogram] = useState("");
  const [brandSlug, setBrandSlug] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [faviconUrl, setFaviconUrl] = useState("");
  const [useMonogramOnly, setUseMonogramOnly] = useState(false);
  const [showBadge, setShowBadge] = useState(true);
  const [showTagline, setShowTagline] = useState(true);
  const [isCustomScratch, setIsCustomScratch] = useState(false);

  // Theme & watermark fields
  const [colorScheme, setColorScheme] = useState("himgiri");
  const [customPrimaryHex, setCustomPrimaryHex] = useState("#2563eb");
  const [radius, setRadius] = useState(0.5);
  const [fontFamily, setFontFamily] = useState<BrandFontPreset>("inter");
  const [wmEnabled, setWmEnabled] = useState(false);
  const [wmText, setWmText] = useState("");
  const [wmOpacity, setWmOpacity] = useState(0.06);

  // Screen & share copy fields
  const [documentTitle, setDocumentTitle] = useState("");
  const [authHeading, setAuthHeading] = useState("");
  const [authSubheading, setAuthSubheading] = useState("");
  const [website, setWebsite] = useState("");
  const [supportPhone, setSupportPhone] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [whatsappFooter, setWhatsappFooter] = useState("");

  // Business / Organization identity fields
  const [orgDisplayName, setOrgDisplayName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [gstin, setGstin] = useState("");
  const [pan, setPan] = useState("");
  const [orgPhone, setOrgPhone] = useState("");
  const [orgEmail, setOrgEmail] = useState("");
  const [invoicePrefix, setInvoicePrefix] = useState("INV");
  const [taxRate, setTaxRate] = useState("18");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [pincode, setPincode] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [upiId, setUpiId] = useState("");

  useEffect(() => {
    if (branding && !hasUserEditedRef.current) {
      setStoreName(branding.store_name || "");
      setTagline(branding.tagline || "");
      setBadgeText(branding.badge_text ?? "Biller");
      setMonogram(branding.monogram || getBrandInitials(branding.store_name));
      setLogoUrl(branding.logo_url || org?.logo_url || "");
      setFaviconUrl(branding.favicon_url || "");
      setUseMonogramOnly(Boolean(branding.use_monogram_when_no_logo));
      setShowBadge(branding.show_badge ?? true);
      setShowTagline(branding.show_tagline ?? true);
      setIsCustomScratch(Boolean(branding.is_custom_scratch));
      setDocumentTitle(branding.document_title || "");
      setAuthHeading(branding.auth_heading || "");
      setAuthSubheading(branding.auth_subheading || "");
      setWebsite(branding.website || "");
      setSupportPhone(branding.support_phone || "");
      setSupportEmail(branding.support_email || "");
      setWhatsappFooter(branding.whatsapp_footer || "");
    }
  }, [branding, org?.logo_url]);

  useEffect(() => {
    if (theme && !hasUserEditedRef.current) {
      setColorScheme(theme.color_scheme || "himgiri");
      if (theme.custom_primary_hex) setCustomPrimaryHex(theme.custom_primary_hex);
      setRadius(theme.radius ?? 0.5);
      setFontFamily(theme.font_family || "inter");
    }
  }, [theme]);

  useEffect(() => {
    if (watermark && !hasUserEditedRef.current) {
      setWmEnabled(watermark.enabled);
      setWmText(watermark.text || "");
      setWmOpacity(watermark.opacity ?? 0.06);
    }
  }, [watermark]);

  useEffect(() => {
    if (org && !hasUserEditedRef.current) {
      setOrgDisplayName(org.name || "");
      setLegalName(org.legal_name || "");
      setBusinessType(org.business_type || "");
      setGstin(org.gstin || "");
      setPan(org.pan || "");
      setOrgPhone(org.phone || "");
      setOrgEmail(org.email || "");
      setInvoicePrefix(org.invoice_prefix || "INV");
      setTaxRate(String(org.tax_rate ?? 18));
      setAddress(org.address || "");
      setCity(org.city || "");
      setStateName(org.state || "");
      setStateCode(org.state_code || "");
      setPincode(org.pincode || "");
      setBankName(org.bank_name || "");
      setAccountNumber(org.account_number || "");
      setIfsc(org.ifsc || "");
      setAccountHolder(org.account_holder || "");
      setUpiId(org.upi_id || "");
      setBrandSlug(org.brand_slug || "");
      setCustomDomain(org.custom_domain || "");
    }
  }, [org]);

  const applyBrandingState = (preset: BrandingSettingsValue) => {
    setStoreName(preset.store_name || "");
    setTagline(preset.tagline || "");
    setBadgeText(preset.badge_text || "");
    setMonogram(preset.monogram || "");
    setLogoUrl(preset.logo_url || "");
    setFaviconUrl(preset.favicon_url || "");
    setUseMonogramOnly(Boolean(preset.use_monogram_when_no_logo));
    setShowBadge(preset.show_badge ?? true);
    setShowTagline(preset.show_tagline ?? true);
    setIsCustomScratch(Boolean(preset.is_custom_scratch));
    setDocumentTitle(preset.document_title || "");
    setAuthHeading(preset.auth_heading || "");
    setAuthSubheading(preset.auth_subheading || "");
    setWebsite(preset.website || "");
    setSupportPhone(preset.support_phone || "");
    setSupportEmail(preset.support_email || "");
    setWhatsappFooter(preset.whatsapp_footer || "");
  };

  const handleStartFromScratch = () => {
    markDirty();
    const blank = createBlankBrandingPreset("");
    applyBrandingState(blank);
    setColorScheme("custom");
    setCustomPrimaryHex("#2563eb");
    setRadius(0.5);
    setFontFamily("inter");
    setWmEnabled(false);
    setWmText("");

    if (org?.name === STORE_METADATA.name || org?.legal_name === STORE_METADATA.legalName) {
      setOrgDisplayName("");
      setLegalName("");
      setBusinessType("");
      setGstin("");
      setPan("");
      setOrgPhone("");
      setOrgEmail("");
      setAddress("");
      setCity("");
      setPincode("");
    }
    toast.success("Blank white-label slate loaded. Build your brand from scratch and click Save All Branding.");
  };

  const handleResetToDefault = () => {
    markDirty();
    const def =
      org && !isHimgiri
        ? createStoreDefaultBrandingPreset(org)
        : createDefaultBrandingPreset();
    applyBrandingState(def);
    setColorScheme(defaultScheme);
    setRadius(0.5);
    setFontFamily("inter");
    setWmEnabled(false);
    setWmText((org?.name || STORE_METADATA.name).toUpperCase());
    setWmOpacity(0.06);
    if (!orgDisplayName) setOrgDisplayName(org?.name || STORE_METADATA.name);
    if (!legalName) setLegalName(org?.legal_name || STORE_METADATA.legalName);
    toast.info("Loaded default branding preset. Click Save All Branding to apply.");
  };

  const handleUploadImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: "logo" | "favicon"
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select a PNG, JPG, SVG, or WebP image file.");
      return;
    }
    try {
      const dataUrl = await readFileAsOptimizedDataUrl(file, target === "favicon" ? 192 : 512);
      if (target === "logo") {
        markDirty();
        setLogoUrl(dataUrl);
        setUseMonogramOnly(false);
        toast.success("Brand logo ready. Click Save All Branding to publish.");
      } else {
        markDirty();
        setFaviconUrl(dataUrl);
        toast.success("App icon / favicon ready. Click Save All Branding to publish.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load image");
    }
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanAppName = storeName.trim() || orgDisplayName.trim() || "Custom Store";
    const cleanMonogram = (monogram.trim() || getBrandInitials(cleanAppName)).toUpperCase();
    const cleanCustomHex = normalizeHexColor(customPrimaryHex) || "#2563eb";

    setSavingAll(true);
    try {
      const nextBranding: BrandingSettingsValue = {
        store_name: cleanAppName,
        legal_name: legalName.trim() || undefined,
        logo_url: logoUrl.trim() || undefined,
        favicon_url: faviconUrl.trim() || undefined,
        tagline: tagline.trim(),
        badge_text: badgeText.trim(),
        monogram: cleanMonogram,
        use_monogram_when_no_logo: useMonogramOnly,
        show_badge: showBadge,
        show_tagline: showTagline,
        document_title: documentTitle.trim() || `${cleanAppName} — GST Invoicing & Operations`,
        auth_heading: authHeading.trim() || `${cleanAppName} Sign In`,
        auth_subheading: authSubheading.trim(),
        support_phone: supportPhone.trim() || orgPhone.trim() || undefined,
        support_email: supportEmail.trim() || orgEmail.trim() || undefined,
        website: website.trim() || undefined,
        whatsapp_footer: whatsappFooter.trim() || undefined,
        is_custom_scratch: isCustomScratch,
      };

      await updateBranding.mutateAsync(nextBranding);
      await updateTheme.mutateAsync({
        color_scheme: colorScheme,
        custom_primary_hex: cleanCustomHex,
        radius,
        font_family: fontFamily,
      });
      await updateWatermark.mutateAsync({
        enabled: wmEnabled,
        text: wmText.trim(),
        opacity: wmOpacity,
      });

      if (orgId && (orgDisplayName.trim() || brandSlug.trim())) {
        await onUpdateOrganization(orgId, {
          ...(orgDisplayName.trim()
            ? {
                name: orgDisplayName.trim(),
                legal_name: legalName.trim() || orgDisplayName.trim(),
              }
            : {}),
          brand_slug: slugifyBrandSlug(brandSlug),
          business_type: businessType.trim(),
          gstin: gstin.trim().toUpperCase(),
          pan: pan.trim().toUpperCase(),
          phone: orgPhone.trim(),
          email: orgEmail.trim(),
          invoice_prefix: invoicePrefix.trim().toUpperCase() || "INV",
          tax_rate: Number(taxRate) || 18,
          address: address.trim(),
          city: city.trim(),
          state: stateName.trim(),
          state_code: stateCode.trim(),
          pincode: pincode.trim(),
          logo_url: logoUrl.trim(),
          bank_name: bankName.trim(),
          account_number: accountNumber.trim(),
          ifsc: ifsc.trim().toUpperCase(),
          account_holder: accountHolder.trim(),
          upi_id: upiId.trim(),
        });
      }

      hasUserEditedRef.current = false;
      toast.success("Whole branding updated across app, invoices & theme!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save branding");
    } finally {
      setSavingAll(false);
    }
  };

  const activeHex =
    (colorScheme === "custom" ? normalizeHexColor(customPrimaryHex) : null) ||
    COLOR_SCHEMES.find((c) => c.id === colorScheme)?.hex ||
    "#f97316";

  return (
    <Card className="border-primary/20 shadow-elevation-1">
      <CardHeader className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-black flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              White-Label Branding Studio (Edit From Scratch)
            </CardTitle>
            <CardDescription>
              Rebrand everything from scratch: app name, monogram/logo, favicon, custom theme colors,
              business GST/bank details, sign-in copy, and invoice branding.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleStartFromScratch}
              className="gap-1.5 text-xs"
            >
              <Eraser className="w-3.5 h-3.5 text-amber-600" />
              Start From Scratch
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleResetToDefault}
              className="gap-1.5 text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSaveAll()}
              disabled={savingAll}
              className="gap-1.5 text-xs font-bold"
            >
              {savingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save All Branding
            </Button>
          </div>
        </div>

        {/* Live Brand Preview Banner */}
        <div className="rounded-xl border border-border bg-muted/25 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
              Live Header &amp; App Identity Preview
            </p>
            <BrandLogo
              size="md"
              customName={storeName || "Your Brand Name"}
              customLogoUrl={logoUrl}
              customTagline={tagline}
              badgeText={badgeText}
              showBadge={showBadge}
              showTagline={showTagline}
              useMonogramOnly={useMonogramOnly}
              monogramText={monogram || getBrandInitials(storeName || "Brand")}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm"
              style={{
                backgroundColor: activeHex,
                borderRadius: `${radius}rem`,
              }}
            >
              <Check className="w-3.5 h-3.5" />
              Accent Button
            </span>
            <span className="text-[11px] font-mono text-muted-foreground px-2 py-1 rounded-md border border-border bg-background">
              {activeHex.toUpperCase()}
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSaveAll} onChangeCapture={markDirty} className="space-y-4">
          <Tabs
            value={studioTab}
            onValueChange={(v) => setStudioTab(v as typeof studioTab)}
          >
            <TabsList className="w-full justify-start overflow-x-auto no-scrollbar h-auto flex-nowrap sm:flex-wrap">
              <TabsTrigger value="identity" className="gap-1.5 shrink-0">
                <ImagePlus className="w-3.5 h-3.5" />
                1. Identity &amp; Logos
              </TabsTrigger>
              <TabsTrigger value="theme" className="gap-1.5 shrink-0">
                <Palette className="w-3.5 h-3.5" />
                2. Colors, Fonts &amp; Watermark
              </TabsTrigger>
              <TabsTrigger value="business" className="gap-1.5 shrink-0">
                <Building2 className="w-3.5 h-3.5" />
                3. Business, GST &amp; Bank
              </TabsTrigger>
              <TabsTrigger value="screens" className="gap-1.5 shrink-0">
                <Globe className="w-3.5 h-3.5" />
                4. Login, Title &amp; Print
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: BRAND IDENTITY & LOGOS */}
            <TabsContent value="identity" className="space-y-4 pt-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>App / Brand Name *</Label>
                  <Input
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="e.g. Apex Biller, Shree Traders ERP"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Header Badge Label</Label>
                  <Input
                    value={badgeText}
                    onChange={(e) => setBadgeText(e.target.value)}
                    placeholder="e.g. PRO, GST, Biller (blank = hidden)"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Monogram Initials (2 chars)</Label>
                  <Input
                    maxLength={2}
                    value={monogram}
                    onChange={(e) => setMonogram(e.target.value.toUpperCase())}
                    placeholder="e.g. AB"
                    className="font-mono uppercase"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                  <Label>Motto / Tagline</Label>
                  <Input
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="Your custom slogan or business subtitle"
                  />
                </div>
              </div>

              {/* Store Custom Brand URL & Verified Domain */}
              <div className="p-3.5 rounded-xl border border-primary/25 bg-primary/5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-foreground flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-primary" />
                      Store Portal URL Slug &amp; Verified Domain
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Configure a shareable <span className="font-mono">/s/slug</span> URL or connect a custom domain with DNS verification.
                    </p>
                  </div>
                  {brandSlug && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-[11px]"
                        onClick={async () => {
                          const url = buildStorePortalUrl({
                            brandSlug,
                            customDomain: org?.custom_domain,
                          });
                          if (!url) return;
                          await navigator.clipboard?.writeText(url).catch(() => {});
                          toast.success(`Copied store URL: ${url}`);
                        }}
                      >
                        <Copy className="w-3 h-3 mr-1" />
                        Copy Store URL
                      </Button>
                      <Button asChild type="button" size="sm" variant="outline" className="h-7 px-2.5 text-[11px]">
                        <a
                          href={
                            buildStorePortalUrl({
                              brandSlug,
                              customDomain: org?.custom_domain,
                            }) || `/s/${slugifyBrandSlug(brandSlug)}`
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink className="w-3 h-3 mr-1" />
                          Open Portal
                        </a>
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <Label>Store Portal Slug (/s/your-brand)</Label>
                  <div className="flex items-center">
                    <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/60 flex items-center text-[11px] font-mono text-muted-foreground">
                      /s/
                    </span>
                    <Input
                      value={brandSlug}
                      onChange={(e) => setBrandSlug(slugifyBrandSlug(e.target.value))}
                      placeholder={slugifyBrandSlug(orgDisplayName || storeName) || "e.g. apex-hardware"}
                      className="rounded-l-none font-mono text-xs h-9"
                    />
                  </div>
                </div>

                {orgId && (
                  <CustomDomainManager
                    orgId={orgId}
                    storeName={orgDisplayName || storeName || org?.name || "Store"}
                    brandSlug={brandSlug || org?.brand_slug}
                    customDomain={org?.custom_domain}
                    customDomainStatus={org?.custom_domain_status}
                    customDomainVerificationToken={org?.custom_domain_verification_token}
                    customDomainVerifiedAt={org?.custom_domain_verified_at}
                    customDomainDnsTarget={org?.custom_domain_dns_target}
                    customDomainLastError={org?.custom_domain_last_error}
                    onOrgPatched={async (patch) => {
                      if (patch.custom_domain !== undefined) {
                        setCustomDomain(patch.custom_domain || "");
                      }
                      await onUpdateOrganization(orgId, patch);
                    }}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/20">
                  <div>
                    <p className="font-semibold">White-Label Monogram</p>
                    <p className="text-[10px] text-muted-foreground">
                      Hide default logo if no custom image uploaded
                    </p>
                  </div>
                  <Switch checked={useMonogramOnly} onCheckedChange={setUseMonogramOnly} />
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/20">
                  <div>
                    <p className="font-semibold">Show Badge Pill</p>
                    <p className="text-[10px] text-muted-foreground">Display badge beside app name</p>
                  </div>
                  <Switch checked={showBadge} onCheckedChange={setShowBadge} />
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/20">
                  <div>
                    <p className="font-semibold">Show Tagline</p>
                    <p className="text-[10px] text-muted-foreground">Show tagline below brand name</p>
                  </div>
                  <Switch checked={showTagline} onCheckedChange={setShowTagline} />
                </div>
              </div>

              {/* Logo & Favicon Uploaders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-border space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="font-bold">Primary Brand Logo</Label>
                    {logoUrl && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-destructive"
                        onClick={() => {
                          setLogoUrl("");
                          setUseMonogramOnly(true);
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        Clear
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadImage(e, "logo")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                      Upload Logo
                    </Button>
                    <Input
                      value={logoUrl.startsWith("data:") ? "" : logoUrl}
                      onChange={(e) => {
                        setLogoUrl(e.target.value);
                        if (e.target.value.trim()) setUseMonogramOnly(false);
                      }}
                      placeholder="Or paste HTTPS logo URL"
                      className="flex-1 min-w-[160px] h-8 text-xs"
                    />
                  </div>
                  {logoUrl && (
                    <div className="p-2 rounded-lg border border-border bg-white w-fit">
                      <img src={logoUrl} alt="Custom logo preview" className="h-12 object-contain" />
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-xl border border-border space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="font-bold">Browser Tab Icon (Favicon)</Label>
                    {faviconUrl && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-destructive"
                        onClick={() => setFaviconUrl("")}
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                        Clear
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={faviconInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadImage(e, "favicon")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => faviconInputRef.current?.click()}
                    >
                      <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                      Upload Icon
                    </Button>
                    <Input
                      value={faviconUrl.startsWith("data:") ? "" : faviconUrl}
                      onChange={(e) => setFaviconUrl(e.target.value)}
                      placeholder="Or paste square icon URL"
                      className="flex-1 min-w-[160px] h-8 text-xs"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Leave empty to auto-generate a crisp monogram tab icon matching your brand color.
                  </p>
                </div>
              </div>
            </TabsContent>

            {/* TAB 2: THEME, CUSTOM COLOR & WATERMARK */}
            <TabsContent value="theme" className="space-y-4 pt-3 text-xs">
              <div className="space-y-2">
                <Label className="font-bold">Color Palette (12 Presets + Custom Brand Hex)</Label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {COLOR_SCHEMES.map((scheme) => {
                    const active = colorScheme === scheme.id;
                    return (
                      <button
                        key={scheme.id}
                        type="button"
                        onClick={() => {
                          setColorScheme(scheme.id);
                          updateTheme.mutate({
                            color_scheme: scheme.id,
                            custom_primary_hex: customPrimaryHex,
                            radius,
                            font_family: fontFamily,
                          });
                        }}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border font-semibold transition-all ${
                          active ? "border-primary bg-primary/10" : "border-border hover:bg-muted/40"
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                          style={{ backgroundColor: scheme.hex }}
                        />
                        <span className="truncate">{scheme.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Hex Color Picker */}
                <div
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    colorScheme === "custom" ? "border-primary bg-primary/5" : "border-border bg-muted/20"
                  }`}
                >
                  <div>
                    <p className="font-bold">Custom Exact Brand Color (Hex)</p>
                    <p className="text-[11px] text-muted-foreground">
                      Match your exact company hex color across buttons, highlights, mobile bar, and browser chrome.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="color"
                      aria-label="Pick custom brand color"
                      value={normalizeHexColor(customPrimaryHex) || "#2563eb"}
                      onChange={(e) => {
                        setCustomPrimaryHex(e.target.value);
                        setColorScheme("custom");
                      }}
                      className="h-9 w-11 rounded border border-input cursor-pointer bg-background p-0.5"
                    />
                    <Input
                      value={customPrimaryHex}
                      onChange={(e) => {
                        setCustomPrimaryHex(e.target.value);
                        if (normalizeHexColor(e.target.value)) setColorScheme("custom");
                      }}
                      placeholder="#2563EB"
                      className="w-28 h-9 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant={colorScheme === "custom" ? "default" : "outline"}
                      onClick={() => setColorScheme("custom")}
                    >
                      Use Custom
                    </Button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-border space-y-2">
                  <Label className="font-bold">UI Corner Roundness</Label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { val: 0.15, label: "Sharp" },
                      { val: 0.5, label: "Balanced" },
                      { val: 0.75, label: "Soft" },
                      { val: 1, label: "Pill" },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => setRadius(opt.val)}
                        className={`py-2 px-2 rounded-lg border font-semibold transition-colors ${
                          Math.abs(radius - opt.val) < 0.05
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border hover:bg-muted"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-border space-y-2">
                  <Label className="font-bold">Brand Typography Style</Label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {BRAND_FONT_OPTIONS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFontFamily(f.id)}
                        className={`py-2 px-2.5 rounded-lg border font-semibold text-left truncate transition-colors ${
                          fontFamily === f.id
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border hover:bg-muted"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Security Watermark Overlay */}
              <div className="p-3.5 rounded-xl border border-border space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-bold flex items-center gap-1.5">
                      <Stamp className="w-3.5 h-3.5 text-primary" />
                      Global Diagonal Screen Watermark
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Subtle tiled watermark overlay across workspace screens.
                    </p>
                  </div>
                  <Switch checked={wmEnabled} onCheckedChange={setWmEnabled} />
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    value={wmText}
                    onChange={(e) => setWmText(e.target.value)}
                    placeholder="Enter watermark text (e.g. CONFIDENTIAL)"
                    className="min-w-0"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="sm:shrink-0"
                    onClick={() =>
                      updateWatermark.mutate({ enabled: wmEnabled, text: wmText, opacity: wmOpacity })
                    }
                  >
                    Apply Overlay Now
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* TAB 3: BUSINESS, LEGAL, GST & BANK DETAILS */}
            <TabsContent value="business" className="space-y-4 pt-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>Store / Display Name *</Label>
                  <Input
                    value={orgDisplayName}
                    onChange={(e) => setOrgDisplayName(e.target.value)}
                    placeholder="Shown on invoices & sidebar"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Legal Entity Name</Label>
                  <Input
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder="Proprietor / LLP / Pvt Ltd"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Business Category / Type</Label>
                  <Input
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    placeholder="e.g. Electronics & Retail"
                  />
                </div>
                <div className="space-y-1">
                  <Label>GSTIN</Label>
                  <Input
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="15-character GSTIN"
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label>PAN</Label>
                  <Input
                    value={pan}
                    onChange={(e) => setPan(e.target.value.toUpperCase())}
                    placeholder="10-character PAN"
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Default Invoice Prefix / Tax %</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={invoicePrefix}
                      onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                      placeholder="INV"
                      className="font-mono"
                    />
                    <Input
                      type="number"
                      min={0}
                      max={28}
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                      placeholder="18"
                      className="font-mono"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Business Phone</Label>
                  <Input value={orgPhone} onChange={(e) => setOrgPhone(e.target.value)} placeholder="+91..." />
                </div>
                <div className="space-y-1">
                  <Label>Business Email</Label>
                  <Input
                    type="email"
                    value={orgEmail}
                    onChange={(e) => setOrgEmail(e.target.value)}
                    placeholder="billing@company.com"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Pincode</Label>
                  <Input value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="6-digit PIN" />
                </div>
                <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                  <Label>Registered Address</Label>
                  <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street, building, industrial area..." />
                </div>
                <div className="space-y-1">
                  <Label>City</Label>
                  <Input value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>State</Label>
                  <Input value={stateName} onChange={(e) => setStateName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>State Code</Label>
                  <Input value={stateCode} onChange={(e) => setStateCode(e.target.value)} placeholder="e.g. 09" className="font-mono" />
                </div>
              </div>

              <div className="pt-2 border-t border-border space-y-2">
                <p className="font-bold text-foreground">Default Settlement Bank &amp; UPI (Shown on Invoices)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label>Bank Name</Label>
                    <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Account Number</Label>
                    <Input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label>IFSC Code</Label>
                    <Input value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} className="font-mono" />
                  </div>
                  <div className="space-y-1">
                    <Label>Account Holder</Label>
                    <Input value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label>UPI ID</Label>
                    <Input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="merchant@upi" className="font-mono" />
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* TAB 4: WHITE-LABEL SCREENS, TITLE & INVOICE PRINT */}
            <TabsContent value="screens" className="space-y-4 pt-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Browser Tab Title</Label>
                  <Input
                    value={documentTitle}
                    onChange={(e) => setDocumentTitle(e.target.value)}
                    placeholder="Shown in browser tab & installed PWA window"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Sign-In Card Heading</Label>
                  <Input
                    value={authHeading}
                    onChange={(e) => setAuthHeading(e.target.value)}
                    placeholder="e.g. Acme ERP Sign In"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Sign-In Card Subtitle</Label>
                  <Input
                    value={authSubheading}
                    onChange={(e) => setAuthSubheading(e.target.value)}
                    placeholder="Description shown under sign-in title"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Support Phone / Helpline</Label>
                  <Input value={supportPhone} onChange={(e) => setSupportPhone(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Support Email / Website</Label>
                  <Input
                    value={website || supportEmail}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://yourcompany.com"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>WhatsApp Share Custom Footer Note</Label>
                  <Input
                    value={whatsappFooter}
                    onChange={(e) => setWhatsappFooter(e.target.value)}
                    placeholder="Optional footer line added when sharing invoices on WhatsApp"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <Paintbrush className="w-4 h-4 text-primary" />
                    Invoice Template, Print Colors &amp; Signature
                  </p>
                  {invoiceDesign && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-background border border-border capitalize">
                        Template: {invoiceDesign.templateStyle.replace("_", " ")}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-background border border-border">
                        Accent: {INVOICE_ACCENT_PALETTES[invoiceDesign.accentColor]?.label || "Charcoal"}
                      </span>
                    </div>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5 shrink-0"
                  onClick={onOpenInvoiceCustomizer}
                >
                  <Paintbrush className="w-3.5 h-3.5 text-primary" />
                  Customize Invoice Layout
                </Button>
              </div>
            </TabsContent>
          </Tabs>

          <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              Changes persist to your workspace settings &amp; immediately update your browser tab, sidebar, login card, and invoices.
            </p>
            <Button type="submit" size="sm" disabled={savingAll} className="gap-1.5 font-bold">
              {savingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save All Branding
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
