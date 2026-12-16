import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { UserManagementSection } from "@/components/users/UserManagementSection";
import {
  INVOICE_ACCENT_PALETTES,
  useBrandingSettings,
  useInvoiceDesignSettings,
  useUpdateBrandingSettings,
  useThemeSettings,
  useUpdateThemeSettings,
  useWatermarkSettings,
  useUpdateWatermarkSettings,
} from "@/hooks/useStoreSettings";
import { CustomizeInvoiceModal } from "@/components/invoices/CustomizeInvoiceModal";
import { COLOR_SCHEMES, STORE_METADATA } from "@/config/brand";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { ArrowUpDown, KeyRound, Paintbrush, Palette, Stamp } from "lucide-react";

export default function Settings() {
  const { org, orgId, isPrimarySeller, isAdminOrManager, userRole } = useOrganization();
  const { data: branding } = useBrandingSettings(orgId);
  const { data: theme } = useThemeSettings(orgId);
  const { data: watermark } = useWatermarkSettings(orgId);
  const { data: invoiceDesign } = useInvoiceDesignSettings(orgId);
  const [customizeInvoiceOpen, setCustomizeInvoiceOpen] = useState(false);

  const updateBranding = useUpdateBrandingSettings(orgId);
  const updateTheme = useUpdateThemeSettings(orgId);
  const updateWatermark = useUpdateWatermarkSettings(orgId);

  const [storeName, setStoreName] = useState("");
  const [tagline, setTagline] = useState("");
  const [wmEnabled, setWmEnabled] = useState(false);
  const [wmText, setWmText] = useState("");

  const [newKeyCode, setNewKeyCode] = useState("");
  const [inviteKeys, setInviteKeys] = useState<any[]>([]);

  useEffect(() => {
    if (branding) {
      setStoreName(branding.store_name);
      setTagline(branding.tagline);
    }
  }, [branding]);

  useEffect(() => {
    if (watermark) {
      setWmEnabled(watermark.enabled);
      setWmText(watermark.text);
    }
  }, [watermark]);

  useEffect(() => {
    if (!isSupabaseConfigured || !isPrimarySeller) return;
    supabase
      .from("registration_keys")
      .select("*")
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (data) setInviteKeys(data);
      });
  }, [isPrimarySeller]);

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateBranding.mutateAsync({ store_name: storeName, tagline, logo_url: branding?.logo_url });
    toast.success("Branding settings saved");
  };

  const handleSaveWatermark = async () => {
    await updateWatermark.mutateAsync({ enabled: wmEnabled, text: wmText, opacity: 0.06 });
    toast.success("Watermark updated");
  };

  const handleCreateInviteKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyCode.trim() || !orgId) return;
    const { data, error } = await supabase
      .from("registration_keys")
      .insert({
        org_id: orgId,
        key_code: newKeyCode.trim().toUpperCase(),
        max_uses: 25,
        is_active: true,
      })
      .select("*")
      .single();
    if (error) {
      toast.error(error.message);
      return;
    }
    setInviteKeys((prev) => [data, ...prev]);
    setNewKeyCode("");
    toast.success("Partner Invite Key created");
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-black">Branding, Theme, Users &amp; Invite Keys</h1>
        <p className="text-xs text-muted-foreground">
          Customize workspace appearance, add or manage team users, and issue B2B partner invite keys.
        </p>
      </div>

      {/* Branding */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Store Branding</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveBranding} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <Label>App / Store Name</Label>
              <Input value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Enter store name" />
            </div>
            <div className="space-y-1">
              <Label>Motto / Tagline</Label>
              <Input value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Enter brand tagline" />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" size="sm">Save Branding</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Invoice Layout & Print Customization */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-sm flex items-center gap-2">
              <Paintbrush className="w-4 h-4 text-primary" />
              Invoice Design &amp; Print Customization
            </CardTitle>
            <CardDescription>
              Customize invoice template, accent colors, title &amp; copy labels, visible columns,
              bank/QR blocks, and signatory text.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            className="gap-1.5 shrink-0"
            onClick={() => setCustomizeInvoiceOpen(true)}
          >
            <Paintbrush className="w-3.5 h-3.5" />
            Customize Invoice
          </Button>
        </CardHeader>
        {invoiceDesign && (
          <CardContent className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-muted font-medium capitalize">
              Template: {invoiceDesign.templateStyle.replace("_", " ")}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-muted font-medium">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{
                  backgroundColor:
                    INVOICE_ACCENT_PALETTES[invoiceDesign.accentColor]?.primaryHex || "#0f172a",
                }}
              />
              {INVOICE_ACCENT_PALETTES[invoiceDesign.accentColor]?.label || "Classic Charcoal"}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-muted font-medium">
              Title: {invoiceDesign.salesInvoiceTitle || "TAX INVOICE"}
            </span>
          </CardContent>
        )}
      </Card>

      {/* 12-Palette Theme Switcher */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Palette className="w-4 h-4 text-primary" />
            Material Color Scheme (12 Palettes)
          </CardTitle>
          <CardDescription>Default: Himgiri Orange (#f97316)</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {COLOR_SCHEMES.map((scheme) => {
            const active = (theme?.color_scheme || "himgiri") === scheme.id;
            return (
              <button
                key={scheme.id}
                type="button"
                onClick={() => updateTheme.mutate({ color_scheme: scheme.id, radius: theme?.radius ?? 0.5 })}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold transition-all ${
                  active ? "border-primary bg-primary/10" : "border-border hover:bg-muted/40"
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0 border border-black/10"
                  style={{ backgroundColor: scheme.hex }}
                />
                <span className="truncate">{scheme.label}</span>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {/* Watermark */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm flex items-center gap-2">
            <Stamp className="w-4 h-4 text-primary" />
            Global Diagonal Watermark
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span>Enable Security Watermark Overlay</span>
            <Switch checked={wmEnabled} onCheckedChange={setWmEnabled} />
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input value={wmText} onChange={(e) => setWmText(e.target.value)} placeholder="Enter watermark text" className="min-w-0" />
            <Button size="sm" className="sm:shrink-0" onClick={handleSaveWatermark}>Apply</Button>
          </div>
        </CardContent>
      </Card>

      {/* Bulk Data Import, Export & Backup */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-sm flex items-center gap-2">
              <ArrowUpDown className="w-4 h-4 text-primary" />
              Bulk Import, Export &amp; Workspace Backup
            </CardTitle>
            <CardDescription>
              Bulk import/export Products, Sales &amp; Purchase Invoices, Parties, Opening Balances, Khata entries, or download a complete workspace backup.
            </CardDescription>
          </div>
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link to="/import-export">
              <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
              Open Bulk Data Hub
            </Link>
          </Button>
        </CardHeader>
      </Card>

      {/* Team Users & Access */}
      {(isAdminOrManager || !userRole) && (
        <div className="space-y-2">
          <div className="flex items-center justify-end">
            <Link
              to="/users"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Open Full Users &amp; Roles Page →
            </Link>
          </div>
          <UserManagementSection compact />
        </div>
      )}

      {/* B2B Invite Keys */}
      {isPrimarySeller && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              B2B Partner Invite Keys
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <form onSubmit={handleCreateInviteKey} className="flex flex-col sm:flex-row gap-2">
              <Input
                value={newKeyCode}
                onChange={(e) => setNewKeyCode(e.target.value.toUpperCase())}
                placeholder="Enter new invite key code"
                className="min-w-0"
              />
              <Button type="submit" size="sm" className="sm:shrink-0">Create Key</Button>
            </form>
            <div className="space-y-2">
              {inviteKeys.map((k) => (
                <div key={k.id} className="p-2.5 rounded-lg border border-border flex justify-between font-mono">
                  <span className="font-bold">{k.key_code}</span>
                  <span className="text-muted-foreground">
                    Used {k.uses_count}/{k.max_uses}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <CustomizeInvoiceModal
        open={customizeInvoiceOpen}
        onOpenChange={setCustomizeInvoiceOpen}
        orgId={orgId}
        org={org}
      />
    </div>
  );
}
