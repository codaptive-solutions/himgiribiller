import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UserManagementSection } from "@/components/users/UserManagementSection";
import { CreateEditUserModal } from "@/components/users/CreateEditUserModal";
import {
  canAssignOrgRole,
  canManageOrgUsers,
  getOrgRoleLabel,
  type OrgUserRecord,
} from "@/types/users";
import { usersService } from "@/services/usersService";
import type { OrgRole } from "@/hooks/useOrganization";

const { state, mockInvoke } = vi.hoisted(() => ({
  state: {
    role: "store_owner" as OrgRole,
    userId: "user-owner",
    userEmail: "owner@himgiri.test",
  },
  mockInvoke: vi.fn(),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: state.userId,
      email: state.userEmail,
      user_metadata: { full_name: "Rajesh Owner" },
    },
    profile: {
      user_id: state.userId,
      full_name: "Rajesh Owner",
      email: state.userEmail,
      phone: "9599224945",
      company_name: "Himgiri Ladders",
      gstin: "09HFHPB4839F1ZB",
      approval_status: "approved",
      step_rate: 0,
    },
  }),
}));

vi.mock("@/hooks/useOrganization", () => ({
  useOrganization: () => ({
    org: {
      id: "org-test-1",
      name: "Himgiri Ladders",
    },
    orgId: "org-test-1",
    userRole: state.role,
    isAdminOrManager: ["store_owner", "admin", "manager"].includes(state.role),
    isPrimarySeller: true,
  }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: false,
  supabase: {
    functions: {
      invoke: mockInvoke,
    },
  },
  createEphemeralSupabaseClient: vi.fn(),
}));

describe("User Management & Roles", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    state.role = "store_owner";
    state.userId = "user-owner";
    state.userEmail = "owner@himgiri.test";
  });

  it("enforces role permissions and assignment hierarchy", () => {
    expect(canManageOrgUsers("store_owner")).toBe(true);
    expect(canManageOrgUsers("admin")).toBe(true);
    expect(canManageOrgUsers("manager")).toBe(false);
    expect(canManageOrgUsers("accountant")).toBe(false);
    expect(canManageOrgUsers("b2b_partner")).toBe(false);

    expect(canAssignOrgRole("store_owner", "store_owner")).toBe(true);
    expect(canAssignOrgRole("admin", "store_owner")).toBe(false);
    expect(canAssignOrgRole("admin", "manager")).toBe(true);
    expect(canAssignOrgRole("admin", "accountant")).toBe(true);
    expect(canAssignOrgRole("manager", "accountant")).toBe(false);

    expect(getOrgRoleLabel("accountant")).toBe("Accountant");
    expect(getOrgRoleLabel("store_owner")).toBe("Store Owner");
  });

  it("validates and manages users locally via usersService", async () => {
    await expect(
      usersService.createUser("org-test-1", {
        fullName: "",
        email: "bad",
        password: "123",
        role: "accountant",
      })
    ).rejects.toThrow(/full name/i);

    await expect(
      usersService.createUser("org-test-1", {
        fullName: "Neha",
        email: "not-an-email",
        password: "password1",
        role: "accountant",
      })
    ).rejects.toThrow(/valid email/i);

    await expect(
      usersService.createUser("org-test-1", {
        fullName: "Neha",
        email: "neha@himgiri.test",
        password: "123",
        role: "accountant",
      })
    ).rejects.toThrow(/at least 6/i);

    const created = await usersService.createUser(
      "org-test-1",
      {
        fullName: "Neha Gupta",
        email: "NEHA@himgiri.test",
        phone: "9811122233",
        password: "secret123",
        role: "accountant",
      },
      { userId: "user-owner", email: "owner@himgiri.test", role: "store_owner" }
    );

    expect(created.user.email).toBe("neha@himgiri.test");
    expect(created.user.role).toBe("accountant");

    await expect(
      usersService.createUser("org-test-1", {
        fullName: "Neha Duplicate",
        email: "neha@himgiri.test",
        password: "secret123",
        role: "manager",
      })
    ).rejects.toThrow(/already exists/i);

    const list = await usersService.listUsers("org-test-1");
    expect(list.some((u) => u.email === "neha@himgiri.test")).toBe(true);

    const updated = await usersService.updateUser("org-test-1", created.user.userId, {
      role: "manager",
      isActive: false,
    });
    expect(updated.role).toBe("manager");
    expect(updated.isActive).toBe(false);

    await usersService.removeUser("org-test-1", created.user.userId);
    const afterRemove = await usersService.listUsers("org-test-1");
    expect(afterRemove.some((u) => u.userId === created.user.userId)).toBe(false);
  });

  it("allows store owner to create, search, deactivate, and remove team users in UI", async () => {
    render(
      <MemoryRouter>
        <UserManagementSection showRoleGuide />
      </MemoryRouter>
    );

    expect(await screen.findByText("Rajesh Owner")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();

    // Open Add User modal
    fireEvent.click(screen.getByRole("button", { name: /add user/i }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.change(within(dialog).getByPlaceholderText("e.g. Ankit Sharma"), {
      target: { value: "Ankit Accountant" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText("e.g. 9876543210"), {
      target: { value: "9876501234" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText("e.g. accounts@company.com"), {
      target: { value: "ankit@himgiri.test" },
    });
    fireEvent.change(within(dialog).getByPlaceholderText("Minimum 6 characters"), {
      target: { value: "pass1234" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /create user/i }));

    await waitFor(() => {
      expect(screen.getByText("Ankit Accountant")).toBeInTheDocument();
      expect(screen.getByText("ankit@himgiri.test")).toBeInTheDocument();
    });

    // Deactivate and reactivate user
    fireEvent.click(screen.getByRole("button", { name: /deactivate/i }));
    await waitFor(() => {
      expect(screen.getByText("Inactive")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /activate/i }));
    await waitFor(() => {
      expect(screen.queryByText("Inactive")).not.toBeInTheDocument();
    });

    // Search filter works
    fireEvent.change(
      screen.getByPlaceholderText(/search users by name, email, phone, or role/i),
      { target: { value: "ankit" } }
    );
    expect(screen.getByText("Ankit Accountant")).toBeInTheDocument();
    expect(screen.queryByText("Rajesh Owner")).not.toBeInTheDocument();

    // Remove user with confirmation dialog
    fireEvent.click(screen.getByRole("button", { name: /remove ankit accountant/i }));
    const confirmDialog = await screen.findByRole("dialog");
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /^delete$/i }));

    await waitFor(() => {
      expect(screen.queryByText("Ankit Accountant")).not.toBeInTheDocument();
    });
  }, 15000);

  it("hides user management actions for non-admin roles and restricts admin from assigning store_owner", async () => {
    state.role = "manager";

    const { rerender } = render(
      <MemoryRouter>
        <UserManagementSection />
      </MemoryRouter>
    );

    await screen.findByText("Rajesh Owner");
    expect(screen.queryByRole("button", { name: /add user/i })).not.toBeInTheDocument();

    // Admin creating a user cannot select Store Owner role
    state.role = "admin";
    const dummyOwner: OrgUserRecord | null = null;
    rerender(
      <MemoryRouter>
        <CreateEditUserModal
          open={true}
          onOpenChange={vi.fn()}
          orgId="org-test-1"
          orgName="Himgiri Ladders"
          actor={{ userId: "admin-1", role: "admin" }}
          userToEdit={dummyOwner}
        />
      </MemoryRouter>
    );

    const modal = await screen.findByRole("dialog");
    expect(within(modal).queryByText("Store Owner")).not.toBeInTheDocument();
  });
});
