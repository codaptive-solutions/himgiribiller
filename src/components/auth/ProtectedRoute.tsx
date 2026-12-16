import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization, type OrgRole } from "@/hooks/useOrganization";
import { PLATFORM_METADATA, readActiveBrandSnapshot } from "@/config/brand";
import { detectPortalHostMode } from "@/utils/storeBrandUrl";
import { Button } from "@/components/ui/button";
import { Globe, LogOut } from "lucide-react";

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: OrgRole[];
  requirePrimarySeller?: boolean;
}

export function ProtectedRoute({
  children,
  allowedRoles,
  requirePrimarySeller = false,
}: ProtectedRouteProps) {
  const { user, loading: authLoading, signOut } = useAuth();
  const {
    org,
    userRole,
    isToolOwner,
    isPrimarySeller,
    domainLockedMismatch,
    loading: orgLoading,
  } = useOrganization();
  const location = useLocation();
  const portalMode = detectPortalHostMode({
    pathname: location.pathname,
    search: location.search,
  });

  if (authLoading || orgLoading) {
    const brandName =
      portalMode.mode === "store"
        ? portalMode.domain || "store"
        : readActiveBrandSnapshot().store_name?.trim() || PLATFORM_METADATA.appName;
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-sm font-medium text-muted-foreground animate-pulse">
          Loading {brandName} workspace...
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" state={{ from: location }} replace />;
  }

  if (domainLockedMismatch) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 text-center space-y-4 shadow-elevation-2">
          <div className="mx-auto w-11 h-11 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center">
            <Globe className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-black text-foreground">
              Wrong Store Account for {domainLockedMismatch.expectedDomain}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              You are signed in as{" "}
              <span className="font-semibold text-foreground">{user.email}</span>, which does not
              belong to this custom store domain. Sign out and log in with this store&apos;s owner
              or staff credentials.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
            <Button onClick={() => signOut()} className="gap-1.5">
              <LogOut className="w-4 h-4" />
              Sign Out &amp; Switch Account
            </Button>
            <Button variant="outline" asChild>
              <a href={`https://${PLATFORM_METADATA.domain}`}>Open {PLATFORM_METADATA.domain}</a>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!org) {
    return <Navigate to="/onboarding" replace />;
  }

  if (requirePrimarySeller && !isPrimarySeller) {
    return <Navigate to="/" replace />;
  }

  if (allowedRoles) {
    const effectiveRole: OrgRole | null = isToolOwner ? "tool_owner" : userRole;
    if (effectiveRole && !allowedRoles.includes(effectiveRole)) {
      return <Navigate to="/" replace />;
    }
  }

  return <>{children}</>;
}
