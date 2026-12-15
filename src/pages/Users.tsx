import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { getOrgRoleLabel } from "@/types/users";
import { UserManagementSection } from "@/components/users/UserManagementSection";
import { Badge } from "@/components/ui/badge";
import { UserCog } from "lucide-react";

export default function Users() {
  const { org, userRole } = useOrganization();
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
            <UserCog className="w-5 h-5 text-primary" />
            Users &amp; Access Control
          </h1>
          <p className="text-xs text-muted-foreground">
            Create user accounts, assign billing or management roles, and control access for{" "}
            <span className="font-semibold text-foreground">{org?.name || "your workspace"}</span>.
          </p>
        </div>
        {userRole && (
          <Badge variant="outline" className="w-fit text-xs">
            Your Role: {getOrgRoleLabel(userRole)}
          </Badge>
        )}
      </div>

      <UserManagementSection showRoleGuide initialCreateOpen={openCreateOnLoad} />
    </div>
  );
}
