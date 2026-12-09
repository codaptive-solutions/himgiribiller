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
  type PartyCustomFieldDef,
} from "@/hooks/useStoreSettings";
import { cn } from "@/lib/utils";
import {
  Cake,
  IdCard,
  Link2,
  MessageSquareHeart,
  Plus,
  TableProperties,
  Trash2,
} from "lucide-react";

export type PartySettingsTab = "greetings" | "custom_fields";

interface PartySettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: PartySettingsTab;
  businessName?: string;
  settings: InvoiceQuickSettingsValue;
  onSave: (next: InvoiceQuickSettingsValue) => Promise<void> | void;
  saving?: boolean;
}

const INVOICE_MILESTONE_TEMPLATES = [
  "Hey , {{MilestoneMessage}} with {{YourBusinessName}} — thank you, {{PartyName}}! 🎉 {ViewInvoiceLink}",
  "That's {{Milestone}} invoice(s) together 🙏 Ready for many more? {ViewInvoiceLink}",
  "We just hit the {{Milestone}} invoice(s) mark! 🏆 {ViewInvoiceLink}",
];

const BIRTHDAY_WISH_TEMPLATES = [
  "Happy Birthday, {{Party Name}}! 🎂 Wishing you success & smiles.",
  "Many happy returns 🎂, {{Party Name}} thanks for being part of our journey!",
  "Birthday wishes from {{YourBusinessName}} enjoy your day 🥳!",
];

const SIDEBAR_ITEMS: Array<{
  id: PartySettingsTab;
  label: string;
  icon: typeof MessageSquareHeart;
}> = [
  { id: "greetings", label: "Send Smart Greetings", icon: MessageSquareHeart },
  { id: "custom_fields", label: "Custom Fields", icon: TableProperties },
];

function renderMilestonePreview(template: string, businessName: string): string {
  return template
    .replace(/\{\{MilestoneMessage\}\}/g, "Half-century! 50 invoices")
    .replace(/\{\{Milestone\}\}/g, "50")
    .replace(/\{\{YourBusinessName\}\}/g, businessName || "Himgiri Biller")
    .replace(/\{\{PartyName\}\}/g, "Shubhi Trading")
    .replace(/\{ViewInvoiceLink\}/g, "<View Invoice>");
}

function renderBirthdayPreview(template: string, businessName: string): string {
  return template
    .replace(/\{\{Party Name\}\}/g, "Shubhi Traders")
    .replace(/\{\{YourBusinessName\}\}/g, businessName || "Himgiri Biller");
}

