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
import { Badge } from "@/components/ui/badge";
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
} from "@/hooks/useStoreSettings";
import { cn } from "@/lib/utils";
import { FileText, Info, Plus, TableProperties, Trash2, Users } from "lucide-react";

export type QuickSettingsTab = "invoice_details" | "party_details" | "item_table";

interface QuickSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: QuickSettingsTab;
  settings: InvoiceQuickSettingsValue;
  onSave: (next: InvoiceQuickSettingsValue) => Promise<void> | void;
  saving?: boolean;
}

const SIDEBAR_TABS: Array<{
  id: QuickSettingsTab;
  label: string;
  icon: typeof FileText;
}> = [
  { id: "invoice_details", label: "Invoice Details", icon: FileText },
  { id: "party_details", label: "Party Details", icon: Users },
  { id: "item_table", label: "Item Table Details", icon: TableProperties },
];

const INDUSTRY_TYPES = [
  { value: "general", label: "General / All Industries" },
  { value: "manufacturing", label: "Manufacturing & Hardware" },
  { value: "wholesale", label: "Wholesale & Distribution" },
  { value: "retail", label: "Retail & FMCG" },
  { value: "electronics", label: "Electronics & Electrical" },
  { value: "services", label: "Services & Contracting" },
];

function cloneSettings(src: InvoiceQuickSettingsValue): InvoiceQuickSettingsValue {
  return {
    invoiceDetails: {
      ...src.invoiceDetails,
      suggestedFields: { ...src.invoiceDetails.suggestedFields },
      customFields: src.invoiceDetails.customFields.map((f) => ({ ...f })),
    },
    partyDetails: {
      customFields: src.partyDetails.customFields.map((f) => ({ ...f })),
    },
    itemTableDetails: {
      ...src.itemTableDetails,
      fixedColumns: { ...src.itemTableDetails.fixedColumns },
      customColumns: src.itemTableDetails.customColumns.map((f) => ({ ...f })),
    },
  };
}

