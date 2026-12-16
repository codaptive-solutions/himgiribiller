import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization, type OrgRole } from "@/hooks/useOrganization";
import { readActiveBrandSnapshot, STORE_METADATA } from "@/config/brand";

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
  const { user, loading: authLoading } = useAuth();
  const { org, userRole, isToolOwner, isPrimarySeller, loading: orgLoading } = useOrganization();
  const location = useLocation();

  if (authLoading || orgLoading) {
    const brandName = readActiveBrandSnapshot().store_name?.trim() || STORE_METADATA.appName;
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

  if (!org) {
    return <Navigate to="/onboarding" replace />;
  }

  if (requirePrimarySeller && !isPrimarySeller && !isToolOwner) {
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
