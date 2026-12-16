import { useEffect, useState } from "react";
import { useBrandingSettings } from "@/hooks/useStoreSettings";
import { useOrganization } from "@/hooks/useOrganization";
import Logo from "@/assets/logo.svg";
import { getBrandInitials, STORE_METADATA } from "@/config/brand";

interface AppPreloaderProps {
  children: React.ReactNode;
}

export const AppPreloader = ({ children }: AppPreloaderProps) => {
  const [isLoading, setIsLoading] = useState(true);
  const { orgId } = useOrganization();
  const { data: branding, isLoading: brandingLoading } = useBrandingSettings(orgId);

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
      branding?.store_name?.trim() ||
      (branding?.is_custom_scratch ? "Custom Workspace" : STORE_METADATA.appName);
    const appTagline =
      branding?.tagline ?? (branding?.is_custom_scratch ? "" : STORE_METADATA.motto);
    const showMonogram = Boolean(branding?.use_monogram_when_no_logo) && !branding?.logo_url;
    const initials = (branding?.monogram || getBrandInitials(appTitle)).slice(0, 2).toUpperCase();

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
                src={branding?.logo_url || Logo}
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
