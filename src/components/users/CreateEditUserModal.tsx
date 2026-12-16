import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { readActiveBrandSnapshot } from "@/config/brand";
import type { OrgRole } from "@/hooks/useOrganization";
import { usersService, type ActorUserContext } from "@/services/usersService";
import {
  canAssignOrgRole,
  ORG_ROLE_META,
  ORG_ROLE_OPTIONS,
  type OrgUserRecord,
} from "@/types/users";
import { toast } from "sonner";
import { Copy, Eye, EyeOff, KeyRound, Loader2, RefreshCw, Shield, UserPlus } from "lucide-react";

interface CreateEditUserModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string | null;
  orgName?: string | null;
  actor?: ActorUserContext;
  userToEdit?: OrgUserRecord | null;
  onSaved?: (user: OrgUserRecord) => void;
}

function generateStrongPassword(length = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#!";
  const bytes = new Uint32Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * chars.length);
  }
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function CreateEditUserModal({
  open,
  onOpenChange,
  orgId,
  orgName,
  actor,
  userToEdit = null,
  onSaved,
}: CreateEditUserModalProps) {
  const isEditing = Boolean(userToEdit);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<OrgRole>("accountant");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setShowPassword(false);
    setPassword("");
    if (userToEdit) {
      setFullName(userToEdit.fullName || "");
      setEmail(userToEdit.email || "");
      setPhone(userToEdit.phone || "");
      setRole(userToEdit.role || "accountant");
      setIsActive(userToEdit.isActive);
    } else {
      setFullName("");
      setEmail("");
      setPhone("");
      setRole("accountant");
      setIsActive(true);
    }
  }, [open, userToEdit]);

  const roleMeta = ORG_ROLE_META[role];
  const assignableRoles = ORG_ROLE_OPTIONS.filter(
    (opt) => canAssignOrgRole(actor?.role, opt.value) || userToEdit?.role === opt.value
  );

  const canSubmit =
    !saving &&
    fullName.trim().length > 0 &&
    (isEditing
      ? !password || password.length >= 6
      : email.trim().length > 0 && password.length >= 6);

  const handleCopyCredentials = async () => {
    if (!email.trim() || !password) return;
    const brandName = readActiveBrandSnapshot().store_name?.trim() || orgName || "Workspace";
    const text = `${brandName} Login (${orgName || "Workspace"})\nEmail: ${email.trim().toLowerCase()}\nPassword: ${password}\nRole: ${roleMeta.label}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Login credentials copied to clipboard");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const handleSubmit = async (keepOpenAfterCreate: boolean) => {
    if (!orgId) {
      toast.error("No active organization selected");
      return;
    }
    if (!fullName.trim()) {
      toast.error("Full name is required");
      return;
    }
    if (!isEditing && !email.trim()) {
      toast.error("Email address is required");
      return;
    }
    if ((!isEditing || password.length > 0) && password.length < 6) {
      toast.error("Password must be at least 6 characters");
      return;
    }

    setSaving(true);
    try {
      if (isEditing && userToEdit) {
        const updated = await usersService.updateUser(orgId, userToEdit.userId, {
          fullName: fullName.trim(),
          phone: phone.trim(),
          role,
          isActive,
          ...(password ? { newPassword: password } : {}),
        });
        toast.success(`Updated user "${updated.fullName}"`);
        onSaved?.(updated);
        onOpenChange(false);
        return;
      }

      const res = await usersService.createUser(
        orgId,
        {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          role,
        },
        { ...actor, orgName }
      );

      if (res.pendingEmailConfirmation) {
        toast.success(
          `User "${res.user.fullName}" created. Ask them to confirm their email before signing in.`
        );
      } else if (res.attachedExisting) {
        toast.success(
          `Added existing account "${res.user.fullName}" to ${orgName || "this workspace"} as ${roleMeta.label}.`
        );
      } else {
        toast.success(`User "${res.user.fullName}" created and ready to sign in.`);
      }

      onSaved?.(res.user);
      if (keepOpenAfterCreate) {
        setFullName("");
        setEmail("");
        setPhone("");
        setPassword("");
        setRole("accountant");
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save user");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border shrink-0">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-primary" />
            {isEditing ? "Edit Team User" : "Add / Create User"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isEditing
              ? `Update role, profile details, or access status for ${userToEdit?.fullName}.`
              : `Create a user account for ${orgName || "your organization"} and assign their access role.`}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit(false);
          }}
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
        >
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[11px] font-medium">
                  Full Name<span className="text-destructive">*</span>
                </Label>
                <Input
                  required
                  autoFocus
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ankit Sharma"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-[11px] font-medium">Phone Number</Label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-medium">
                Email Address<span className="text-destructive">*</span>
              </Label>
              <Input
                type="email"
                required
                disabled={isEditing}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. accounts@company.com"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-medium flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-primary" />
                User Role<span className="text-destructive">*</span>
              </Label>
              <Select
                value={role}
                onValueChange={(val) => setRole(val as OrgRole)}
                disabled={
                  isEditing &&
                  Boolean(actor?.role) &&
                  ((userToEdit?.role === "tool_owner" && actor?.role !== "tool_owner") ||
                    (userToEdit?.role === "store_owner" &&
                      actor?.role !== "store_owner" &&
                      actor?.role !== "tool_owner"))
                }
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {assignableRoles.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {roleMeta && (
                <p className="text-[11px] text-muted-foreground rounded-lg bg-muted/40 border border-border px-3 py-2">
                  <span className="font-semibold text-foreground">{roleMeta.label}:</span>{" "}
                  {roleMeta.shortDesc}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[11px] font-medium flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-primary" />
                  {isEditing ? "New Password (Optional)" : "Password"}
                  {!isEditing && <span className="text-destructive">*</span>}
                </Label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPassword(generateStrongPassword());
                      setShowPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Generate
                  </button>
                  {email.trim() && password.length >= 6 && (
                    <button
                      type="button"
                      onClick={() => void handleCopyCredentials()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  required={!isEditing}
                  minLength={isEditing && !password ? undefined : 6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    isEditing
                      ? "Leave blank to keep existing password"
                      : "Minimum 6 characters"
                  }
                  className="h-9 pr-9 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isEditing && (
              <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-3.5 py-2.5">
                <div>
                  <p className="font-semibold text-foreground">Active Account</p>
                  <p className="text-[11px] text-muted-foreground">
                    Inactive users cannot access this organization workspace.
                  </p>
                </div>
                <Switch
                  checked={isActive}
                  disabled={userToEdit?.userId === actor?.userId}
                  onCheckedChange={setIsActive}
                />
              </div>
            )}
          </div>

          <DialogFooter className="px-5 py-3 border-t border-border bg-muted/10 flex-row items-center justify-between gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <div className="flex items-center gap-2">
              {!isEditing && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canSubmit}
                  onClick={() => void handleSubmit(true)}
                >
                  Save &amp; Add Another
                </Button>
              )}
              <Button type="submit" size="sm" disabled={!canSubmit}>
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isEditing ? "Save Changes" : "Create User"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
