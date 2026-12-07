import { Fragment } from "react";
import { X } from "lucide-react";

export type ShortcutContextMode =
  | "invoice"
  | "upsert_party"
  | "quick_settings"
  | "add_item";

interface ShortcutItem {
  label: string;
  keys: string[];
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const INVOICE_SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Invoice Form Actions",
    items: [
      { label: "Add Item", keys: ["Shift", "M"] },
      { label: "Scan Barcode", keys: ["Shift", "B"] },
      { label: "Add Party", keys: ["Shift", "Y"] },
      { label: "Save", keys: ["Alt", "Enter"] },
      { label: "Save & New", keys: ["Shift", "Enter"] },
      { label: "Cancel", keys: ["Escape"] },
      { label: "Go to next field", keys: ["Tab"] },
      { label: "Go to previous field", keys: ["Shift", "Tab"] },
    ],
  },
  {
    title: "Create",
    items: [
      { label: "Sales Invoice", keys: ["Alt", "S"] },
      { label: "POS Billing", keys: ["Alt", "B"] },
      { label: "Purchase Invoice", keys: ["Alt", "P"] },
      { label: "Payment In", keys: ["Alt", "I"] },
      { label: "Payment Out", keys: ["Alt", "O"] },
      { label: "Sales Return", keys: ["Alt", "C"] },
      { label: "Purchase Return", keys: ["Alt", "R"] },
      { label: "Quotation", keys: ["Alt", "Q"] },
      { label: "Expense", keys: ["Alt", "E"] },
      { label: "Party", keys: ["Alt", "Y"] },
      { label: "Item", keys: ["Alt", "M"] },
    ],
  },
  {
    title: "Customer Support",
    items: [{ label: "Chat Support", keys: ["Alt", "H"] }],
  },
];

const UPSERT_PARTY_GROUPS: ShortcutGroup[] = [
  {
    title: "Upsert Party Modal",
    items: [
      { label: "Cancel", keys: ["Escape"] },
      { label: "Save", keys: ["Enter"] },
    ],
  },
];

const QUICK_SETTINGS_GROUPS: ShortcutGroup[] = [
  {
    title: "Voucher Quick Settings Modal",
    items: [{ label: "Cancel", keys: ["Escape"] }],
  },
];

const ADD_ITEM_GROUPS: ShortcutGroup[] = [
  {
    title: "Voucher Add Item Modal",
    items: [
      { label: "Navigate Up", keys: ["Up"] },
      { label: "Navigate Down", keys: ["Down"] },
      { label: "Change Quantity", keys: ["Enter"] },
      { label: "Add to Bill", keys: ["F7"] },
      { label: "Cancel", keys: ["Escape"] },
    ],
  },
];

interface KeyboardShortcutsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: ShortcutContextMode;
}

export function KeyboardShortcutsDrawer({
  open,
  onOpenChange,
  context,
}: KeyboardShortcutsDrawerProps) {
  if (!open) return null;

  const groups =
    context === "upsert_party"
      ? UPSERT_PARTY_GROUPS
      : context === "quick_settings"
      ? QUICK_SETTINGS_GROUPS
      : context === "add_item"
      ? ADD_ITEM_GROUPS
      : INVOICE_SHORTCUT_GROUPS;

  return (
    <aside
      aria-label="Keyboard shortcuts"
      className="fixed inset-y-0 right-0 z-[70] w-80 sm:w-[340px] bg-background border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-150"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-border flex items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-foreground">Keyboard shortcuts</h2>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
            <span>Press</span>
            <Kbd>Alt</Kbd>
            <span>to open or close the shortcuts panel</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          aria-label="Close keyboard shortcuts"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Shortcut Groups */}
      <div className="flex-1 overflow-y-auto divide-y divide-border">
        {groups.map((group) => (
          <div key={group.title}>
            <div className="px-4 py-2.5 bg-muted/20 border-b border-border">
              <p className="text-xs font-bold text-foreground">{group.title}</p>
            </div>
            <div className="divide-y divide-border/60">
              {group.items.map((item) => (
                <div
                  key={`${group.title}-${item.label}`}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-foreground">{item.label}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.keys.map((key, idx) => (
                      <Fragment key={idx}>
                        <Kbd>{key}</Kbd>
                      </Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-md border border-border bg-background text-[11px] font-medium text-foreground shadow-2xs">
      {children}
    </kbd>
  );
}
