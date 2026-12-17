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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { OrgData } from "@/hooks/useOrganization";
import {
  isStoreLitreRateEnabled,
  isStoreStepRateEnabled,
  readActiveBrandSnapshot,
} from "@/config/brand";
import {
  buildStorePortalUrl,
  normalizeCustomDomain,
  slugifyBrandSlug,
} from "@/utils/storeBrandUrl";
import { usersService, type ActorUserContext } from "@/services/usersService";
import type { StoreOwnerRecord } from "@/types/users";
import { toast } from "sonner";
import {
  Building2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
} from "lucide-react";

interface CreateStoreOwnerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stores: OrgData[];
  actor?: ActorUserContext;
  ownerToEdit?: StoreOwnerRecord | null;
  onSaved?: () => void;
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

export function CreateStoreOwnerModal({
  open,
  onOpenChange,
  stores,
  actor,
  ownerToEdit = null,
  onSaved,
}: CreateStoreOwnerModalProps) {
  const isEditing = Boolean(ownerToEdit);
  const [mode, setMode] = useState<"new_store" | "existing_store">("new_store");
  const [selectedOrgId, setSelectedOrgId] = useState("");

  // New / edited store fields
  const [storeName, setStoreName] = useState("");
  const [storeLegalName, setStoreLegalName] = useState("");
  const [storeGstin, setStoreGstin] = useState("");
  const [brandSlug, setBrandSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [customDomain, setCustomDomain] = useState("");
  const [storePhone, setStorePhone] = useState("");
  const [storeAddress, setStoreAddress] = useState("");
  const [businessType, setBusinessType] = useState("Wholesale & Retail");
  const [enableStepRate, setEnableStepRate] = useState(false);
  const [enableLitreRate, setEnableLitreRate] = useState(false);

  // Store Owner fields
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setShowPassword(false);
    setOwnerPassword("");
    if (ownerToEdit) {
      setMode("existing_store");
      setSelectedOrgId(ownerToEdit.orgId);
      setStoreName(ownerToEdit.storeName || "");
      setStoreGstin(ownerToEdit.storeGstin || "");
      setBrandSlug(ownerToEdit.brandSlug || "");
      setCustomDomain(ownerToEdit.customDomain || "");
      setSlugTouched(true);
      setOwnerName(ownerToEdit.fullName || "");
      setOwnerEmail(ownerToEdit.email || "");
      setOwnerPhone(ownerToEdit.phone || "");
      setIsActive(ownerToEdit.isActive);
      const matchedStore = stores.find((s) => s.id === ownerToEdit.orgId);
      setEnableStepRate(
        typeof ownerToEdit.storeEnableStepRate === "boolean"
          ? ownerToEdit.storeEnableStepRate
          : isStoreStepRateEnabled(matchedStore)
      );
      setEnableLitreRate(
        typeof ownerToEdit.storeEnableLitreRate === "boolean"
          ? ownerToEdit.storeEnableLitreRate
          : isStoreLitreRateEnabled(matchedStore)
      );
    } else {
      setMode("new_store");
      setSelectedOrgId(stores[0]?.id || "");
      setStoreName("");
      setStoreLegalName("");
      setStoreGstin("");
      setBrandSlug("");
      setCustomDomain("");
      setSlugTouched(false);
      setStorePhone("");
      setStoreAddress("");
      setBusinessType("Wholesale & Retail");
      setOwnerName("");
      setOwnerEmail("");
      setOwnerPhone("");
      setIsActive(true);
      setEnableStepRate(false);
      setEnableLitreRate(false);
    }
  }, [open, ownerToEdit, stores]);

  useEffect(() => {
    if (!open || isEditing || mode !== "existing_store" || !selectedOrgId) return;
    const matched = stores.find((s) => s.id === selectedOrgId);
    if (!matched) return;
    setEnableStepRate(isStoreStepRateEnabled(matched));
    setEnableLitreRate(isStoreLitreRateEnabled(matched));
  }, [open, isEditing, mode, selectedOrgId, stores]);

  const handleCopyCredentials = async () => {
    if (!ownerEmail.trim() || !ownerPassword) return;
    const appName = readActiveBrandSnapshot().store_name?.trim() || "Workspace";
    const text = `${appName} Store Owner Login (${storeName || "Store"})\nEmail: ${ownerEmail
      .trim()
      .toLowerCase()}\nPassword: ${ownerPassword}\nRole: Store Owner`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Store Owner login credentials copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const canSubmit =
    !saving &&
    ownerName.trim().length > 0 &&
    (isEditing
      ? (!ownerPassword || ownerPassword.length >= 6) && storeName.trim().length > 0
      : ownerEmail.trim().length > 0 &&
        ownerPassword.length >= 6 &&
        (mode === "new_store" ? storeName.trim().length > 0 : Boolean(selectedOrgId)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (isEditing && ownerToEdit) {
        await usersService.updateStoreOwner(ownerToEdit.orgId, ownerToEdit.userId, {
          fullName: ownerName.trim(),
          phone: ownerPhone.trim(),
          isActive,
          storeName: storeName.trim(),
          storeGstin: storeGstin.trim().toUpperCase(),
          brandSlug: slugifyBrandSlug(brandSlug),
          customDomain: normalizeCustomDomain(customDomain),
          enableStepRate,
          enableLitreRate,
          ...(ownerPassword ? { newPassword: ownerPassword } : {}),
        });
        toast.success(`Updated Store Owner "${ownerName.trim()}"`);
        onSaved?.();
        onOpenChange(false);
        return;
      }

      const targetStore = stores.find((s) => s.id === selectedOrgId);
      const res = await usersService.createStoreOwner(
        {
          mode,
          orgId: mode === "existing_store" ? selectedOrgId : undefined,
          storeName: mode === "new_store" ? storeName.trim() : targetStore?.name,
          storeLegalName: storeLegalName.trim() || undefined,
          storeGstin: storeGstin.trim().toUpperCase() || undefined,
          brandSlug: slugifyBrandSlug(brandSlug) || undefined,
          customDomain: normalizeCustomDomain(customDomain) || undefined,
          storePhone: storePhone.trim() || undefined,
          storeAddress: storeAddress.trim() || undefined,
          businessType: businessType.trim() || undefined,
          enableStepRate,
          enableLitreRate,
          ownerName: ownerName.trim(),
          ownerEmail: ownerEmail.trim(),
          ownerPhone: ownerPhone.trim(),
          ownerPassword,
        },
        actor
      );
      toast.success(
        res.attachedExisting
          ? `Assigned "${res.storeOwner.fullName}" as Store Owner of ${res.storeOwner.storeName}.`
          : `Created Store "${res.storeOwner.storeName}" & Store Owner "${res.storeOwner.fullName}".`
      );
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save Store Owner");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[92dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-4 sm:px-5 py-3.5 border-b border-border shrink-0">
          <DialogTitle className="text-base font-bold flex items-center gap-2 pr-6">
            <Crown className="w-4 h-4 text-purple-600 shrink-0" />
            {isEditing ? "Edit Store Owner & Store" : "Create / Assign Store Owner"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isEditing
              ? `Update Store Owner account and store metadata for ${ownerToEdit?.storeName}.`
              : "Provision a brand-new Store Owner with their own store organization, or assign a Store Owner to an existing store."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
            {!isEditing && (
              <Tabs
                value={mode}
                onValueChange={(v) => setMode(v as "new_store" | "existing_store")}
              >
                <TabsList className="grid w-full grid-cols-2 h-auto p-1">
                  <TabsTrigger value="new_store" className="text-xs py-1.5">
                    Create New Store + Owner
                  </TabsTrigger>
                  <TabsTrigger
                    value="existing_store"
                    disabled={stores.length === 0}
                    className="text-xs py-1.5"
                  >
                    Assign to Existing Store
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            {/* Store Section */}
            <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
              <p className="font-bold text-foreground flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                Store / Organization Details
              </p>

              {!isEditing && mode === "existing_store" ? (
                <div className="space-y-1.5">
                  <Label>Select Target Store *</Label>
                  <Select value={selectedOrgId} onValueChange={setSelectedOrgId}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Choose a store..." />
                    </SelectTrigger>
                    <SelectContent>
                      {stores.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name} {s.gstin ? `(${s.gstin})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>Store / Brand Name *</Label>
                    <Input
                      required
                      value={storeName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStoreName(val);
                        if (!slugTouched) {
                          setBrandSlug(slugifyBrandSlug(val));
                        }
                      }}
                      placeholder="e.g. Bharat Hardware Hub"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Store GSTIN</Label>
                    <Input
                      value={storeGstin}
                      onChange={(e) => setStoreGstin(e.target.value.toUpperCase())}
                      placeholder="15-digit GSTIN (optional)"
                      className="h-9 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="flex items-center gap-1">
                      <Link2 className="w-3 h-3 text-primary" />
                      Custom Store URL Slug
                    </Label>
                    <div className="flex items-center">
                      <span className="h-9 px-2 rounded-l-md border border-r-0 border-input bg-muted/60 flex items-center text-[11px] font-mono text-muted-foreground">
                        /s/
                      </span>
                      <Input
                        value={brandSlug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setBrandSlug(slugifyBrandSlug(e.target.value));
                        }}
                        placeholder="e.g. bharat-hardware"
                        className="h-9 rounded-l-none text-xs font-mono"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label>Custom Domain (Optional)</Label>
                    <Input
                      value={customDomain}
                      onChange={(e) => setCustomDomain(e.target.value)}
                      onBlur={() => setCustomDomain((prev) => normalizeCustomDomain(prev))}
                      placeholder="e.g. billing.bharathardware.in"
                      className="h-9 text-xs font-mono"
                    />
                  </div>
                  {(brandSlug || customDomain) && (
                    <div className="sm:col-span-2 rounded-lg bg-primary/5 border border-primary/20 px-2.5 py-1.5 text-[11px] font-mono text-foreground truncate">
                      Portal URL:{" "}
                      <span className="font-bold text-primary">
                        {buildStorePortalUrl({ brandSlug, customDomain })}
                      </span>
                    </div>
                  )}
                  {!isEditing && (
                    <>
                      <div className="space-y-1">
                        <Label>Legal Entity Name</Label>
                        <Input
                          value={storeLegalName}
                          onChange={(e) => setStoreLegalName(e.target.value)}
                          placeholder="Same as store name if blank"
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Business Phone</Label>
                        <Input
                          value={storePhone}
                          onChange={(e) => setStorePhone(e.target.value)}
                          placeholder="10-digit store phone"
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <Label>Store Address</Label>
                        <Input
                          value={storeAddress}
                          onChange={(e) => setStoreAddress(e.target.value)}
                          placeholder="Full registered address"
                          className="h-9 text-xs"
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Store Owner Account Section */}
            <div className="p-3.5 rounded-xl border border-border space-y-3">
              <p className="font-bold text-foreground flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5 text-purple-600" />
                Store Owner Credentials
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Owner Full Name *</Label>
                  <Input
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Vikram Malhotra"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Owner Phone</Label>
                  <Input
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    placeholder="e.g. 9810011223"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Owner Email *</Label>
                  <Input
                    type="email"
                    required
                    disabled={isEditing}
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="e.g. vikram@bharathardware.in"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-primary" />
                      {isEditing ? "Reset Password (Optional)" : "Password *"}
                    </Label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setOwnerPassword(generateStrongPassword());
                          setShowPassword(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Generate
                      </button>
                      {ownerEmail.trim() && ownerPassword.length >= 6 && (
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
                      minLength={isEditing && !ownerPassword ? undefined : 6}
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder={
                        isEditing ? "Leave blank to keep existing password" : "Minimum 6 characters"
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
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
                <div>
                  <p className="font-semibold text-foreground">
                    Store Pricing Features (Tool Admin)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Grant or revoke ladder Per-Step Rate and tank Per-Litre Rate pricing for this store.
                  </p>
                </div>
                <div className="flex items-center justify-between gap-3 pt-1">
                  <div>
                    <p className="font-medium text-foreground">Per-Step Rate (Ladders)</p>
                    <p className="text-[11px] text-muted-foreground">
                      Enables customer ₹/step rate overrides, ladder step pricing, and step bulk columns.
                    </p>
                  </div>
                  <Switch
                    checked={enableStepRate}
                    onCheckedChange={setEnableStepRate}
                    aria-label="Enable Per-Step Rate"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 pt-1 border-t border-border/60">
                  <div>
                    <p className="font-medium text-foreground">Per-Litre Rate (Water Tanks)</p>
                    <p className="text-[11px] text-muted-foreground">
                      Enables Water Tank items, customer ₹/Litre rate pricing, and litre billing columns.
                    </p>
                  </div>
                  <Switch
                    checked={enableLitreRate}
                    onCheckedChange={setEnableLitreRate}
                    aria-label="Enable Per-Litre Rate"
                  />
                </div>
              </div>

              {isEditing && (
                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/20 px-3 py-2">
                  <div>
                    <p className="font-semibold text-foreground">Store Owner Active</p>
                    <p className="text-[11px] text-muted-foreground">
                      Suspend or restore this Store Owner&apos;s access to their store.
                    </p>
                  </div>
                  <Switch checked={isActive} onCheckedChange={setIsActive} />
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="px-4 sm:px-5 py-3 border-t border-border bg-muted/10 flex-row items-center justify-between gap-2 shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
              {isEditing ? "Save Store Owner" : "Create Store Owner"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
