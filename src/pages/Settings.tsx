import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { UserManagementSection } from "@/components/users/UserManagementSection";
import { BrandingStudio } from "@/components/settings/BrandingStudio";
import { CustomizeInvoiceModal } from "@/components/invoices/CustomizeInvoiceModal";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { ArrowUpDown, KeyRound } from "lucide-react";

export default function Settings() {
  const { org, orgId, isPrimarySeller, isAdminOrManager, isToolOwner, userRole, updateOrganization } =
    useOrganization();
  const [customizeInvoiceOpen, setCustomizeInvoiceOpen] = useState(false);

  const [newKeyCode, setNewKeyCode] = useState("");
  const [inviteKeys, setInviteKeys] = useState<any[]>([]);

  useEffect(() => {
    if (!isSupabaseConfigured || (!isPrimarySeller && !isToolOwner)) return;
    supabase
      .from("registration_keys")
      .select("*")
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (data) setInviteKeys(data);
      });
  }, [isPrimarySeller, isToolOwner]);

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
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-black">Branding Studio, Theme, Users &amp; Invite Keys</h1>
        <p className="text-xs text-muted-foreground">
          Edit your complete branding from scratch, configure workspace colors &amp; business details, manage team users, and issue B2B partner invite keys.
        </p>
      </div>

      {/* Whole Branding Studio */}
      <BrandingStudio
        orgId={orgId}
        org={org}
        onUpdateOrganization={updateOrganization}
        onOpenInvoiceCustomizer={() => setCustomizeInvoiceOpen(true)}
      />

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
      {(isPrimarySeller || isToolOwner) && (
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
