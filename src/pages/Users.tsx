import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { getOrgRoleLabel } from "@/types/users";
import { UserManagementSection } from "@/components/users/UserManagementSection";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Crown, UserCog, Users as UsersIcon } from "lucide-react";

export default function Users() {
  const { org, userRole, isToolOwner } = useOrganization();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openCreateOnLoad, setOpenCreateOnLoad] = useState(false);
  const [tab, setTab] = useState<"team" | "store_owners">("team");

  useEffect(() => {
    const requestedTab = searchParams.get("tab");
    if (requestedTab === "store_owners" && isToolOwner) {
      setTab("store_owners");
    }
    if (searchParams.get("new") === "1") {
      setOpenCreateOnLoad(true);
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, isToolOwner]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <UserCog className="w-5 h-5 text-primary" />
            Users &amp; Access Control
          </h1>
          <p className="text-xs text-muted-foreground">
            Create user accounts, assign billing or management roles, and control access for{" "}
            <span className="font-semibold text-foreground">{org?.name || "your workspace"}</span>.
          </p>
        </div>
        {(isToolOwner || userRole) && (
          <Badge variant="outline" className="w-fit text-xs">
            Your Role: {isToolOwner ? "Tool Owner" : getOrgRoleLabel(userRole)}
          </Badge>
        )}
      </div>

      {isToolOwner ? (
        <Tabs value={tab} onValueChange={(v) => setTab(v as "team" | "store_owners")}>
          <TabsList className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex h-auto p-1">
            <TabsTrigger value="team" className="gap-1.5">
              <UsersIcon className="w-3.5 h-3.5" />
              Team Users
            </TabsTrigger>
            <TabsTrigger value="store_owners" className="gap-1.5">
              <Crown className="w-3.5 h-3.5 text-purple-600" />
              Store Owners
            </TabsTrigger>
          </TabsList>
          <TabsContent value="team" className="mt-4">
            <UserManagementSection showRoleGuide initialCreateOpen={openCreateOnLoad} />
          </TabsContent>
          <TabsContent value="store_owners" className="mt-4">
            <StoreOwnerManagementSection />
          </TabsContent>
        </Tabs>
      ) : (
        <UserManagementSection showRoleGuide initialCreateOpen={openCreateOnLoad} />
      )}
    </div>
  );
}
