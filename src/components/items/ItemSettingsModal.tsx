import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_INVOICE_QUICK_SETTINGS,
  type InvoiceQuickSettingsValue,
  type ItemBasicSettingsValue,
  type PartyCustomFieldDef,
  type StockValueCalculationMode,
} from "@/hooks/useStoreSettings";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  Cake,
  ExternalLink,
  FileCog,
  IdCard,
  Info,
  Link2,
  Plus,
  TableProperties,
  Trash2,
} from "lucide-react";

export type ItemSettingsTab = "basic" | "custom_field";

interface ItemSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: ItemSettingsTab;
  settings: InvoiceQuickSettingsValue;
  onOpenInvoiceSettings?: () => void;
  onSave: (next: InvoiceQuickSettingsValue) => Promise<void> | void;
  saving?: boolean;
}

const SIDEBAR_TABS: Array<{
  id: ItemSettingsTab;
  label: string;
  icon: typeof FileCog;
}> = [
  { id: "basic", label: "Basic Details", icon: FileCog },
  { id: "custom_field", label: "Custom Field", icon: TableProperties },
];

export function ItemSettingsModal({
  open,
  onOpenChange,
  initialTab = "custom_field",
  settings,
  onOpenInvoiceSettings,
  onSave,
  saving = false,
}: ItemSettingsModalProps) {
  const defaultBasic = DEFAULT_INVOICE_QUICK_SETTINGS.itemTableDetails.itemBasicSettings!;
  const [activeTab, setActiveTab] = useState<ItemSettingsTab>(initialTab);
  const [customFields, setCustomFields] = useState<PartyCustomFieldDef[]>([]);
  const [basicSettings, setBasicSettings] = useState<ItemBasicSettingsValue>(defaultBasic);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setCustomFields(
        (settings.itemTableDetails?.itemCustomFields || []).map((f) => ({ ...f }))
      );
      setBasicSettings({
        ...defaultBasic,
        ...(settings.itemTableDetails?.itemBasicSettings || {}),
      });
    }
  }, [open, initialTab, settings, defaultBasic]);

  const isDirty = useMemo(() => {
    const origFields = settings.itemTableDetails?.itemCustomFields || [];
    const origBasic = {
      ...defaultBasic,
      ...(settings.itemTableDetails?.itemBasicSettings || {}),
    };
    return (
      JSON.stringify(customFields) !== JSON.stringify(origFields) ||
      JSON.stringify(basicSettings) !== JSON.stringify(origBasic)
    );
  }, [customFields, basicSettings, settings, defaultBasic]);

  const addField = () => {
    setCustomFields((prev) => [
      ...prev,
      { id: `item-cf-${Date.now()}`, name: "" },
    ]);
  };

  const handleSave = async () => {
    const cleaned = customFields
      .map((f) => ({ ...f, name: f.name.trim() }))
      .filter((f) => f.name.length > 0);

    await onSave({
      ...settings,
      itemTableDetails: {
        ...settings.itemTableDetails,
        itemCustomFields: cleaned,
        itemBasicSettings: basicSettings,
      },
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
          <DialogTitle className="text-base font-bold">Item Settings</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
          {/* Left Sidebar */}
          <aside className="sm:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-border p-3 bg-muted/20 sm:overflow-y-auto">
            <nav className="flex sm:flex-col gap-1 overflow-x-auto no-scrollbar">
              {SIDEBAR_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap text-left",
                      active
                        ? "bg-primary/10 text-primary font-semibold"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Panel */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-background flex flex-col">
            {activeTab === "basic" && (
              <div className="space-y-3">
                {/* 1. Stock Value Calculation */}
                <div className="rounded-xl border border-border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs font-medium text-foreground">
                    Stock Value Calculation
                  </p>
                  <Select
                    value={basicSettings.stockValueCalculation}
                    onValueChange={(v) =>
                      setBasicSettings((prev) => ({
                        ...prev,
                        stockValueCalculation: v as StockValueCalculationMode,
                      }))
                    }
                  >
                    <SelectTrigger className="sm:w-56 h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="purchase_with_tax">
                        Purchase Price with Tax
                      </SelectItem>
                      <SelectItem value="purchase_without_tax">
                        Purchase Price Without Tax
                      </SelectItem>
                      <SelectItem value="sales_with_tax">
                        Sales Price with Tax
                      </SelectItem>
                      <SelectItem value="sales_without_tax">
                        Sales Price Without Tax
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* 2. Enable Item Batching & Expiry */}
                <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Enable Item Batching &amp; Expiry
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Keep track of multiple prices, expiry and manufacturing dates
                      </p>
                    </div>
                    <Switch
                      checked={basicSettings.enableBatching}
                      onCheckedChange={(checked) =>
                        setBasicSettings((prev) => ({
                          ...prev,
                          enableBatching: checked,
                          enablePartyWiseItemPrice: checked
                            ? false
                            : prev.enablePartyWiseItemPrice,
                        }))
                      }
                    />
                  </div>

                  {basicSettings.enableBatching && (
                    <>
                      <div className="p-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            Alert Before Expiry
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            We will notify you the below selected days before your batch
                            expires
                          </p>
                        </div>
                        <Switch
                          checked={basicSettings.alertBeforeExpiry}
                          onCheckedChange={(checked) =>
                            setBasicSettings((prev) => ({
                              ...prev,
                              alertBeforeExpiry: checked,
                            }))
                          }
                        />
                      </div>

                      {basicSettings.alertBeforeExpiry && (
                        <div className="p-4 flex items-center justify-between gap-4">
                          <p className="text-xs font-medium text-foreground">Expires</p>
                          <div className="flex items-center">
                            <Input
                              type="number"
                              min={1}
                              value={basicSettings.expiryAlertDays}
                              onChange={(e) =>
                                setBasicSettings((prev) => ({
                                  ...prev,
                                  expiryAlertDays: Math.max(1, Number(e.target.value) || 1),
                                }))
                              }
                              className="h-9 w-16 rounded-r-none text-xs font-mono"
                            />
                            <Select
                              value={basicSettings.expiryAlertUnit}
                              onValueChange={(v) => {
                                const days = v === "60 Days" ? 60 : v === "90 Days" ? 90 : 30;
                                setBasicSettings((prev) => ({
                                  ...prev,
                                  expiryAlertUnit: v as "30 Days" | "60 Days" | "90 Days",
                                  expiryAlertDays: days,
                                }));
                              }}
                            >
                              <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="30 Days">30 Days</SelectItem>
                                <SelectItem value="60 Days">60 Days</SelectItem>
                                <SelectItem value="90 Days">90 Days</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* 3. Enable Serial Number/IMEI */}
                <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Enable Serial Number/IMEI
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Manage your items by Serial Number or IMEI and track them easily
                      </p>
                    </div>
                    <Switch
                      checked={basicSettings.enableSerialNumber}
                      onCheckedChange={(checked) =>
                        setBasicSettings((prev) => ({
                          ...prev,
                          enableSerialNumber: checked,
                        }))
                      }
                    />
                  </div>

                  {basicSettings.enableSerialNumber && (
                    <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="max-w-xs">
                        <p className="text-xs font-semibold text-foreground">Custom Field</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Choose a custom field name like IMEI Number, Model Number, Part
                          Number etc. for adding the serial numbers
                        </p>
                      </div>
                      <Input
                        value={basicSettings.serialFieldName}
                        onChange={(e) =>
                          setBasicSettings((prev) => ({
                            ...prev,
                            serialFieldName: e.target.value,
                          }))
                        }
                        placeholder="IMEI/Serial No"
                        className="sm:w-52 h-9 text-xs"
                      />
                    </div>
                  )}
                </div>

                {/* 4. MRP */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-xs font-semibold text-foreground">MRP</p>
                    <Switch
                      checked={basicSettings.enableMrp}
                      onCheckedChange={(checked) =>
                        setBasicSettings((prev) => ({
                          ...prev,
                          enableMrp: checked,
                        }))
                      }
                    />
                  </div>
                  {basicSettings.enableMrp && (
                    <label className="flex items-center gap-2.5 text-xs cursor-pointer pt-1">
                      <Checkbox
                        checked={basicSettings.showDiscountOnMrpPreview}
                        onCheckedChange={(checked) =>
                          setBasicSettings((prev) => ({
                            ...prev,
                            showDiscountOnMrpPreview: Boolean(checked),
                          }))
                        }
                      />
                      <span>Show discount(%) on MRP on Invoice Preview</span>
                    </label>
                  )}
                </div>

                {/* 5. Wholesale Price */}
                <div className="rounded-xl border border-border p-4 flex items-center justify-between gap-4">
                  <p className="text-xs font-semibold text-foreground">Wholesale Price</p>
                  <Switch
                    checked={basicSettings.enableWholesalePrice}
                    onCheckedChange={(checked) =>
                      setBasicSettings((prev) => ({
                        ...prev,
                        enableWholesalePrice: checked,
                      }))
                    }
                  />
                </div>

                {/* 6. Party Wise Item Price */}
                <div
                  className={cn(
                    "rounded-xl border border-border p-4 space-y-1.5",
                    basicSettings.enableBatching && "bg-muted/20"
                  )}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Party Wise Item Price
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Set custom Sales Prices for individual Parties
                      </p>
                    </div>
                    <div
                      onClick={() => {
                        if (basicSettings.enableBatching) {
                          toast.info(
                            "You cannot enable Party Wise Item Price since Batching is on"
                          );
                        }
                      }}
                    >
                      <Switch
                        disabled={basicSettings.enableBatching}
                        checked={basicSettings.enablePartyWiseItemPrice}
                        onCheckedChange={(checked) =>
                          setBasicSettings((prev) => ({
                            ...prev,
                            enablePartyWiseItemPrice: checked,
                          }))
                        }
                      />
                    </div>
                  </div>
                  {basicSettings.enableBatching && (
                    <p className="text-[11px] text-amber-600 font-medium">
                      You cannot enable Party Wise Item Price since Batching is on
                    </p>
                  )}
                </div>
              </div>
            )}

            {activeTab === "custom_field" && (
              <div className="flex-1 rounded-xl border border-border p-5 flex flex-col">
                {customFields.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-4">
                    <div className="relative flex flex-col items-center gap-2 py-2">
                      <div className="relative flex items-center gap-2">
                        <span className="px-3.5 py-1.5 rounded-lg bg-background border border-border shadow-sm text-xs font-semibold text-primary">
                          License Number
                        </span>
                        <span className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-sm">
                          <IdCard className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-amber-400 text-white flex items-center justify-center shadow-sm">
                          <Cake className="w-3.5 h-3.5" />
                        </span>
                        <span className="px-3 py-1 rounded-lg bg-background border border-border shadow-sm text-[11px] font-medium text-primary">
                          Birthday
                        </span>
                        <span className="px-3 py-1 rounded-lg bg-background border border-border shadow-sm text-[11px] font-medium text-primary">
                          Website Link
                        </span>
                        <span className="w-6 h-6 rounded-full bg-orange-500 text-white flex items-center justify-center shadow-sm">
                          <Link2 className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-muted-foreground">
                      You don&apos;t have any custom fields created yet
                    </p>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={addField}
                      className="bg-primary/10 text-primary hover:bg-primary/20 font-semibold text-xs px-4"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create custom field
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-foreground">
                      Add item custom fields
                    </p>

                    <div className="rounded-lg bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20 px-3.5 py-2.5 flex items-center gap-2 text-xs flex-wrap">
                      <Info className="w-4 h-4 text-muted-foreground shrink-0" />
                      <span>To Hide or Show Item Columns in the Invoice go to</span>
                      <button
                        type="button"
                        onClick={() => onOpenInvoiceSettings?.()}
                        className="text-primary font-semibold inline-flex items-center gap-1 hover:underline"
                      >
                        Invoice Settings
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      {customFields.map((field) => (
                        <div key={field.id} className="flex items-center gap-2">
                          <Input
                            autoFocus={!field.name}
                            value={field.name}
                            placeholder="Enter Custom Field Name"
                            className="h-9 text-xs"
                            onChange={(e) =>
                              setCustomFields((prev) =>
                                prev.map((f) =>
                                  f.id === field.id ? { ...f, name: e.target.value } : f
                                )
                              )
                            }
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                            onClick={() =>
                              setCustomFields((prev) =>
                                prev.filter((f) => f.id !== field.id)
                              )
                            }
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={addField}
                        className="w-full py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add New Field
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t border-border bg-muted/10 flex-row justify-end gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={saving || !isDirty}
          >
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
