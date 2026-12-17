import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/hooks/useOrganization";
import Auth from "@/pages/Auth";
import {
  resolvePublicStoreBranding,
  setPortalStorePreference,
  slugifyBrandSlug,
} from "@/utils/storeBrandUrl";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Building2, LogOut } from "lucide-react";

export default function StoreBrandPortal() {
  const { brandSlug } = useParams<{ brandSlug: string }>();
  const cleanSlug = slugifyBrandSlug(brandSlug);
  const { user, loading: authLoading, signOut } = useAuth();
  const { organizations, org, loading: orgLoading, switchOrganization } = useOrganization();
  const [switching, setSwitching] = useState(false);
  const [resolvedStoreName, setResolvedStoreName] = useState<string>("");

  useEffect(() => {
    if (!cleanSlug) return;
    resolvePublicStoreBranding({ slug: cleanSlug }).then((res) => {
      if (res) {
        setResolvedStoreName(res.branding.store_name || res.name);
        setPortalStorePreference(res.org_id, res.brand_slug);
        window.dispatchEvent(new CustomEvent("himgiri_portal_changed", { detail: res }));
      }
    });
  }, [cleanSlug]);

  useEffect(() => {
    if (!user || orgLoading || !cleanSlug) return;
    const match = organizations.find(
      (o) => slugifyBrandSlug(o.brand_slug) === cleanSlug
    );
    if (match) {
      if (org?.id !== match.id) {
        setSwitching(true);
        switchOrganization(match.id).finally(() => setSwitching(false));
      }
    }
  }, [user, orgLoading, cleanSlug, organizations, org?.id, switchOrganization]);

  if (authLoading || (user && (orgLoading || switching))) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-sm font-medium text-muted-foreground animate-pulse">
          Loading {resolvedStoreName || cleanSlug} portal...
        </div>
      </div>
    );
  }

  if (!user) {
    return <Auth brandSlug={cleanSlug} />;
  }

  const matched = organizations.find((o) => slugifyBrandSlug(o.brand_slug) === cleanSlug);
  if (matched) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-elevation-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="w-4 h-4 text-primary" />
            Portal Access Notice
          </CardTitle>
          <CardDescription>
            You are currently signed in ({user.email}), but your account does not have access to{" "}
            <span className="font-mono font-semibold">/s/{cleanSlug}</span>.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row gap-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={() => signOut()}
          >
            <LogOut className="w-3.5 h-3.5 mr-1.5" />
            Sign Out &amp; Switch Account
          </Button>
          <Button asChild className="flex-1">
            <a href="/">Go to Your Workspace</a>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
