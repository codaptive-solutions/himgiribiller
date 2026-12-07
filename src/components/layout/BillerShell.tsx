import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/hooks/useOrganization";
import { useNetworkInvoices } from "@/hooks/useNetworkInvoices";
import { useStockflowInventorySync } from "@/hooks/useStockflowInventorySync";
import { inwardRequestsService } from "@/services/inwardRequestsService";
import { NetworkInboxDrawer } from "@/components/network/NetworkInboxDrawer";
import { NetworkInvoiceReviewModal } from "@/components/network/NetworkInvoiceReviewModal";
import { getOfflineQueueCount } from "@/utils/offlineQueue";
import { flushOfflineMutations } from "@/utils/offlineSyncRunner";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  Bell,
  Building2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Package,
  Radio,
  Receipt,
  Settings,
  ShoppingBag,
  Truck,
  Users,
  WifiOff,
  X,
} from "lucide-react";

export function BillerShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { org, organizations, switchOrganization, isPrimarySeller } = useOrganization();
  useStockflowInventorySync({ enableAutoPoll: true });
  const {
    pendingCount,
    unreadCount,
    setInboxOpen,
    reviewInvoice,
    setReviewInvoice,
    approveInvoice,
    rejectInvoice,
    approvingId,
    rejectingId,
  } = useNetworkInvoices();

  const [offlineCount, setOfflineCount] = useState(0);
  const [pendingInwardCount, setPendingInwardCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const refreshQueueCount = () => {
      getOfflineQueueCount().then(setOfflineCount);
    };
    refreshQueueCount();

    const handleOnline = async () => {
      setIsOnline(true);
      const res = await flushOfflineMutations(user?.id);
      if (res.synced > 0) {
        toast.success(`Synced ${res.synced} pending offline record(s).`);
      }
      refreshQueueCount();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("offline-queue-changed", refreshQueueCount);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("offline-queue-changed", refreshQueueCount);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!org?.id) {
      setPendingInwardCount(0);
      return;
    }
    const loadPendingInward = () => {
      inwardRequestsService
        .list(org.id)
        .then((rows) => setPendingInwardCount(rows.filter((r) => r.status === "pending").length))
        .catch(() => {});
    };
    loadPendingInward();
    window.addEventListener("himgiri_inward_changed", loadPendingInward);
    return () => window.removeEventListener("himgiri_inward_changed", loadPendingInward);
  }, [org?.id]);

  const navItems = [
    { to: "/", label: "Dashboard", shortLabel: "Home", icon: LayoutDashboard },
    { to: "/sales", label: "Sales & GST", shortLabel: "Sales", icon: FileText },
    { to: "/purchases", label: "Purchases", shortLabel: "Purchases", icon: ShoppingBag },
    { to: "/network", label: "B2B Network", shortLabel: "Network", icon: Network, badge: pendingCount },
    ...(isPrimarySeller
      ? [{ to: "/live-orders", label: "Live Store Orders", shortLabel: "Orders", icon: Radio }]
      : []),
    { to: "/items", label: "Catalog & Stock", shortLabel: "Catalog", icon: Package },
    { to: "/inward-requests", label: "Inward Requests", shortLabel: "Inward", icon: ClipboardCheck, badge: pendingInwardCount },
    { to: "/parties", label: "Parties & Khata", shortLabel: "Parties", icon: Users },
    { to: "/eway-bill", label: "e-Way Bills", shortLabel: "E-Way", icon: Truck },
    { to: "/settings", label: "Branding & Keys", shortLabel: "Settings", icon: Settings },
  ];

  const bottomNavItems = isPrimarySeller
    ? [navItems[0], navItems[1], navItems[3], navItems[4]]
    : [navItems[0], navItems[1], navItems[2], navItems[3]];

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav className="space-y-1">
      {navItems.map((item) => {
        const active = location.pathname === item.to;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={cn(
              "flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all",
              active
                ? "bg-primary text-primary-foreground shadow-elevation-1"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <span className="flex items-center gap-2.5">
              <item.icon className="w-4 h-4 shrink-0" />
              {item.label}
            </span>
            {item.badge ? (
              <Badge variant={active ? "secondary" : "default"} className="text-[10px]">
                {item.badge}
              </Badge>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );

  const renderSidebarFooter = (onSignOut?: () => void) => (
    <div className="space-y-3 pt-4 border-t border-border">
      <div className="p-3 rounded-xl bg-muted/40 text-xs space-y-1">
        <div className="flex items-center gap-1.5 font-bold truncate">
          <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="truncate">{org?.name}</span>
        </div>
        {org?.gstin && (
          <p className="text-[10px] font-mono text-muted-foreground truncate">GSTIN: {org.gstin}</p>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="w-full justify-start"
        onClick={() => {
          onSignOut?.();
          signOut();
        }}
      >
        <LogOut className="w-3.5 h-3.5" />
        Sign Out
      </Button>
    </div>
  );

  return (
    <div className="min-h-screen bg-background flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-border bg-card p-4 justify-between print:hidden">
        <div className="space-y-6">
          <Link to="/" className="block px-1">
            <BrandLogo size="md" badgeText="Biller" />
          </Link>

          {organizations.length > 1 && (
            <div className="px-1">
              <select
                value={org?.id || ""}
                onChange={(e) => switchOrganization(e.target.value)}
                className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
              >
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {renderNavLinks()}
        </div>

        {renderSidebarFooter()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex print:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-card border-r border-border h-full flex flex-col justify-between p-4 pt-safe pb-safe overflow-y-auto shadow-elevation-5">
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <Link to="/" onClick={() => setMobileMenuOpen(false)}>
                  <BrandLogo size="sm" badgeText="Biller" />
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              {organizations.length > 1 && (
                <select
                  value={org?.id || ""}
                  onChange={(e) => switchOrganization(e.target.value)}
                  className="w-full h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
                >
                  {organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}

              {renderNavLinks(() => setMobileMenuOpen(false))}
            </div>

            {renderSidebarFooter(() => setMobileMenuOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 min-h-14 border-b border-border bg-card/90 backdrop-blur px-3 sm:px-6 pt-safe flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 lg:hidden min-w-0">
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 h-9 w-9"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </Button>
            <Link to="/" className="min-w-0">
              <BrandLogo size="sm" showTagline={false} badgeText="Biller" />
            </Link>
          </div>
          <div className="hidden lg:flex items-center gap-2 text-xs text-muted-foreground min-w-0">
            <Receipt className="w-4 h-4 text-primary shrink-0" />
            <span className="font-semibold text-foreground truncate">{org?.name}</span>
            <span>•</span>
            <span>GST Billing &amp; B2B Network</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {(!isOnline || offlineCount > 0) && (
              <Badge variant="outline" className="gap-1 text-amber-600 border-amber-500/40 text-[10px] sm:text-xs">
                <WifiOff className="w-3 h-3" />
                {offlineCount > 0 ? `${offlineCount} Queued` : "Offline"}
              </Badge>
            )}

            <Button
              variant="outline"
              size="sm"
              className="relative h-9 px-2.5 sm:px-3"
              onClick={() => setInboxOpen(true)}
            >
              <Bell className="w-4 h-4 text-primary" />
              <span className="hidden sm:inline">B2B Inbox</span>
              {(pendingCount > 0 || unreadCount > 0) && (
                <span className="ml-1 inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-black rounded-full bg-primary text-primary-foreground">
                  {pendingCount || unreadCount}
                </span>
              )}
            </Button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-8 max-w-7xl w-full mx-auto min-w-0">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur grid grid-cols-5 items-center pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))] print:hidden">
        {bottomNavItems.map((item) => {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold px-1 py-1 rounded-lg relative min-w-0",
                active ? "text-primary" : "text-muted-foreground"
              )}
            >
              <item.icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
              {item.badge ? (
                <span className="absolute top-0 right-2 w-4 h-4 rounded-full bg-primary text-primary-foreground text-[9px] flex items-center justify-center font-bold">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={cn(
            "flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold px-1 py-1 rounded-lg",
            mobileMenuOpen ? "text-primary" : "text-muted-foreground"
          )}
        >
          <Menu className="w-4 h-4 shrink-0" />
          <span>More</span>
        </button>
      </nav>

      <NetworkInboxDrawer />
      <NetworkInvoiceReviewModal
        open={Boolean(reviewInvoice)}
        onOpenChange={(open) => !open && setReviewInvoice(null)}
        invoice={reviewInvoice}
        onApprove={approveInvoice}
        onReject={rejectInvoice}
        isApproving={approvingId === reviewInvoice?.id}
        isRejecting={rejectingId === reviewInvoice?.id}
      />
    </div>
  );
}
