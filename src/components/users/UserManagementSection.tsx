import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization, type OrgRole } from "@/hooks/useOrganization";
import { usersService } from "@/services/usersService";
import {
  canManageOrgUsers,
  ORG_ROLE_META,
  ORG_ROLE_OPTIONS,
  type OrgUserRecord,
} from "@/types/users";
import { CreateEditUserModal } from "@/components/users/CreateEditUserModal";
import { DeleteConfirmDialog } from "@/components/common/DeleteConfirmDialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  CheckCircle2,
  Loader2,
  Mail,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";

interface UserManagementSectionProps {
  compact?: boolean;
  showRoleGuide?: boolean;
  initialCreateOpen?: boolean;
}

function getInitials(name: string, email: string): string {
  const source = (name || email || "U").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function UserManagementSection({
  compact = false,
  showRoleGuide = false,
  initialCreateOpen = false,
}: UserManagementSectionProps) {
  const { user, profile } = useAuth();
  const { org, orgId, userRole } = useOrganization();
  const canManage = canManageOrgUsers(userRole);

  const [users, setUsers] = useState<OrgUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | OrgRole>("all");

  const [modalOpen, setModalOpen] = useState(initialCreateOpen);
  const [editingUser, setEditingUser] = useState<OrgUserRecord | null>(null);
  const [userToRemove, setUserToRemove] = useState<OrgUserRecord | null>(null);
  const [removing, setRemoving] = useState(false);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  const actorContext = useMemo(
    () => ({
      userId: user?.id || null,
      email: user?.email || profile?.email || null,
      fullName: profile?.full_name || (user?.user_metadata?.full_name as string | undefined) || null,
      phone: profile?.phone || null,
      role: userRole,
      orgName: org?.name || null,
    }),
    [
      user?.id,
      user?.email,
      user?.user_metadata?.full_name,
      profile?.email,
      profile?.full_name,
      profile?.phone,
      userRole,
      org?.name,
    ]
  );

  const actorRef = useRef(actorContext);
  actorRef.current = actorContext;

  const loadUsers = useCallback(async () => {
    if (!orgId) {
      setUsers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await usersService.listUsers(orgId, actorRef.current);
      setUsers(list);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (!orgId) return;
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ orgId?: string }>).detail;
      if (!detail?.orgId || detail.orgId === orgId) {
        void loadUsers();
      }
    };
    window.addEventListener("himgiri_org_users_changed", onChanged);
    return () => window.removeEventListener("himgiri_org_users_changed", onChanged);
  }, [orgId, loadUsers]);

  useEffect(() => {
    if (initialCreateOpen && canManage) {
      setEditingUser(null);
      setModalOpen(true);
    }
  }, [initialCreateOpen, canManage]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (!q) return true;
      const roleLabel = ORG_ROLE_META[u.role]?.label.toLowerCase() || "";
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        roleLabel.includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const stats = useMemo(() => {
    const activeCount = users.filter((u) => u.isActive).length;
    const ownerCount = users.filter((u) => u.isActive && u.role === "store_owner").length;
    const adminOrMgrCount = users.filter(
      (u) =>
        u.isActive &&
        ["tool_owner", "store_owner", "admin", "manager"].includes(u.role)
    ).length;
    return { total: users.length, activeCount, ownerCount, adminOrMgrCount };
  }, [users]);

  const handleToggleActive = async (target: OrgUserRecord) => {
    if (!orgId) return;
    if (target.userId === user?.id && target.isActive) {
      toast.error("You cannot deactivate your own active account.");
      return;
    }
    if (target.role === "store_owner" && target.isActive && stats.ownerCount <= 1) {
      toast.error("At least one active Store Owner is required.");
      return;
    }

    setTogglingUserId(target.userId);
    try {
      await usersService.updateUser(orgId, target.userId, { isActive: !target.isActive });
      toast.success(
        target.isActive
          ? `Deactivated "${target.fullName}"`
          : `Reactivated "${target.fullName}"`
      );
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update user status");
    } finally {
      setTogglingUserId(null);
    }
  };

  const handleConfirmRemove = async () => {
    if (!orgId || !userToRemove) return;
    setRemoving(true);
    try {
      await usersService.removeUser(orgId, userToRemove.userId);
      toast.success(`Removed "${userToRemove.fullName}" from ${org?.name || "organization"}`);
      setUserToRemove(null);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove user");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                Team Users &amp; Role Access
                <Badge variant="secondary" className="text-[10px]">
                  {stats.activeCount} Active / {stats.total} Total
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Add staff, accountants, managers, or admins to {org?.name || "this workspace"} with
                role-based access.
              </CardDescription>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadUsers()}
                disabled={loading}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Refresh</span>
              </Button>
              {canManage && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingUser(null);
                    setModalOpen(true);
                  }}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add User
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 text-xs">
          {!compact && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
                <div>
                  <p className="text-[11px] text-muted-foreground">Total Team Users</p>
                  <p className="text-lg font-black">{stats.total}</p>
                </div>
                <Users className="w-5 h-5 text-primary" />
              </div>
              <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
                <div>
                  <p className="text-[11px] text-muted-foreground">Active Accounts</p>
                  <p className="text-lg font-black text-emerald-600">{stats.activeCount}</p>
                </div>
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="rounded-xl border border-border bg-muted/20 p-3 flex items-center justify-between">
                <div>
                  <p className="text-[11px] text-muted-foreground">Owners, Admins &amp; Managers</p>
                  <p className="text-lg font-black">{stats.adminOrMgrCount}</p>
                </div>
                <ShieldCheck className="w-5 h-5 text-primary" />
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users by name, email, phone, or role..."
                className="h-9 pl-8 text-xs"
              />
            </div>
            <Select
              value={roleFilter}
              onValueChange={(val) => setRoleFilter(val as "all" | OrgRole)}
            >
              <SelectTrigger className="h-9 sm:w-44 text-xs">
                <SelectValue placeholder="Filter by role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Roles</SelectItem>
                {ORG_ROLE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {loadError && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-destructive">
              {loadError}
            </div>
          )}

          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading team users...</span>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground space-y-2 border border-dashed border-border rounded-xl">
              <p className="font-medium text-foreground">
                {users.length === 0 ? "No users found in this workspace yet." : "No users match your search."}
              </p>
              {canManage && users.length === 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingUser(null);
                    setModalOpen(true);
                  }}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Create First Team User
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {filteredUsers.map((u) => {
                const roleMeta = ORG_ROLE_META[u.role] || ORG_ROLE_META.accountant;
                const isSelf = Boolean(user?.id && u.userId === user.id);
                const isSoleOwner = u.role === "store_owner" && u.isActive && stats.ownerCount <= 1;
                const canModifyTarget =
                  canManage &&
                  !(u.role === "tool_owner" && userRole && userRole !== "tool_owner") &&
                  !(
                    u.role === "store_owner" &&
                    userRole &&
                    userRole !== "store_owner" &&
                    userRole !== "tool_owner"
                  );

                return (
                  <div
                    key={u.membershipId || u.userId}
                    className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card hover:bg-muted/20 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                        {getInitials(u.fullName, u.email)}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-sm text-foreground truncate">
                            {u.fullName}
                          </span>
                          {isSelf && (
                            <Badge variant="outline" className="text-[10px]">
                              You
                            </Badge>
                          )}
                          <Badge variant="outline" className={`text-[10px] ${roleMeta.badgeClass}`}>
                            {roleMeta.label}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={
                              u.isActive
                                ? "text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                : "text-[10px] bg-muted text-muted-foreground"
                            }
                          >
                            {u.isActive ? "Active" : "Inactive"}
                          </Badge>
                          {u.pendingEmailConfirmation && (
                            <Badge
                              variant="outline"
                              className="text-[10px] bg-amber-500/10 text-amber-700 border-amber-500/30"
                            >
                              Awaiting Email Confirm
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
                          {u.email && (
                            <span className="inline-flex items-center gap-1 truncate">
                              <Mail className="w-3 h-3 shrink-0" />
                              {u.email}
                            </span>
                          )}
                          {u.phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3 shrink-0" />
                              {u.phone}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {canModifyTarget && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => {
                            setEditingUser(u);
                            setModalOpen(true);
                          }}
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </Button>
                        {!isSelf && !isSoleOwner && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 text-xs"
                              disabled={togglingUserId === u.userId}
                              onClick={() => void handleToggleActive(u)}
                            >
                              {u.isActive ? (
                                <>
                                  <UserX className="w-3 h-3 text-amber-600" />
                                  Deactivate
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3 h-3 text-emerald-600" />
                                  Activate
                                </>
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Remove ${u.fullName}`}
                              className="h-8 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setUserToRemove(u)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remove
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {showRoleGuide && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Role Permissions Overview</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {ORG_ROLE_OPTIONS.map((opt) => (
              <div key={opt.value} className="rounded-xl border border-border p-3 space-y-1">
                <Badge variant="outline" className={`text-[10px] ${opt.badgeClass}`}>
                  {opt.label}
                </Badge>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {opt.shortDesc}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <CreateEditUserModal
        open={modalOpen}
        onOpenChange={(next) => {
          setModalOpen(next);
          if (!next) setEditingUser(null);
        }}
        orgId={orgId}
        orgName={org?.name}
        actor={actorContext}
        userToEdit={editingUser}
        onSaved={() => {
          void loadUsers();
        }}
      />

      <DeleteConfirmDialog
        open={Boolean(userToRemove)}
        onOpenChange={(next) => !next && setUserToRemove(null)}
        title={`Remove "${userToRemove?.fullName || ""}"?`}
        description={`This will revoke access for ${userToRemove?.email || "this user"} in ${org?.name || "this workspace"}. Their past invoices and ledger entries remain intact.`}
        deleting={removing}
        onConfirm={handleConfirmRemove}
      />
    </div>
  );
}
