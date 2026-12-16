import { useEffect, useState } from "react";
import { useBrandingSettings } from "@/hooks/useStoreSettings";
import { useOrganization } from "@/hooks/useOrganization";
import Logo from "@/assets/logo.svg";
import { createStoreDefaultBrandingPreset, getBrandInitials, STORE_METADATA } from "@/config/brand";
import { extractStoreTargetFromLocation, resolvePublicStoreBranding } from "@/utils/storeBrandUrl";

interface AppPreloaderProps {
  children: React.ReactNode;
}

export const AppPreloader = ({ children }: AppPreloaderProps) => {
  const [isLoading, setIsLoading] = useState(true);
  const { org, orgId } = useOrganization();
  const [urlBranding, setUrlBranding] = useState<ReturnType<typeof createStoreDefaultBrandingPreset> | null>(null);
  const { data: branding, isLoading: brandingLoading } = useBrandingSettings(
    orgId,
    org ? createStoreDefaultBrandingPreset(org) : undefined
  );

  useEffect(() => {
    const target = extractStoreTargetFromLocation();
    if (!orgId && (target.slug || target.domain)) {
      resolvePublicStoreBranding(target).then((res) => {
        if (res?.branding) setUrlBranding(res.branding);
      });
    }
  }, [orgId]);

  const effectiveBranding = !orgId && urlBranding ? urlBranding : branding;

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!brandingLoading) {
        setIsLoading(false);
      }
    }, 650);
    return () => clearTimeout(timer);
  }, [brandingLoading]);

  useEffect(() => {
    if (!brandingLoading && isLoading) {
      const timer = setTimeout(() => setIsLoading(false), 300);
      return () => clearTimeout(timer);
    }
  }, [brandingLoading, isLoading]);

  if (isLoading) {
    const appTitle =
      effectiveBranding?.store_name?.trim() ||
      (effectiveBranding?.is_custom_scratch ? "Custom Workspace" : STORE_METADATA.appName);
    const appTagline =
      effectiveBranding?.tagline ?? (effectiveBranding?.is_custom_scratch ? "" : STORE_METADATA.motto);
    const showMonogram =
      Boolean(effectiveBranding?.use_monogram_when_no_logo) && !effectiveBranding?.logo_url;
    const initials = (effectiveBranding?.monogram || getBrandInitials(appTitle))
      .slice(0, 2)
      .toUpperCase();

    return (
      <div className="fixed inset-0 bg-background flex flex-col items-center justify-center z-50">
        <div className="flex flex-col items-center gap-4 px-4 text-center">
          {showMonogram ? (
            <div className="w-20 h-20 rounded-2xl bg-primary text-primary-foreground shadow-elevation-2 flex items-center justify-center animate-pulse text-2xl font-black">
              {initials}
            </div>
          ) : (
            <div className="w-28 h-20 rounded-2xl bg-white border border-border/60 p-2 shadow-elevation-2 flex items-center justify-center animate-pulse">
              <img
                src={effectiveBranding?.logo_url || Logo}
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
