import React, { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import Logo from "@/assets/logo.svg";
import {
  getBrandInitials,
  readActiveBrandSnapshot,
  STORE_METADATA,
  type BrandingSettingsValue,
} from "@/config/brand";

interface BrandLogoProps {
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
  showTagline?: boolean;
  showBadge?: boolean;
  badgeText?: string;
  variant?: "image" | "icon" | "full";
  customName?: string;
  customLogoUrl?: string;
  customTagline?: string;
  useMonogramOnly?: boolean;
  monogramText?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className,
  size = "md",
  showTagline = true,
  showBadge = true,
  badgeText = "B2B Biller",
  variant = "full",
  customName,
  customLogoUrl,
  customTagline,
  useMonogramOnly,
  monogramText,
}) => {
  const [snapshot, setSnapshot] = useState<BrandingSettingsValue>(() => readActiveBrandSnapshot());

  useEffect(() => {
    const sync = () => setSnapshot(readActiveBrandSnapshot());
    window.addEventListener("himgiri_brand_updated", sync);
    window.addEventListener("himgiri_org_changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("himgiri_brand_updated", sync);
      window.removeEventListener("himgiri_org_changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const imgSizes = {
    sm: "h-7",
    md: "h-9",
    lg: "h-12",
    xl: "h-16",
  };

  const titleSizes = {
    sm: "text-sm",
    md: "text-base sm:text-lg",
    lg: "text-lg sm:text-xl",
    xl: "text-2xl sm:text-3xl",
  };

  const effectiveLogo = customLogoUrl !== undefined ? customLogoUrl : snapshot.logo_url;
  const shouldUseMonogram =
    Boolean(useMonogramOnly ?? snapshot.use_monogram_when_no_logo) && !effectiveLogo;
  const logoSrc = effectiveLogo || Logo;
  const brandTitle =
    customName !== undefined
      ? customName
      : snapshot.store_name?.trim() || (snapshot.is_custom_scratch ? "Custom Store" : STORE_METADATA.name);
  const taglineText =
    customTagline !== undefined
      ? customTagline
      : snapshot.tagline ?? (snapshot.is_custom_scratch ? "" : STORE_METADATA.motto);
  const resolvedBadge =
    snapshot.badge_text !== undefined ? snapshot.badge_text : badgeText;
  const resolvedShowBadge =
    showBadge && (snapshot.show_badge ?? true) && Boolean(resolvedBadge?.trim());
  const resolvedShowTagline =
    showTagline && (snapshot.show_tagline ?? true) && Boolean(taglineText?.trim());
  const initials =
    (monogramText || snapshot.monogram || getBrandInitials(brandTitle)).slice(0, 2).toUpperCase();

  if (variant === "image") {
    if (shouldUseMonogram) {
      return (
        <div
          className={cn(
            "rounded-xl bg-primary text-primary-foreground font-black flex items-center justify-center tracking-tight shrink-0",
            size === "sm" && "w-7 h-7 text-xs",
            size === "md" && "w-9 h-9 text-sm",
            size === "lg" && "w-12 h-12 text-base",
            size === "xl" && "w-16 h-16 text-xl",
            className
          )}
        >
          {initials}
        </div>
      );
    }
    return (
      <img
        src={logoSrc}
        alt={brandTitle}
        className={cn(imgSizes[size], "w-auto object-contain", className)}
      />
    );
  }

  return (
    <div className={cn("flex items-center gap-2.5 sm:gap-3 group min-w-0", className)}>
      <div
        className={cn(
          "relative border border-border/40 flex items-center justify-center rounded-xl shadow-elevation-1 group-hover:scale-105 transition-all duration-300 shrink-0 overflow-hidden",
          shouldUseMonogram ? "bg-primary text-primary-foreground border-primary/20" : "bg-white p-1",
          size === "sm" && "w-9 h-7",
          size === "md" && "w-12 h-9",
          size === "lg" && "w-16 h-12",
          size === "xl" && "w-20 h-16"
        )}
      >
        {shouldUseMonogram ? (
          <span
            className={cn(
              "font-black tracking-tight",
              size === "sm" && "text-xs",
              size === "md" && "text-sm",
              size === "lg" && "text-lg",
              size === "xl" && "text-2xl"
            )}
          >
            {initials}
          </span>
        ) : (
          <img
            src={logoSrc}
            alt={brandTitle}
            className="w-full h-full object-contain"
          />
        )}
      </div>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={cn(
              "font-black tracking-tight text-foreground group-hover:text-primary transition-colors block leading-none truncate",
              titleSizes[size]
            )}
          >
            {brandTitle}
          </span>
          {resolvedShowBadge && (
            <span className="bg-primary/10 text-primary text-[9px] font-extrabold px-1.5 py-0.5 rounded uppercase border border-primary/20 shrink-0">
              {resolvedBadge}
            </span>
          )}
        </div>
        {resolvedShowTagline && (
          <span className="text-[8px] sm:text-[10px] font-bold text-muted-foreground tracking-wider block mt-0.5 uppercase truncate">
            {taglineText}
          </span>
        )}
      </div>
    </div>
  );
};

export default BrandLogo;
