import { BrowserRouter, Route, Routes, Navigate, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { OrgProvider, useOrganization } from "@/hooks/useOrganization";
import { NetworkInvoicesProvider } from "@/hooks/useNetworkInvoices";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { BillerShell } from "@/components/layout/BillerShell";
import { AppPreloader } from "@/components/AppPreloader";
import { ThemeManager } from "@/components/ui/theme-manager";
import { Watermark } from "@/components/ui/watermark";
import {
  extractStoreTargetFromLocation,
  resolvePublicStoreBranding,
  type PublicStoreBrandingPayload,
} from "@/utils/storeBrandUrl";
import { writeActiveBrandSnapshot } from "@/config/brand";

import Auth from "@/pages/Auth";
import RequestStoreAccess from "@/pages/RequestStoreAccess";
import StoreBrandPortal from "@/pages/StoreBrandPortal";
import Onboarding from "@/pages/Onboarding";
import Dashboard from "@/pages/Dashboard";
import Sales from "@/pages/Sales";
import CreateSalesInvoice from "@/pages/CreateSalesInvoice";
import Purchases from "@/pages/Purchases";
import NetworkHub from "@/pages/NetworkHub";
import LiveOrders from "@/pages/LiveOrders";
import Items from "@/pages/Items";
import InwardRequests from "@/pages/InwardRequests";
import Parties from "@/pages/Parties";
import CustomerLedger from "@/pages/CustomerLedger";
import EwayBillHub from "@/pages/EwayBillHub";
import GstReports from "@/pages/GstReports";
import BulkImportExport from "@/pages/BulkImportExport";
import Users from "@/pages/Users";
import StoreOwners from "@/pages/StoreOwners";
import Settings from "@/pages/Settings";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

function BrandOverlays() {
  const { org, orgId } = useOrganization();
  const location = useLocation();
  const [portalStore, setPortalStore] = useState<PublicStoreBrandingPayload | null>(null);

  useEffect(() => {
    let active = true;
    const syncUrlBrand = () => {
      const target = extractStoreTargetFromLocation({
        pathname: location.pathname,
        search: location.search,
      });
      if (!target.slug && !target.domain) {
        setPortalStore(null);
        return;
      }
      resolvePublicStoreBranding(target).then((res) => {
        if (!active) return;
        if (res) {
          setPortalStore(res);
          if (!orgId) {
            writeActiveBrandSnapshot(res.branding, res.org_id);
          }
        } else {
          setPortalStore(null);
        }
      });
    };

    syncUrlBrand();
    const onPortalChanged = (e: Event) => {
      const detail = (e as CustomEvent<PublicStoreBrandingPayload>).detail;
      if (detail?.org_id) {
        setPortalStore(detail);
      } else {
        syncUrlBrand();
      }
    };
    window.addEventListener("popstate", syncUrlBrand);
    window.addEventListener("himgiri_portal_changed", onPortalChanged);
    return () => {
      active = false;
      window.removeEventListener("popstate", syncUrlBrand);
      window.removeEventListener("himgiri_portal_changed", onPortalChanged);
    };
  }, [orgId, location.pathname, location.search]);

  const effectiveOrgId = orgId || portalStore?.org_id || null;
  return (
    <>
      <ThemeManager
        orgId={effectiveOrgId}
        org={org}
        pathname={location.pathname}
        search={location.search}
        brandingOverride={!orgId ? portalStore?.branding : null}
        themeOverride={!orgId ? portalStore?.theme : null}
      />
      {effectiveOrgId ? <Watermark orgId={effectiveOrgId} /> : null}
    </>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <OrgProvider>
          <NetworkInvoicesProvider>
            <Toaster position="top-right" richColors />
            <AppPreloader>
              <BrowserRouter>
                <BrandOverlays />
                <Routes>
                  <Route path="/auth" element={<Auth />} />
                  <Route path="/request-access" element={<RequestStoreAccess />} />
                  <Route path="/s/:brandSlug" element={<StoreBrandPortal />} />
                  <Route path="/s/:brandSlug/auth" element={<StoreBrandPortal />} />
                  <Route path="/store/:brandSlug" element={<StoreBrandPortal />} />
                  <Route path="/onboarding" element={<Onboarding />} />
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <Dashboard />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/sales"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <Sales />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/sales/create"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="sales" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/sales/edit/:documentId"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="sales" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/quotations/create"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="quotation" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/quotations/edit/:documentId"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="quotation" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/delivery-challans/create"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="delivery_challan" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/delivery-challans/edit/:documentId"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="delivery_challan" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/proforma/create"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="proforma_invoice" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/proforma/edit/:documentId"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="proforma_invoice" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/purchases"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <Purchases />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/purchases/create"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="purchase" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/purchases/edit/:documentId"
                    element={
                      <ProtectedRoute>
                        <CreateSalesInvoice mode="purchase" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/network"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <NetworkHub />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/live-orders"
                    element={
                      <ProtectedRoute requirePrimarySeller>
                        <BillerShell>
                          <LiveOrders />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/items"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <Items />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/inward-requests"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <InwardRequests />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/parties"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <Parties />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/parties/:partyType/:partyId"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <CustomerLedger />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/eway-bill"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <EwayBillHub />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/gst-reports"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <GstReports />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/import-export"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <BulkImportExport />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/users"
                    element={
                      <ProtectedRoute allowedRoles={["tool_owner", "store_owner", "admin", "manager"]}>
                        <BillerShell>
                          <Users />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/store-owners"
                    element={
                      <ProtectedRoute allowedRoles={["tool_owner"]}>
                        <BillerShell>
                          <StoreOwners />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/settings"
                    element={
                      <ProtectedRoute>
                        <BillerShell>
                          <Settings />
                        </BillerShell>
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </BrowserRouter>
            </AppPreloader>
          </NetworkInvoicesProvider>
        </OrgProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
