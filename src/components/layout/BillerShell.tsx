import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/hooks/useOrganization";
import { useNetworkInvoices } from "@/hooks/useNetworkInvoices";
import { NetworkInboxDrawer } from "@/components/network/NetworkInboxDrawer";
import { NetworkInvoiceReviewModal } from "@/components/network/NetworkInvoiceReviewModal";
import { getOfflineQueueCount } from "@/utils/offlineQueue";
import { flushOfflineMutations } from "@/utils/offlineSyncRunner";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  Bell,
  Building2,
  FileText,
  LayoutDashboard,
  LogOut,
  Network,
  Package,
  Radio,
  Receipt,
  Settings,
  ShoppingBag,
  Users,
  WifiOff,
} from "lucide-react";

export function BillerShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { org, organizations, switchOrganization, isPrimarySeller } = useOrganization();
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

  const navItems = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard },
    { to: "/sales", label: "Sales & GST", icon: FileText },
    { to: "/purchases", label: "Purchases", icon: ShoppingBag },
    { to: "/network", label: "B2B Network", icon: Network, badge: pendingCount },
    ...(isPrimarySeller
      ? [{ to: "/live-orders", label: "Live Store Orders", icon: Radio }]
      : []),
    { to: "/items", label: "Ladder Catalog", icon: Package },
    { to: "/parties", label: "Parties & Khata", icon: Users },
    { to: "/settings", label: "Branding & Keys", icon: Settings },
  ];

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

          <nav className="space-y-1">
            {navItems.map((item) => {
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all",
                    active
                      ? "bg-primary text-primary-foreground shadow-elevation-1"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <item.icon className="w-4 h-4" />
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
        </div>

        <div className="space-y-3 pt-4 border-t border-border">
          <div className="p-3 rounded-xl bg-muted/40 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-bold truncate">
              <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">{org?.name}</span>
            </div>
            {org?.gstin && (
              <p className="text-[10px] font-mono text-muted-foreground">GSTIN: {org.gstin}</p>
            )}
          </div>
          <Button variant="outline" size="sm" className="w-full justify-start" onClick={signOut}>
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 border-b border-border bg-card/90 backdrop-blur px-4 sm:px-6 flex items-center justify-between print:hidden pt-safe">
          <div className="flex items-center gap-3 lg:hidden">
            <BrandLogo size="sm" showTagline={false} badgeText="Biller" />
          </div>
          <div className="hidden lg:flex items-center gap-2 text-xs text-muted-foreground">
            <Receipt className="w-4 h-4 text-primary" />
            <span className="font-semibold text-foreground">{org?.name}</span>
            <span>•</span>
            <span>GST Billing &amp; B2B Network</span>
          </div>

          <div className="flex items-center gap-2">
            {(!isOnline || offlineCount > 0) && (
              <Badge variant="outline" className="gap-1 text-amber-600 border-amber-500/40">
                <WifiOff className="w-3 h-3" />
                {offlineCount > 0 ? `${offlineCount} Queued` : "Offline"}
              </Badge>
            )}

            <Button
              variant="outline"
              size="sm"
              className="relative"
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

        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur flex justify-around py-2 pb-safe print:hidden">
        {navItems.slice(0, 5).map((item) => {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "flex flex-col items-center gap-0.5 text-[10px] font-semibold px-2 py-1 rounded-lg relative",
                active ? "text-primary" : "text-muted-foreground"
              )}
            >
              <item.icon className="w-4 h-4" />
              <span className="truncate max-w-[60px]">{item.label.split(" ")[0]}</span>
              {item.badge ? (
                <span className="absolute -top-0.5 right-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-[9px] flex items-center justify-center font-bold">
                  {item.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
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
