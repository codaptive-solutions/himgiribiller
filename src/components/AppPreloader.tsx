import { useEffect, useState } from "react";
import { useBrandingSettings } from "@/hooks/useStoreSettings";
import { useOrganization } from "@/hooks/useOrganization";
import Logo from "@/assets/logo.svg";
import CredSmartLogo from "@/assets/credsmart-logo.jpg";
import {
  createPlatformDefaultBrandingPreset,
  createStoreDefaultBrandingPreset,
  getBrandInitials,
  type BrandingSettingsValue,
} from "@/config/brand";
import {
  detectPortalHostMode,
  resolvePublicStoreBranding,
} from "@/utils/storeBrandUrl";

interface AppPreloaderProps {
  children: React.ReactNode;
}

export const AppPreloader = ({ children }: AppPreloaderProps) => {
  const [isLoading, setIsLoading] = useState(true);
  const { org, orgId } = useOrganization();
  const portalMode = detectPortalHostMode();
  const [urlBranding, setUrlBranding] = useState<BrandingSettingsValue | null>(null);
  const [resolvingUrlBrand, setResolvingUrlBrand] = useState<boolean>(
    () => !orgId && portalMode.mode === "store"
  );
  const { data: branding, isLoading: brandingLoading } = useBrandingSettings(
    orgId,
    org ? createStoreDefaultBrandingPreset(org) : createPlatformDefaultBrandingPreset()
  );

  useEffect(() => {
    const mode = detectPortalHostMode();
    if (!orgId && mode.mode === "store" && (mode.slug || mode.domain)) {
      let active = true;
      setResolvingUrlBrand(true);
      resolvePublicStoreBranding({
        slug: mode.slug,
        domain: mode.domain,
      })
        .then((res) => {
          if (!active) return;
          setUrlBranding(res?.branding || null);
        })
        .finally(() => {
          if (active) setResolvingUrlBrand(false);
        });
      return () => {
        active = false;
      };
    } else {
      setResolvingUrlBrand(false);
    }
  }, [orgId, portalMode.slug, portalMode.domain]);

  const effectiveBranding: BrandingSettingsValue | null = orgId
    ? branding || (org ? createStoreDefaultBrandingPreset(org) : null)
    : portalMode.mode === "store"
      ? urlBranding
      : createPlatformDefaultBrandingPreset();

  const waitForBrand = Boolean(orgId ? brandingLoading : resolvingUrlBrand);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!waitForBrand) {
        setIsLoading(false);
      }
    }, portalMode.mode === "store" ? 250 : 450);
    return () => clearTimeout(timer);
  }, [waitForBrand, portalMode.mode]);

  useEffect(() => {
    if (!waitForBrand && isLoading) {
      const timer = setTimeout(() => setIsLoading(false), 200);
      return () => clearTimeout(timer);
    }
  }, [waitForBrand, isLoading]);

  if (isLoading) {
    // Wait with a completely neutral spinner while resolving a Store URL / Custom Domain
    if (!orgId && portalMode.mode === "store" && !effectiveBranding) {
      return (
        <div className="fixed inset-0 bg-background flex flex-col items-center justify-center z-50">
          <div className="flex flex-col items-center gap-3 px-4 text-center">
            <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <p className="text-xs font-medium text-muted-foreground">
              Loading store portal...
            </p>
          </div>
        </div>
      );
    }

    const platformFallback = createPlatformDefaultBrandingPreset();
    const resolvedBrand = effectiveBranding || platformFallback;
    const appTitle =
      resolvedBrand.store_name?.trim() ||
      (resolvedBrand.is_custom_scratch ? "Custom Workspace" : platformFallback.store_name);
    const appTagline =
      resolvedBrand.tagline ??
      (resolvedBrand.is_custom_scratch ? "" : platformFallback.tagline);
    const isPlatformSplash = !orgId && portalMode.mode === "platform";
    const showMonogram =
      !isPlatformSplash &&
      (Boolean(resolvedBrand.use_monogram_when_no_logo) || !resolvedBrand.logo_url) &&
      resolvedBrand.store_name !== "Himgiri Biller";
    const initials = (resolvedBrand.monogram || getBrandInitials(appTitle))
      .slice(0, 2)
      .toUpperCase();

    return (
      <div className="fixed inset-0 bg-background flex flex-col items-center justify-center z-50">
        <div className="flex flex-col items-center gap-4 px-4 text-center">
          {showMonogram ? (
            <div className="w-20 h-20 rounded-2xl bg-primary text-primary-foreground shadow-elevation-2 flex items-center justify-center animate-pulse text-2xl font-black">
              {initials}
            </div>
          ) : isPlatformSplash ? (
            <div className="rounded-2xl bg-white border border-border/60 px-5 py-3 shadow-elevation-2 flex items-center justify-center animate-pulse">
              <img
                src={CredSmartLogo}
                alt={appTitle}
                className="h-14 sm:h-16 w-auto object-contain"
              />
            </div>
          ) : (
            <div className="w-28 h-20 rounded-2xl bg-white border border-border/60 p-2 shadow-elevation-2 flex items-center justify-center animate-pulse">
              <img
                src={resolvedBrand.logo_url || Logo}
                alt={appTitle}
                className="w-full h-full object-contain"
              />
            </div>
          )}
          <div className="text-center space-y-1">
            <h1 className="text-xl font-black text-foreground tracking-tight">
              {appTitle}
            </h1>
            {appTagline && (
              <p className="text-[11px] font-bold uppercase tracking-widest text-primary">
                {appTagline}
              </p>
            )}
          </div>
          <div className="flex gap-1.5 mt-1">
            <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
            <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
            <div className="w-2 h-2 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default AppPreloader;