export function PartySettingsModal({
  open,
  onOpenChange,
  initialTab = "custom_fields",
  businessName = "Himgiri Biller",
  settings,
  onSave,
  saving = false,
}: PartySettingsModalProps) {
  const defaultGreetings = DEFAULT_INVOICE_QUICK_SETTINGS.partyDetails.smartGreetings!;
  const [activeTab, setActiveTab] = useState<PartySettingsTab>(initialTab);
  const [customFields, setCustomFields] = useState<PartyCustomFieldDef[]>([]);
  const [smartGreetings, setSmartGreetings] = useState(defaultGreetings);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setCustomFields(
        (settings.partyDetails?.customFields || []).map((f) => ({ ...f }))
      );
      setSmartGreetings({
        invoiceMilestonesEnabled:
          settings.partyDetails?.smartGreetings?.invoiceMilestonesEnabled ??
          defaultGreetings.invoiceMilestonesEnabled,
        invoiceMilestoneTemplate:
          settings.partyDetails?.smartGreetings?.invoiceMilestoneTemplate ||
          defaultGreetings.invoiceMilestoneTemplate,
        birthdayWishesEnabled:
          settings.partyDetails?.smartGreetings?.birthdayWishesEnabled ??
          defaultGreetings.birthdayWishesEnabled,
        birthdayWishTemplate:
          settings.partyDetails?.smartGreetings?.birthdayWishTemplate ||
          defaultGreetings.birthdayWishTemplate,
      });
    }
  }, [open, initialTab, settings, defaultGreetings]);

  const isDirty = useMemo(() => {
    const origFields = settings.partyDetails?.customFields || [];
    const origGreetings = {
      invoiceMilestonesEnabled:
        settings.partyDetails?.smartGreetings?.invoiceMilestonesEnabled ??
        defaultGreetings.invoiceMilestonesEnabled,
      invoiceMilestoneTemplate:
        settings.partyDetails?.smartGreetings?.invoiceMilestoneTemplate ||
        defaultGreetings.invoiceMilestoneTemplate,
      birthdayWishesEnabled:
        settings.partyDetails?.smartGreetings?.birthdayWishesEnabled ??
        defaultGreetings.birthdayWishesEnabled,
      birthdayWishTemplate:
        settings.partyDetails?.smartGreetings?.birthdayWishTemplate ||
        defaultGreetings.birthdayWishTemplate,
    };
    return (
      JSON.stringify(customFields) !== JSON.stringify(origFields) ||
      JSON.stringify(smartGreetings) !== JSON.stringify(origGreetings)
    );
  }, [customFields, smartGreetings, settings, defaultGreetings]);

  const handleSave = async () => {
    const cleanedFields = customFields
      .map((f) => ({ ...f, name: f.name.trim() }))
      .filter((f) => f.name.length > 0);

    await onSave({
      ...settings,
      partyDetails: {
        ...settings.partyDetails,
        customFields: cleanedFields,
        smartGreetings,
      },
    });
    onOpenChange(false);
  };

  const addCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      { id: `party-cf-${Date.now()}`, name: "" },
    ]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
          <DialogTitle className="text-base font-bold">Party Settings</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
          {/* Left Sidebar */}
          <aside className="sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-border p-3 bg-muted/20 sm:overflow-y-auto">
            <nav className="flex sm:flex-col gap-1 overflow-x-auto no-scrollbar">
              {SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap text-left",
                      active
                        ? "bg-primary/10 text-primary font-semibold"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Panel */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-background flex flex-col">
            {activeTab === "greetings" && (
              <div className="space-y-3.5">
                <p className="text-xs font-semibold text-foreground">
                  Select Templates to Share Automated Smart Greetings with Parties on WhatsApp
                </p>

                {/* Card 1: Invoice Milestones */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Invoice Milestones
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Make every 10th, 25th, 50th or 100th invoice feel special.
                      </p>
                    </div>
                    <Switch
                      checked={smartGreetings.invoiceMilestonesEnabled}
                      onCheckedChange={(checked) =>
                        setSmartGreetings((prev) => ({
                          ...prev,
                          invoiceMilestonesEnabled: checked,
                        }))
                      }
                    />
                  </div>

                  <Select
                    value={smartGreetings.invoiceMilestoneTemplate}
                    onValueChange={(val) =>
                      setSmartGreetings((prev) => ({
                        ...prev,
                        invoiceMilestoneTemplate: val,
                      }))
                    }
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <span className="truncate text-left">
                        <SelectValue />
                      </span>
                    </SelectTrigger>
                    <SelectContent className="max-w-[calc(100vw-3rem)] sm:max-w-lg">
                      {INVOICE_MILESTONE_TEMPLATES.map((tpl) => (
                        <SelectItem key={tpl} value={tpl} className="text-xs whitespace-normal py-2">
                          {tpl}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {renderMilestonePreview(
                      smartGreetings.invoiceMilestoneTemplate,
                      businessName
                    )}
                  </p>
                </div>

                {/* Card 2: Birthday Wishes */}
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Birthday Wishes
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Send a warm greeting on your party&apos;s birthday automatically.
                      </p>
                    </div>
                    <Switch
                      checked={smartGreetings.birthdayWishesEnabled}
                      onCheckedChange={(checked) =>
                        setSmartGreetings((prev) => ({
                          ...prev,
                          birthdayWishesEnabled: checked,
                        }))
                      }
                    />
                  </div>

                  <Select
                    value={smartGreetings.birthdayWishTemplate}
                    onValueChange={(val) =>
                      setSmartGreetings((prev) => ({
                        ...prev,
                        birthdayWishTemplate: val,
                      }))
                    }
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <span className="truncate text-left">
                        <SelectValue />
                      </span>
                    </SelectTrigger>
                    <SelectContent className="max-w-[calc(100vw-3rem)] sm:max-w-lg">
                      {BIRTHDAY_WISH_TEMPLATES.map((tpl) => (
                        <SelectItem key={tpl} value={tpl} className="text-xs whitespace-normal py-2">
                          {tpl}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {renderBirthdayPreview(
                      smartGreetings.birthdayWishTemplate,
                      businessName
                    )}
                  </p>
                </div>
              </div>
            )}

            {activeTab === "custom_fields" && (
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
                      onClick={addCustomField}
                      className="bg-primary/10 text-primary hover:bg-primary/20 font-semibold text-xs px-4"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create custom field
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-foreground">
                      Add party custom fields
                    </p>

                    <div className="space-y-2">
                      <Label className="text-[11px] text-muted-foreground font-normal">
                        Field Name
                      </Label>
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
                        onClick={addCustomField}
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
