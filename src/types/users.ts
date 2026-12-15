import type { OrgRole } from "@/hooks/useOrganization";

export interface OrgUserRecord {
  membershipId: string;
  userId: string;
  orgId: string;
  fullName: string;
  email: string;
  phone: string;
  role: OrgRole;
  isActive: boolean;
  approvalStatus: "pending" | "approved" | "rejected";
  createdAt: string;
  lastSignInAt?: string | null;
  pendingEmailConfirmation?: boolean;
  isLocalOnly?: boolean;
}

export interface CreateOrgUserInput {
  fullName: string;
  email: string;
  phone?: string;
  password: string;
  role: OrgRole;
}

export interface UpdateOrgUserInput {
  role?: OrgRole;
  isActive?: boolean;
  fullName?: string;
  phone?: string;
  newPassword?: string;
}

export interface OrgRoleMeta {
  value: OrgRole;
  label: string;
  shortDesc: string;
  badgeClass: string;
}

export const ORG_ROLE_OPTIONS: OrgRoleMeta[] = [
  {
    value: "store_owner",
    label: "Store Owner",
    shortDesc: "Full organization control, user management, billing, and settings.",
    badgeClass: "bg-primary/15 text-primary border-primary/30",
  },
  {
    value: "admin",
    label: "Admin",
    shortDesc: "Manage users, billing, catalog, inventory, settings, and B2B network.",
    badgeClass: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30",
  },
  {
    value: "manager",
    label: "Manager",
    shortDesc: "Create bills, manage stock & inward requests, update settings, view team.",
    badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  {
    value: "accountant",
    label: "Accountant",
    shortDesc: "Create invoices, manage purchases, Khata ledger, and GST reports.",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  {
    value: "b2b_partner",
    label: "B2B Partner",
    shortDesc: "Access B2B network invoices and wholesale partner workflows.",
    badgeClass: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  },
];

export const ORG_ROLE_META: Record<OrgRole, OrgRoleMeta> = ORG_ROLE_OPTIONS.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<OrgRole, OrgRoleMeta>
);

export function canManageOrgUsers(role: OrgRole | null | undefined): boolean {
  return !role || role === "store_owner" || role === "admin";
}

export function canAssignOrgRole(
  actorRole: OrgRole | null | undefined,
  targetRole: OrgRole
): boolean {
  if (!actorRole || actorRole === "store_owner") return true;
  if (actorRole === "admin") return targetRole !== "store_owner";
  return false;
}

export function getOrgRoleLabel(role: OrgRole | null | undefined): string {
  if (!role) return "Member";
  return ORG_ROLE_META[role]?.label || role;
}
