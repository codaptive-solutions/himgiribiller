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

export interface StoreOwnerRecord {
  membershipId: string;
  userId: string;
  orgId: string;
  storeName: string;
  storeLegalName?: string;
  storeGstin?: string;
  storePhone?: string;
  brandSlug?: string;
  customDomain?: string;
  customDomainStatus?: "unconfigured" | "pending_verification" | "verified" | "failed";
  customDomainVerificationToken?: string;
  customDomainVerifiedAt?: string | null;
  customDomainDnsTarget?: string | null;
  customDomainLastError?: string | null;
  storeIsPrimarySeller?: boolean;
  storeEnableStepRate?: boolean;
  storeEnableLitreRate?: boolean;
  fullName: string;
  email: string;
  phone: string;
  role: "store_owner";
  isActive: boolean;
  approvalStatus: "pending" | "approved" | "rejected";
  createdAt: string;
  lastSignInAt?: string | null;
  isLocalOnly?: boolean;
}

export interface CreateStoreOwnerInput {
  mode: "new_store" | "existing_store";
  orgId?: string;
  storeName?: string;
  storeLegalName?: string;
  storeGstin?: string;
  storePhone?: string;
  storeEmail?: string;
  storeAddress?: string;
  brandSlug?: string;
  customDomain?: string;
  storeState?: string;
  storeStateCode?: string;
  businessType?: string;
  isPrimarySeller?: boolean;
  enableStepRate?: boolean;
  enableLitreRate?: boolean;
  ownerName: string;
  ownerEmail: string;
  ownerPhone?: string;
  ownerPassword: string;
}

export interface UpdateStoreOwnerInput {
  fullName?: string;
  phone?: string;
  isActive?: boolean;
  newPassword?: string;
  storeName?: string;
  storeGstin?: string;
  brandSlug?: string;
  customDomain?: string;
  enableStepRate?: boolean;
  enableLitreRate?: boolean;
}

export interface OrgRoleMeta {
  value: OrgRole;
  label: string;
  shortDesc: string;
  badgeClass: string;
}

export const ORG_ROLE_OPTIONS: OrgRoleMeta[] = [
  {
    value: "tool_owner",
    label: "Tool Owner",
    shortDesc:
      "Platform super owner. Create and manage stores, Store Owners, white-label branding, and all users.",
    badgeClass: "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30",
  },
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
  return !role || role === "tool_owner" || role === "store_owner" || role === "admin";
}

export function canManageStoreOwners(role: OrgRole | null | undefined): boolean {
  return role === "tool_owner";
}

export function canAssignOrgRole(
  actorRole: OrgRole | null | undefined,
  targetRole: OrgRole
): boolean {
  if (!actorRole || actorRole === "tool_owner") return true;
  if (actorRole === "store_owner") return targetRole !== "tool_owner";
  if (actorRole === "admin") return targetRole !== "tool_owner" && targetRole !== "store_owner";
  return false;
}

export function getOrgRoleLabel(role: OrgRole | null | undefined): string {
  if (!role) return "Member";
  return ORG_ROLE_META[role]?.label || role;
}
