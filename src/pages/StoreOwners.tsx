import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { getOrgRoleLabel } from "@/types/users";
import { StoreOwnerManagementSection } from "@/components/users/StoreOwnerManagementSection";
import { Badge } from "@/components/ui/badge";
import { Crown } from "lucide-react";

export default function StoreOwners() {
  const { userRole, isToolOwner } = useOrganization();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openCreateOnLoad, setOpenCreateOnLoad] = useState(false);

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setOpenCreateOnLoad(true);
      const next = new URLSearchParams(searchParams);
      next.delete("new");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Crown className="w-5 h-5 text-purple-600" />
            Store Owners Management
          </h1>
          <p className="text-xs text-muted-foreground">
            Create new stores with Store Owner credentials, assign owners to existing stores, and
            control store owner accounts across your tool.
          </p>
        </div>
        {(isToolOwner || userRole) && (
          <Badge variant="outline" className="w-fit text-xs bg-purple-500/10 text-purple-700 border-purple-500/30">
            Role: {isToolOwner ? "Tool Owner" : getOrgRoleLabel(userRole)}
          </Badge>
        )}
      </div>

      <StoreOwnerManagementSection initialCreateOpen={openCreateOnLoad} />
    </div>
  );
}