export function QuickSettingsModal({
  open,
  onOpenChange,
  initialTab = "invoice_details",
  settings,
  onSave,
  saving = false,
}: QuickSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<QuickSettingsTab>(initialTab);
  const [draft, setDraft] = useState<InvoiceQuickSettingsValue>(() =>
    cloneSettings(settings || DEFAULT_INVOICE_QUICK_SETTINGS)
  );

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setDraft(cloneSettings(settings || DEFAULT_INVOICE_QUICK_SETTINGS));
    }
  }, [open, initialTab, settings]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings || DEFAULT_INVOICE_QUICK_SETTINGS),
    [draft, settings]
  );

  const handleSave = async () => {
    const cleaned: InvoiceQuickSettingsValue = {
      ...draft,
      invoiceDetails: {
        ...draft.invoiceDetails,
        invoicePrefix: draft.invoiceDetails.invoicePrefix.trim(),
        sequenceNumber: Math.max(1, Number(draft.invoiceDetails.sequenceNumber) || 1),
        customFields: draft.invoiceDetails.customFields
          .map((f) => ({ ...f, name: f.name.trim() }))
          .filter((f) => f.name.length > 0),
      },
      partyDetails: {
        customFields: draft.partyDetails.customFields
          .map((f) => ({ ...f, name: f.name.trim() }))
          .filter((f) => f.name.length > 0),
      },
      itemTableDetails: {
        ...draft.itemTableDetails,
        customColumns: draft.itemTableDetails.customColumns
          .map((f) => ({ ...f, name: f.name.trim() }))
          .filter((f) => f.name.length > 0),
      },
    };
    await onSave(cleaned);
    onOpenChange(false);
  };

  const { invoiceDetails, partyDetails, itemTableDetails } = draft;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
          <DialogTitle className="text-base font-bold">Quick Settings</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
          {/* Left Sub-navigation */}
          <aside className="sm:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-border p-3 bg-muted/20 sm:overflow-y-auto">
            <nav className="flex sm:flex-col gap-1 overflow-x-auto no-scrollbar">
              {SIDEBAR_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap text-left",
                      isActive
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

          {/* Right Scrollable Settings Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-background">
            {activeTab === "invoice_details" && (
              <>
                {/* Card 1: Invoice Prefix & Sequence Number */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Invoice Prefix &amp; Sequence Number
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Add your custom prefix &amp; sequence for Invoice Number
                      </p>
                    </div>
                    <Switch
                      checked={invoiceDetails.enablePrefixSequence}
                      onCheckedChange={(checked) =>
                        setDraft((prev) => ({
                          ...prev,
                          invoiceDetails: {
                            ...prev.invoiceDetails,
                            enablePrefixSequence: checked,
                          },
                        }))
                      }
                    />
                  </div>

                  {invoiceDetails.enablePrefixSequence && (
                    <div className="pt-2 border-t border-border/60 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">
                            Invoice Prefix
                          </Label>
                          <Input
                            value={invoiceDetails.invoicePrefix}
                            placeholder="Invoice Prefix"
                            className="h-9 text-xs"
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                invoiceDetails: {
                                  ...prev.invoiceDetails,
                                  invoicePrefix: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">
                            Sequence Number
                          </Label>
                          <Input
                            type="number"
                            min={1}
                            value={invoiceDetails.sequenceNumber}
                            className="h-9 text-xs font-mono"
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                invoiceDetails: {
                                  ...prev.invoiceDetails,
                                  sequenceNumber: Math.max(1, Number(e.target.value) || 1),
                                },
                              }))
                            }
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Invoice Number:{" "}
                        <span className="font-mono font-semibold text-foreground">
                          {invoiceDetails.invoicePrefix}
                          {invoiceDetails.sequenceNumber || 1}
                        </span>
                      </p>
                    </div>
                  )}
                </div>

                {/* Card 2: Show or Hide Invoice Custom Fields */}
                <div className="rounded-xl border border-border p-4 space-y-4">
                  <p className="text-xs font-semibold text-foreground">
                    Show or Hide Invoice Custom Fields
                  </p>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <Label className="text-xs font-medium">Industry Type</Label>
                    <Select
                      value={invoiceDetails.industryType || undefined}
                      onValueChange={(v) =>
                        setDraft((prev) => ({
                          ...prev,
                          invoiceDetails: { ...prev.invoiceDetails, industryType: v },
                        }))
                      }
                    >
                      <SelectTrigger className="sm:w-56 h-9 text-xs">
                        <SelectValue placeholder="Select" />
                      </SelectTrigger>
                      <SelectContent>
                        {INDUSTRY_TYPES.map((ind) => (
                          <SelectItem key={ind.value} value={ind.value}>
                            {ind.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px] text-muted-foreground font-normal">
                      Suggested Custom Fields
                    </Label>
                    {(
                      [
                        { key: "poNumber", label: "PO Number" },
                        { key: "ewayBillNumber", label: "E-way Bill Number" },
                        { key: "vehicleNumber", label: "Vehicle Number" },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border cursor-pointer hover:bg-muted/30 transition-colors"
                      >
                        <Checkbox
                          checked={invoiceDetails.suggestedFields[item.key]}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({
                              ...prev,
                              invoiceDetails: {
                                ...prev.invoiceDetails,
                                suggestedFields: {
                                  ...prev.invoiceDetails.suggestedFields,
                                  [item.key]: Boolean(checked),
                                },
                              },
                            }))
                          }
                        />
                        <span className="text-xs font-medium">{item.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px] text-muted-foreground font-normal">
                      Your Custom Fields
                    </Label>
                    {invoiceDetails.customFields.map((field) => (
                      <div key={field.id} className="flex items-center gap-2">
                        <Checkbox
                          checked={field.enabled}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({
                              ...prev,
                              invoiceDetails: {
                                ...prev.invoiceDetails,
                                customFields: prev.invoiceDetails.customFields.map((f) =>
                                  f.id === field.id ? { ...f, enabled: Boolean(checked) } : f
                                ),
                              },
                            }))
                          }
                        />
                        <Input
                          value={field.name}
                          placeholder="Enter Custom Field Name"
                          className="h-9 text-xs"
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              invoiceDetails: {
                                ...prev.invoiceDetails,
                                customFields: prev.invoiceDetails.customFields.map((f) =>
                                  f.id === field.id ? { ...f, name: e.target.value } : f
                                ),
                              },
                            }))
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              invoiceDetails: {
                                ...prev.invoiceDetails,
                                customFields: prev.invoiceDetails.customFields.filter(
                                  (f) => f.id !== field.id
                                ),
                              },
                            }))
                          }
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          invoiceDetails: {
                            ...prev.invoiceDetails,
                            customFields: [
                              ...prev.invoiceDetails.customFields,
                              { id: `inv-cf-${Date.now()}`, name: "", enabled: true },
                            ],
                          },
                        }))
                      }
                      className="w-full py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add New Field
                    </button>
                  </div>
                </div>
              </>
            )}

            {activeTab === "party_details" && (
              <div className="rounded-xl border border-border p-4 space-y-3">
                <p className="text-xs font-semibold text-foreground">Add party custom fields</p>
                <div className="space-y-2">
                  <Label className="text-[11px] text-muted-foreground font-normal">
                    Your Custom Fields
                  </Label>
                  {partyDetails.customFields.map((field) => (
                    <div key={field.id} className="flex items-center gap-2">
                      <Input
                        value={field.name}
                        placeholder="Enter Custom Field Name"
                        className="h-9 text-xs"
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            partyDetails: {
                              customFields: prev.partyDetails.customFields.map((f) =>
                                f.id === field.id ? { ...f, name: e.target.value } : f
                              ),
                            },
                          }))
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            partyDetails: {
                              customFields: prev.partyDetails.customFields.filter(
                                (f) => f.id !== field.id
                              ),
                            },
                          }))
                        }
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        partyDetails: {
                          customFields: [
                            ...prev.partyDetails.customFields,
                            { id: `party-cf-${Date.now()}`, name: "" },
                          ],
                        },
                      }))
                    }
                    className="w-full py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add New Field
                  </button>
                </div>
              </div>
            )}

            {activeTab === "item_table" && (
              <>
                <ToggleOptionCard
                  title="Show Purchase Price while adding Items"
                  description="Add purchase price while adding items"
                  checked={itemTableDetails.showPurchasePrice}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      itemTableDetails: {
                        ...prev.itemTableDetails,
                        showPurchasePrice: checked,
                      },
                    }))
                  }
                />

                <ToggleOptionCard
                  title="Show Item Image on Invoice"
                  description="This will apply to all vouchers except for Payment In and Payment Out"
                  checked={itemTableDetails.showItemImage}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      itemTableDetails: {
                        ...prev.itemTableDetails,
                        showItemImage: checked,
                      },
                    }))
                  }
                />

                <ToggleOptionCard
                  title="Price History"
                  badgeText="New"
                  description="Show last 5 sales / purchase price for each party item price"
                  checked={itemTableDetails.showPriceHistory}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      itemTableDetails: {
                        ...prev.itemTableDetails,
                        showPriceHistory: checked,
                      },
                    }))
                  }
                />

                <ToggleOptionCard
                  title="Restrict sales of out-of-stock items"
                  badgeText="New"
                  tooltip="When enabled, items with 0 or insufficient stock cannot be added beyond available stock on Sales Invoices."
                  description="Restrict items with insufficient stock from being added to Sales Invoice"
                  checked={itemTableDetails.restrictOutOfStock}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({
                      ...prev,
                      itemTableDetails: {
                        ...prev.itemTableDetails,
                        restrictOutOfStock: checked,
                      },
                    }))
                  }
                />

                {/* Show or Hide Item Table Columns */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <p className="text-xs font-semibold text-foreground">
                    Show or Hide Item Table Columns
                  </p>

                  <div className="space-y-2">
                    <Label className="text-[11px] text-muted-foreground font-normal">
                      Fixed Columns
                    </Label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: "hsn", label: "HSN" },
                          { key: "discount", label: "Discount" },
                          { key: "tax", label: "Tax" },
                        ] as const
                      ).map((col) => (
                        <label
                          key={col.key}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-border cursor-pointer hover:bg-muted/30 text-xs font-medium"
                        >
                          <Checkbox
                            checked={itemTableDetails.fixedColumns[col.key]}
                            onCheckedChange={(checked) =>
                              setDraft((prev) => ({
                                ...prev,
                                itemTableDetails: {
                                  ...prev.itemTableDetails,
                                  fixedColumns: {
                                    ...prev.itemTableDetails.fixedColumns,
                                    [col.key]: Boolean(checked),
                                  },
                                },
                              }))
                            }
                          />
                          <span>{col.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-[11px] text-muted-foreground font-normal">
                      Your Custom Fields
                    </Label>
                    {itemTableDetails.customColumns.map((col) => (
                      <div key={col.id} className="flex items-center gap-2">
                        <Checkbox
                          checked={col.enabled}
                          onCheckedChange={(checked) =>
                            setDraft((prev) => ({
                              ...prev,
                              itemTableDetails: {
                                ...prev.itemTableDetails,
                                customColumns: prev.itemTableDetails.customColumns.map((c) =>
                                  c.id === col.id ? { ...c, enabled: Boolean(checked) } : c
                                ),
                              },
                            }))
                          }
                        />
                        <Input
                          value={col.name}
                          placeholder="Enter Custom Field Name"
                          className="h-9 text-xs"
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              itemTableDetails: {
                                ...prev.itemTableDetails,
                                customColumns: prev.itemTableDetails.customColumns.map((c) =>
                                  c.id === col.id ? { ...c, name: e.target.value } : c
                                ),
                              },
                            }))
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-9 w-9 shrink-0 text-destructive hover:text-destructive"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              itemTableDetails: {
                                ...prev.itemTableDetails,
                                customColumns: prev.itemTableDetails.customColumns.filter(
                                  (c) => c.id !== col.id
                                ),
                              },
                            }))
                          }
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          itemTableDetails: {
                            ...prev.itemTableDetails,
                            customColumns: [
                              ...prev.itemTableDetails.customColumns,
                              { id: `tbl-cf-${Date.now()}`, name: "", enabled: true },
                            ],
                          },
                        }))
                      }
                      className="w-full py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add New Field
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t border-border bg-muted/10 flex-row justify-end gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={handleSave} disabled={saving || !isDirty}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ToggleOptionCard({
  title,
  description,
  badgeText,
  tooltip,
  checked,
  onCheckedChange,
}: {
  title: string;
  description: string;
  badgeText?: string;
  tooltip?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="rounded-xl border border-border p-4 flex items-center justify-between gap-4">
      <div className="space-y-0.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <p className="text-xs font-semibold text-foreground">{title}</p>
          {tooltip && (
            <span title={tooltip} className="text-muted-foreground cursor-help inline-flex">
              <Info className="w-3.5 h-3.5" />
            </span>
          )}
          {badgeText && (
            <Badge
              variant="destructive"
              className="text-[10px] px-1.5 py-0 h-4 font-semibold rounded"
            >
              {badgeText}
            </Badge>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
