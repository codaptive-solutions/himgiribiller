import { useEffect, useMemo, useRef, useState } from "react";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { partiesService, type PartyRecord, type PartyType } from "@/services/partiesService";
import { productsService, type ProductRecord } from "@/services/productsService";
import { partyPricesService } from "@/services/partyPricesService";
import { PartyProductPricesEditor } from "@/components/parties/PartyProductPricesEditor";
import { useOrganization } from "@/hooks/useOrganization";
import { resolveStorePricingFeatures } from "@/config/brand";
import { isSupabaseConfigured } from "@/integrations/supabase/client";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import type { PartyCustomFieldDef } from "@/hooks/useStoreSettings";
import { extractStateCode } from "@/utils/invoiceCalculations";
import {
  INDIAN_STATES,
  isValidGSTIN,
  lookupGSTIN,
  STATE_CODE_MAP,
} from "@/utils/gstinLookup";
import { lookupPincode } from "@/utils/pincodeLookup";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  AtSign,
  Building2,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Contact,
  CreditCard,
  ExternalLink,
  Info,
  Loader2,
  Package,
  Plus,
  Search,
  SquarePen,
  TableProperties,
  Trash2,
  UserPlus,
} from "lucide-react";

export type PartySectionTab =
  | "basic"
  | "address"
  | "credit"
  | "custom_inventory"
  | "contact"
  | "bank"
  | "custom";

export interface ShippingAddressEntry {
  id: string;
  name: string;
  address: string;
  pincode: string;
  state: string;
  city: string;
}

interface CreateNewPartyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  defaultPartyType?: PartyType;
  partyToEdit?: PartyRecord | null;
  initialTab?: PartySectionTab;
  defaultShippingName?: string;
  initialShippingAddresses?: ShippingAddressEntry[];
  initialSelectedShippingId?: string | null;
  customFieldDefs?: PartyCustomFieldDef[];
  onOpenPartySettings?: () => void;
  onCreated?: (
    party: PartyRecord,
    extras?: {
      customValues?: Record<string, string>;
      shippingAddresses?: ShippingAddressEntry[];
      selectedShippingAddress?: ShippingAddressEntry | null;
    }
  ) => void;
}

const LOCAL_CATEGORIES_KEY = "himgiri_biller_party_categories";

const DEFAULT_PARTY_CATEGORIES = [
  "Retailer",
  "Wholesaler",
  "Distributor",
  "Hardware Dealer",
  "Contractor",
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const BASIC_TABS: Array<{
  id: PartySectionTab;
  label: string;
  required?: boolean;
  icon: typeof UserPlus;
}> = [
  { id: "basic", label: "Basic Details", required: true, icon: UserPlus },
  { id: "address", label: "Address", icon: AtSign },
];

const ADVANCE_TABS: Array<{
  id: PartySectionTab;
  label: string;
  icon: typeof CreditCard;
}> = [
  { id: "credit", label: "Credit Settings", icon: CreditCard },
  { id: "custom_inventory", label: "Custom Inventory", icon: Package },
  { id: "contact", label: "Contact Person Details", icon: Contact },
  { id: "bank", label: "Party Bank Account", icon: Building2 },
  { id: "custom", label: "Custom Fields", icon: TableProperties },
];

function loadSavedCategories(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_CATEGORIES_KEY);
    if (!raw) return DEFAULT_PARTY_CATEGORIES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_PARTY_CATEGORIES;
  } catch {
    return DEFAULT_PARTY_CATEGORIES;
  }
}

function formatDobDisplay(isoDate: string): string {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return "";
  return `${String(d).padStart(2, "0")} ${MONTHS_SHORT[m - 1] || ""} ${y}`;
}

export function CreateNewPartyModal({
  open,
  onOpenChange,
  orgId,
  defaultPartyType = "customer",
  partyToEdit = null,
  initialTab = "basic",
  defaultShippingName = "Business Name",
  initialShippingAddresses,
  initialSelectedShippingId = null,
  customFieldDefs = [],
  onOpenPartySettings,
  onCreated,
}: CreateNewPartyModalProps) {
  const { org, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isStepRateEnabled: stepRateEnabled, isLitreRateEnabled: litreRateEnabled } =
    resolveStorePricingFeatures({
      org,
      isPrimarySeller,
      isStepRateEnabled,
      isLitreRateEnabled,
    });
  const [activeTab, setActiveTab] = useState<PartySectionTab>("basic");
  const [saving, setSaving] = useState(false);

  // Basic Details
  const [partyType, setPartyType] = useState<PartyType>(defaultPartyType);
  const [categories, setCategories] = useState<string[]>(loadSavedCategories);
  const [partyCategory, setPartyCategory] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const categoryBoxRef = useRef<HTMLDivElement>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [gstLookingUp, setGstLookingUp] = useState(false);
  const [gstLookupNote, setGstLookupNote] = useState<string | null>(null);
  const lastLookedUpGstinRef = useRef("");
  const [pan, setPan] = useState("");
  const [email, setEmail] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [balanceMode, setBalanceMode] = useState<"collect" | "pay">("collect");

  // Address & Shipping
  const [address, setAddress] = useState("");
  const [pincode, setPincode] = useState("");
  const [stateName, setStateName] = useState("");
  const [city, setCity] = useState("");
  const [pincodeLookingUp, setPincodeLookingUp] = useState(false);
  const [shippingAddresses, setShippingAddresses] = useState<ShippingAddressEntry[]>([]);
  const [selectedShippingId, setSelectedShippingId] = useState<string | null>(null);
  const [editingShippingEntry, setEditingShippingEntry] = useState<ShippingAddressEntry | null>(null);
  const [addShippingOpen, setAddShippingOpen] = useState(false);

  // Credit Settings & Partner Rates
  const [creditPeriodValue, setCreditPeriodValue] = useState("30");
  const [creditPeriodUnit, setCreditPeriodUnit] = useState<"Days" | "Weeks" | "Months">("Days");
  const [creditLimit, setCreditLimit] = useState("0");
  const [stepRateInput, setStepRateInput] = useState("");
  const [litreRateInput, setLitreRateInput] = useState("");
  const [customInventoryEnabled, setCustomInventoryEnabled] = useState(false);
  const [ciProducts, setCiProducts] = useState<ProductRecord[]>([]);
  const [ciLoadingProducts, setCiLoadingProducts] = useState(false);
  const [ciPriceDrafts, setCiPriceDrafts] = useState<Record<string, string>>({});
  const [ciInitialPriceDrafts, setCiInitialPriceDrafts] = useState<Record<string, string>>({});

  // Contact Person Details
  const [contactName, setContactName] = useState("");
  const [contactDob, setContactDob] = useState("");
  const [dobPickerOpen, setDobPickerOpen] = useState(false);

  // Party Bank Account
  const [bankAccountNo, setBankAccountNo] = useState("");
  const [reEnterBankAccountNo, setReEnterBankAccountNo] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [bankAccountHolder, setBankAccountHolder] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankBranchName, setBankBranchName] = useState("");
  const [upiId, setUpiId] = useState("");

  // Custom Fields
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  const resetForm = () => {
    setActiveTab("basic");
    setPartyType(defaultPartyType);
    setPartyCategory("");
    setCategorySearch("");
    setCategoryDropdownOpen(false);
    setName("");
    setPhone("");
    setGstin("");
    setGstLookingUp(false);
    setGstLookupNote(null);
    lastLookedUpGstinRef.current = "";
    setPan("");
    setEmail("");
    setOpeningBalance("0");
    setBalanceMode(defaultPartyType === "customer" ? "collect" : "pay");
    setAddress("");
    setPincode("");
    setStateName("");
    setCity("");
    setShippingAddresses([]);
    setSelectedShippingId(null);
    setEditingShippingEntry(null);
    setCreditPeriodValue("30");
    setCreditPeriodUnit("Days");
    setCreditLimit("0");
    setStepRateInput("");
    setLitreRateInput("");
    setCustomInventoryEnabled(false);
    setCiPriceDrafts({});
    setCiInitialPriceDrafts({});
    setContactName("");
    setContactDob("");
    setDobPickerOpen(false);
    setBankAccountNo("");
    setReEnterBankAccountNo("");
    setBankIfsc("");
    setBankAccountHolder("");
    setBankName("");
    setBankBranchName("");
    setUpiId("");
    setCustomValues({});
  };

  const seededShippingList = useMemo<ShippingAddressEntry[]>(() => {
    if (!partyToEdit) return [];
    if (initialShippingAddresses && initialShippingAddresses.length > 0) {
      return initialShippingAddresses;
    }
    return [
      {
        id: "default-shipping",
        name: partyToEdit.name || partyToEdit.company_name || defaultShippingName || "Business Name",
        address: partyToEdit.address || "",
        pincode: partyToEdit.pincode || "",
        state: partyToEdit.state || "",
        city: partyToEdit.city || "",
      },
    ];
  }, [partyToEdit, initialShippingAddresses, defaultShippingName]);

  useEffect(() => {
    if (open) {
      resetForm();
      setActiveTab(initialTab || "basic");
      if (partyToEdit) {
        setPartyType(partyToEdit.party_type || defaultPartyType);
        setName(partyToEdit.name || "");
        setPhone(partyToEdit.phone || "");
        setGstin(partyToEdit.gstin || "");
        setPan(partyToEdit.pan || "");
        setEmail(partyToEdit.email || "");
        setOpeningBalance(String(partyToEdit.opening_balance ?? 0));
        setBalanceMode(partyToEdit.balance_type === "payable" ? "pay" : "collect");
        setAddress(partyToEdit.address || "");
        setPincode(partyToEdit.pincode || "");
        setStateName(partyToEdit.state || "");
        setCity(partyToEdit.city || "");
        setCreditLimit(String(partyToEdit.credit_limit ?? 0));
        setStepRateInput(
          stepRateEnabled && partyToEdit.step_rate && partyToEdit.step_rate > 0
            ? String(partyToEdit.step_rate)
            : ""
        );
        setLitreRateInput(
          litreRateEnabled && partyToEdit.litre_rate && partyToEdit.litre_rate > 0
            ? String(partyToEdit.litre_rate)
            : ""
        );
        setCustomInventoryEnabled(Boolean(partyToEdit.custom_inventory_enabled));
        setShippingAddresses(seededShippingList);
        setSelectedShippingId(
          initialSelectedShippingId || seededShippingList[0]?.id || null
        );
      }
      setLeaveConfirmOpen(false);
    }
  }, [open, defaultPartyType, partyToEdit, initialTab, seededShippingList, initialSelectedShippingId]);

  useEffect(() => {
    if (!open || !orgId || partyType !== "customer") return;
    let cancelled = false;
    setCiLoadingProducts(true);
    const loadPromises: [
      Promise<ProductRecord[]>,
      Promise<Array<{ product_id: string; custom_price: number }>>
    ] = [
      productsService.list(orgId),
      partyToEdit && partyToEdit.party_type === "customer"
        ? partyPricesService.listForParty(orgId, partyToEdit.id)
        : Promise.resolve([]),
    ];
    Promise.all(loadPromises)
      .then(([prods, prices]) => {
        if (cancelled) return;
        setCiProducts(prods);
        const map: Record<string, string> = {};
        for (const p of prices) {
          map[p.product_id] = String(p.custom_price);
        }
        setCiPriceDrafts(map);
        setCiInitialPriceDrafts(map);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCiLoadingProducts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, orgId, partyType, partyToEdit]);

  const isPartyDirty = useMemo(() => {
    const hasCustomValue = Object.values(customValues).some((v) => v.trim().length > 0);
    if (partyToEdit) {
      return Boolean(
        partyType !== (partyToEdit.party_type || defaultPartyType) ||
          partyCategory ||
          name.trim() !== (partyToEdit.name || "").trim() ||
          phone.trim() !== (partyToEdit.phone || "").trim() ||
          gstin.trim() !== (partyToEdit.gstin || "").trim() ||
          pan.trim() !== (partyToEdit.pan || "").trim() ||
          email.trim() !== (partyToEdit.email || "").trim() ||
          openingBalance !== String(partyToEdit.opening_balance ?? 0) ||
          balanceMode !== (partyToEdit.balance_type === "payable" ? "pay" : "collect") ||
          address.trim() !== (partyToEdit.address || "").trim() ||
          pincode.trim() !== (partyToEdit.pincode || "").trim() ||
          stateName !== (partyToEdit.state || "") ||
          city.trim() !== (partyToEdit.city || "").trim() ||
          JSON.stringify(shippingAddresses) !== JSON.stringify(seededShippingList) ||
          selectedShippingId !== (initialSelectedShippingId || seededShippingList[0]?.id || null) ||
          (creditPeriodValue !== "" && creditPeriodValue !== "30") ||
          creditPeriodUnit !== "Days" ||
          creditLimit !== String(partyToEdit.credit_limit ?? 0) ||
          (stepRateEnabled &&
            stepRateInput.trim() !==
              (partyToEdit.step_rate && partyToEdit.step_rate > 0
                ? String(partyToEdit.step_rate)
                : "")) ||
          (litreRateEnabled &&
            litreRateInput.trim() !==
              (partyToEdit.litre_rate && partyToEdit.litre_rate > 0
                ? String(partyToEdit.litre_rate)
                : "")) ||
          customInventoryEnabled !== Boolean(partyToEdit.custom_inventory_enabled) ||
          JSON.stringify(ciPriceDrafts) !== JSON.stringify(ciInitialPriceDrafts) ||
          contactName.trim() ||
          contactDob ||
          bankAccountNo.trim() ||
          reEnterBankAccountNo.trim() ||
          bankIfsc.trim() ||
          bankAccountHolder.trim() ||
          bankName.trim() ||
          bankBranchName.trim() ||
          upiId.trim() ||
          hasCustomValue
      );
    }
    return Boolean(
      partyCategory ||
        name.trim() ||
        phone.trim() ||
        gstin.trim() ||
        pan.trim() ||
        email.trim() ||
        (openingBalance !== "" && openingBalance !== "0") ||
        address.trim() ||
        pincode.trim() ||
        stateName ||
        city.trim() ||
        shippingAddresses.length > 0 ||
        (creditPeriodValue !== "" && creditPeriodValue !== "30") ||
        creditPeriodUnit !== "Days" ||
        (creditLimit !== "" && creditLimit !== "0") ||
        (stepRateEnabled && stepRateInput.trim() !== "" && stepRateInput.trim() !== "0") ||
        (litreRateEnabled && litreRateInput.trim() !== "" && litreRateInput.trim() !== "0") ||
        customInventoryEnabled ||
        Object.values(ciPriceDrafts).some((v) => v.trim().length > 0) ||
        contactName.trim() ||
        contactDob ||
        bankAccountNo.trim() ||
        reEnterBankAccountNo.trim() ||
        bankIfsc.trim() ||
        bankAccountHolder.trim() ||
        bankName.trim() ||
        bankBranchName.trim() ||
        upiId.trim() ||
        hasCustomValue
    );
  }, [
    partyToEdit,
    partyType,
    defaultPartyType,
    balanceMode,
    partyCategory,
    name,
    phone,
    gstin,
    pan,
    email,
    openingBalance,
    address,
    pincode,
    stateName,
    city,
    shippingAddresses,
    seededShippingList,
    selectedShippingId,
    initialSelectedShippingId,
    creditPeriodValue,
    creditPeriodUnit,
    creditLimit,
    stepRateInput,
    litreRateInput,
    customInventoryEnabled,
    ciPriceDrafts,
    ciInitialPriceDrafts,
    stepRateEnabled,
    litreRateEnabled,
    contactName,
    contactDob,
    bankAccountNo,
    reEnterBankAccountNo,
    bankIfsc,
    bankAccountHolder,
    bankName,
    bankBranchName,
    upiId,
    customValues,
  ]);

  const requestClose = () => {
    if (isPartyDirty) {
      setLeaveConfirmOpen(true);
    } else {
      onOpenChange(false);
    }
  };

  useEffect(() => {
    if (!categoryDropdownOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (categoryBoxRef.current && !categoryBoxRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [categoryDropdownOpen]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.toLowerCase().includes(q));
  }, [categories, categorySearch]);

  const runGstinAutofill = async (cleanGstin: string) => {
    if (!isValidGSTIN(cleanGstin) || lastLookedUpGstinRef.current === cleanGstin) return;
    lastLookedUpGstinRef.current = cleanGstin;
    setGstLookingUp(true);
    setGstLookupNote(null);
    try {
      const res = await lookupGSTIN(cleanGstin);
      if (res.pan) setPan(res.pan);
      if (res.legalName || res.tradeName) {
        setName((prev) => prev.trim() || res.legalName || res.tradeName);
      }
      if (res.address) setAddress((prev) => prev.trim() || res.address);
      if (res.state) setStateName((prev) => prev || res.state);
      if (res.city) setCity((prev) => prev.trim() || res.city);
      if (res.pincode) setPincode((prev) => prev.trim() || res.pincode);
      if (res.phone) setPhone((prev) => prev.trim() || res.phone || "");
      if (res.email) setEmail((prev) => prev.trim() || res.email || "");
      if (res.category && !partyCategory) setPartyCategory(res.category);

      if (res.legalName) {
        setGstLookupNote(`Auto-filled from Tally GST (${res.legalName})`);
        toast.success(`Auto-populated details for ${res.legalName}`);
      } else if (res.state) {
        setGstLookupNote(`Detected PAN ${res.pan} • State: ${res.state}`);
      }
    } catch {
      // Ignore lookup error silently; PAN/State already extracted locally
    } finally {
      setGstLookingUp(false);
    }
  };

  const handleGstinChange = (raw: string) => {
    const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15);
    setGstin(clean);
    if (clean.length >= 12) {
      setPan(clean.slice(2, 12));
    }
    if (clean.length >= 2) {
      const st = STATE_CODE_MAP[clean.slice(0, 2)];
      if (st && !stateName) setStateName(st);
    }
    if (clean.length === 15 && isValidGSTIN(clean)) {
      void runGstinAutofill(clean);
    } else {
      setGstLookupNote(null);
    }
  };

  const handleBillingPincodeChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, "").slice(0, 6);
    setPincode(clean);
    if (clean.length === 6) {
      setPincodeLookingUp(true);
      const res = await lookupPincode(clean);
      setPincodeLookingUp(false);
      if (res) {
        if (res.state) setStateName(res.state);
        if (res.city) setCity(res.city);
      }
    }
  };

  const handleCreateCategory = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (!categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      const next = [...categories, trimmed];
      setCategories(next);
      try {
        localStorage.setItem(LOCAL_CATEGORIES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
    setPartyCategory(trimmed);
    setCategorySearch("");
    setNewCategoryName("");
    setCreateCategoryOpen(false);
    setCategoryDropdownOpen(false);
    toast.success(`Category "${trimmed}" added`);
  };

  const bankMismatch =
    Boolean(reEnterBankAccountNo.trim()) &&
    bankAccountNo.trim() !== reEnterBankAccountNo.trim();

  const canSave = name.trim().length > 0 && !bankMismatch && !saving;

  useEffect(() => {
    if (
      !open ||
      createCategoryOpen ||
      addShippingOpen ||
      leaveConfirmOpen ||
      dobPickerOpen ||
      categoryDropdownOpen
    ) {
      return;
    }
    const handleEnterSave = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "TEXTAREA" || target?.tagName === "BUTTON") return;
      if (canSave) {
        e.preventDefault();
        void submitParty(false);
      }
    };
    window.addEventListener("keydown", handleEnterSave);
    return () => window.removeEventListener("keydown", handleEnterSave);
  }, [
    open,
    createCategoryOpen,
    addShippingOpen,
    leaveConfirmOpen,
    dobPickerOpen,
    categoryDropdownOpen,
    canSave,
  ]);

  const submitParty = async (keepOpenAfterSave: boolean) => {
    if (!name.trim()) {
      toast.error("Party Name is required.");
      setActiveTab("basic");
      return;
    }
    if (bankMismatch) {
      toast.error("Bank Account Numbers do not match.");
      setActiveTab("bank");
      return;
    }

    setSaving(true);
    try {
      const numericOpening = Math.max(0, Number(openingBalance || 0));
      const balanceType = balanceMode === "collect" ? "receivable" : "payable";
      const matchedCode =
        Object.entries(STATE_CODE_MAP).find(
          ([, label]) => label.toLowerCase() === stateName.toLowerCase()
        )?.[0] || "";
      const stateCode = extractStateCode(gstin) || matchedCode || "09";

      const numericStepRate =
        partyType === "customer" && stepRateEnabled
          ? Math.max(0, Number(stepRateInput || 0))
          : 0;
      const numericLitreRate =
        partyType === "customer" && litreRateEnabled
          ? Math.max(0, Number(litreRateInput || 0))
          : 0;

      const persistPartyCustomPrices = async (savedParty: PartyRecord) => {
        if (!orgId || savedParty.party_type !== "customer") return;
        const allIds = new Set([
          ...Object.keys(ciInitialPriceDrafts),
          ...Object.keys(ciPriceDrafts),
        ]);
        const changed: Array<{ product_id: string; custom_price: number | null }> = [];
        for (const productId of allIds) {
          const prevRaw = (ciInitialPriceDrafts[productId] || "").trim();
          const nextRaw = (ciPriceDrafts[productId] || "").trim();
          if (prevRaw === nextRaw) continue;
          if (nextRaw === "") {
            changed.push({ product_id: productId, custom_price: null });
          } else {
            const parsed = Number(nextRaw);
            if (Number.isFinite(parsed) && parsed >= 0) {
              changed.push({ product_id: productId, custom_price: parsed });
            }
          }
        }
        if (changed.length > 0) {
          await partyPricesService.savePricesForParty(orgId, savedParty.id, changed);
        }
      };

      let created: PartyRecord;
      if (partyToEdit) {
        if (
          orgId &&
          isSupabaseConfigured &&
          partyToEdit.id !== "cash-sale-default" &&
          !partyToEdit.id.startsWith("local-") &&
          partyToEdit.party_type === "customer"
        ) {
          created = await partiesService.updateCustomer(orgId, partyToEdit.id, {
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            gstin: gstin.trim(),
            address: address.trim(),
            ...(stepRateEnabled
              ? {
                  step_rate: numericStepRate,
                  ...(numericStepRate !== Number(partyToEdit.step_rate || 0)
                    ? { step_rate_source: "manual" as const }
                    : {}),
                }
              : {}),
            custom_inventory_enabled: customInventoryEnabled,
            ...(litreRateEnabled
              ? {
                  litre_rate: numericLitreRate,
                  ...(numericLitreRate !== Number(partyToEdit.litre_rate || 0)
                    ? { litre_rate_source: "manual" as const }
                    : {}),
                }
              : {}),
          });
        } else {
          created = {
            ...partyToEdit,
            party_type: partyType,
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            address: address.trim(),
            city: city.trim(),
            state: stateName.trim(),
            state_code: stateCode,
            pincode: pincode.trim(),
            gstin: gstin.trim(),
            pan: pan.trim().toUpperCase(),
            credit_limit: Number(creditLimit || 0),
            opening_balance: numericOpening,
            balance_type: balanceType,
            ...(partyType === "customer"
              ? {
                  custom_inventory_enabled: customInventoryEnabled,
                }
              : {}),
            ...(partyType === "customer" && stepRateEnabled
              ? { step_rate: numericStepRate }
              : {}),
            ...(partyType === "customer" && litreRateEnabled
              ? { litre_rate: numericLitreRate }
              : {}),
          };
        }
        await persistPartyCustomPrices(created);
        toast.success(`Party "${created.name}" updated`);
        const oldPartyName = (partyToEdit.name || "").trim();
        const oldPartyAddr = (partyToEdit.address || "").trim();
        const syncedShippingAddresses = shippingAddresses.map((sa) => {
          if (sa.id !== "default-shipping") return sa;
          const trimmedName = sa.name.trim();
          const shouldSyncName =
            !trimmedName ||
            trimmedName === oldPartyName ||
            trimmedName === defaultShippingName ||
            trimmedName === "Business Name";
          const shouldSyncAddr = !sa.address.trim() || sa.address.trim() === oldPartyAddr;
          return {
            ...sa,
            name: shouldSyncName ? created.name : sa.name,
            address: shouldSyncAddr ? address.trim() : sa.address,
            pincode: shouldSyncAddr ? pincode.trim() : sa.pincode,
            state: shouldSyncAddr ? stateName.trim() : sa.state,
            city: shouldSyncAddr ? city.trim() : sa.city,
          };
        });
        const chosenShipping =
          syncedShippingAddresses.find((s) => s.id === selectedShippingId) ||
          syncedShippingAddresses[0] ||
          null;
        onCreated?.(created, {
          customValues,
          shippingAddresses: syncedShippingAddresses,
          selectedShippingAddress: chosenShipping,
        });
        onOpenChange(false);
        return;
      } else if (orgId && isSupabaseConfigured) {
        if (partyType === "customer") {
          created = await partiesService.createCustomer(orgId, {
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            gstin: gstin.trim(),
            pan: pan.trim().toUpperCase(),
            address: address.trim(),
            city: city.trim(),
            state: stateName.trim(),
            state_code: stateCode,
            pincode: pincode.trim(),
            credit_limit: Number(creditLimit || 0),
            opening_balance: numericOpening,
            balance_type: balanceType,
            custom_inventory_enabled: customInventoryEnabled,
            ...(stepRateEnabled && numericStepRate > 0
              ? { step_rate: numericStepRate, step_rate_source: "manual" as const }
              : {}),
            ...(litreRateEnabled && numericLitreRate > 0
              ? { litre_rate: numericLitreRate, litre_rate_source: "manual" as const }
              : {}),
          });
        } else {
          created = await partiesService.createSupplier(orgId, {
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim(),
            gstin: gstin.trim(),
            pan: pan.trim().toUpperCase(),
            address: address.trim(),
            city: city.trim(),
            state: stateName.trim(),
            state_code: stateCode,
            pincode: pincode.trim(),
            opening_balance: numericOpening,
            balance_type: balanceType,
          });
        }
      } else {
        created = {
          id: `local-party-${Date.now()}`,
          org_id: "local",
          party_type: partyType,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          address: address.trim(),
          city: city.trim(),
          state: stateName.trim(),
          state_code: stateCode,
          pincode: pincode.trim(),
          gstin: gstin.trim(),
          pan: pan.trim().toUpperCase(),
          credit_limit: Number(creditLimit || 0),
          opening_balance: numericOpening,
          balance_type: balanceType,
          ...(partyType === "customer"
            ? {
                custom_inventory_enabled: customInventoryEnabled,
              }
            : {}),
          ...(partyType === "customer" && stepRateEnabled
            ? { step_rate: numericStepRate }
            : {}),
          ...(partyType === "customer" && litreRateEnabled
            ? { litre_rate: numericLitreRate }
            : {}),
          is_active: true,
        };
      }

      await persistPartyCustomPrices(created);

      toast.success(
        `${partyType === "customer" ? "Customer" : "Supplier"} "${created.name}" created`
      );
      const chosenShipping =
        shippingAddresses.find((s) => s.id === selectedShippingId) ||
        shippingAddresses[0] ||
        null;
      onCreated?.(created, {
        customValues,
        shippingAddresses,
        selectedShippingAddress: chosenShipping,
      });

      if (keepOpenAfterSave) {
        resetForm();
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create party");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            requestClose();
          } else {
            onOpenChange(true);
          }
        }}
      >
        <DialogContent
          className="max-w-3xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden"
          onEscapeKeyDown={(e) => {
            if (isPartyDirty) {
              e.preventDefault();
              requestClose();
            }
          }}
          onPointerDownOutside={(e) => {
            if (isPartyDirty) {
              e.preventDefault();
              requestClose();
            }
          }}
        >
          <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
            <DialogTitle className="text-base font-bold">
              {partyToEdit ? "Edit Party" : "Create New Party"}
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
            {/* Left Sidebar */}
            <aside className="sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-border p-3 bg-muted/20 space-y-3 sm:overflow-y-auto">
              <nav className="flex sm:flex-col gap-1 overflow-x-auto no-scrollbar">
                {BASIC_TABS.map((tab) => {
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
                      <span>
                        {tab.label}
                        {tab.required && <span className="text-destructive ml-0.5">*</span>}
                      </span>
                    </button>
                  );
                })}
              </nav>

              <div className="hidden sm:block border-t border-border pt-3 space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold text-foreground">
                  Advance Details
                </p>
                {ADVANCE_TABS.filter(
                  (t) => t.id !== "custom_inventory" || partyType === "customer"
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap text-left",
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
              </div>

              {/* Mobile horizontal advance tabs */}
              <nav className="flex sm:hidden gap-1 overflow-x-auto no-scrollbar pt-1 border-t border-border">
                {ADVANCE_TABS.filter(
                  (t) => t.id !== "custom_inventory" || partyType === "customer"
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        "flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap",
                        active
                          ? "bg-primary/10 text-primary font-semibold"
                          : "text-muted-foreground hover:bg-muted"
                      )}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>

            {/* Right Form Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-background">
              {activeTab === "basic" && (
                <>
                  <div className="rounded-xl border border-border p-4 space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">
                          Party Type<span className="text-destructive">*</span>
                        </Label>
                        <div className="grid grid-cols-2 gap-2">
                          {(
                            [
                              { value: "customer", label: "Customer" },
                              { value: "supplier", label: "Supplier" },
                            ] as const
                          ).map((opt) => {
                            const selected = partyType === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => {
                                  setPartyType(opt.value);
                                  setBalanceMode(opt.value === "customer" ? "collect" : "pay");
                                }}
                                className={cn(
                                  "h-9 px-3 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors",
                                  selected
                                    ? "border-primary bg-primary/5 text-primary"
                                    : "border-input bg-background text-foreground hover:bg-muted/30"
                                )}
                              >
                                <span>{opt.label}</span>
                                <span
                                  className={cn(
                                    "w-3.5 h-3.5 rounded-full border flex items-center justify-center",
                                    selected ? "border-primary" : "border-muted-foreground/40"
                                  )}
                                >
                                  {selected && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Searchable Party Category Dropdown + Create Category */}
                      <div className="space-y-1.5" ref={categoryBoxRef}>
                        <Label className="text-[11px] font-medium">Party Category</Label>
                        <div className="relative">
                          <Input
                            value={categoryDropdownOpen ? categorySearch : partyCategory}
                            onFocus={() => {
                              setCategorySearch("");
                              setCategoryDropdownOpen(true);
                            }}
                            onChange={(e) => {
                              setCategorySearch(e.target.value);
                              if (!categoryDropdownOpen) setCategoryDropdownOpen(true);
                            }}
                            placeholder="Search Categories"
                            className="h-9 pr-8 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setCategoryDropdownOpen((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>

                          {categoryDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-lg border border-border bg-popover shadow-lg overflow-hidden">
                              {filteredCategories.length > 0 && (
                                <div className="max-h-36 overflow-y-auto divide-y divide-border/40">
                                  {filteredCategories.map((cat) => (
                                    <button
                                      key={cat}
                                      type="button"
                                      onClick={() => {
                                        setPartyCategory(cat);
                                        setCategorySearch("");
                                        setCategoryDropdownOpen(false);
                                      }}
                                      className={cn(
                                        "w-full px-3 py-2 text-xs text-left hover:bg-primary/5 transition-colors",
                                        partyCategory === cat && "bg-primary/10 text-primary font-medium"
                                      )}
                                    >
                                      {cat}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className="p-2 border-t border-border bg-background">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNewCategoryName("");
                                    setCreateCategoryOpen(true);
                                  }}
                                  className="w-full py-2 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  Create Category
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">
                          Party Name<span className="text-destructive">*</span>
                        </Label>
                        <Input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Enter Name"
                          className="h-9 text-xs"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Mobile Number</Label>
                        <Input
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="Enter Mobile Number"
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="text-[11px] font-medium">GSTIN</Label>
                          {gstLookingUp && (
                            <span className="text-[10px] text-primary flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Fetching...
                            </span>
                          )}
                        </div>
                        <div className="relative">
                          <Input
                            value={gstin}
                            onChange={(e) => handleGstinChange(e.target.value)}
                            placeholder="EX: 29XXXXX94381XX"
                            className="h-9 pr-14 text-xs font-mono uppercase"
                          />
                          {isValidGSTIN(gstin) && (
                            <button
                              type="button"
                              onClick={() => {
                                lastLookedUpGstinRef.current = "";
                                void runGstinAutofill(gstin);
                              }}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-primary hover:underline"
                            >
                              Fetch
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">PAN Number</Label>
                        <Input
                          value={pan}
                          onChange={(e) => setPan(e.target.value.toUpperCase().slice(0, 10))}
                          placeholder="Enter PAN Number"
                          className="h-9 text-xs font-mono uppercase"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-muted-foreground">
                      <span className="font-semibold text-foreground">Note:</span> You can auto
                      populate party details from GSTIN
                      {gstLookupNote && (
                        <span className="ml-2 text-emerald-600 font-medium">• {gstLookupNote}</span>
                      )}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Email</Label>
                        <Input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Enter Email"
                          className="h-9 text-xs"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Opening Balance</Label>
                        <div className="flex items-center">
                          <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                            ₹
                          </span>
                          <Input
                            type="number"
                            min={0}
                            value={openingBalance}
                            onChange={(e) => setOpeningBalance(e.target.value)}
                            className="h-9 rounded-none text-xs font-mono"
                          />
                          <Select
                            value={balanceMode}
                            onValueChange={(v) => setBalanceMode(v as "collect" | "pay")}
                          >
                            <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="collect">To Collect</SelectItem>
                              <SelectItem value="pay">To Pay</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {activeTab === "address" && (
                <>
                  <div className="rounded-xl border border-border p-4 space-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Billing Address</Label>
                      <textarea
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        rows={3}
                        placeholder="Enter Billing Address"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="text-[11px] font-medium">Pincode</Label>
                          {pincodeLookingUp && (
                            <span className="text-[10px] text-primary flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Resolving...
                            </span>
                          )}
                        </div>
                        <Input
                          value={pincode}
                          onChange={(e) => void handleBillingPincodeChange(e.target.value)}
                          placeholder="Enter Pin Code"
                          className="h-9 text-xs font-mono"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">State</Label>
                        <Select value={stateName || undefined} onValueChange={setStateName}>
                          <SelectTrigger className="h-9 text-xs">
                            <span className="flex items-center gap-1.5 truncate">
                              <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                              <SelectValue placeholder="Select State" />
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            {INDIAN_STATES.map((st) => (
                              <SelectItem key={st} value={st}>
                                {st}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <p className="text-[11px] text-muted-foreground">
                      <span className="font-semibold text-foreground">Note:</span> You can auto
                      populate State &amp; City from Pincode
                    </p>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">City</Label>
                      <Input
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Enter City"
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Shipping Addresses Card */}
                  <div className="rounded-xl border border-border p-4 space-y-2.5">
                    {shippingAddresses.map((sa) => {
                      const isSelected = selectedShippingId === sa.id;
                      return (
                        <div
                          key={sa.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedShippingId(sa.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedShippingId(sa.id);
                            }
                          }}
                          className={cn(
                            "flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-xs cursor-pointer transition-colors",
                            isSelected
                              ? "border-primary bg-primary/5"
                              : "border-border hover:bg-muted/30"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">
                              {sa.name || name.trim() || partyToEdit?.name || "Business Name"}
                            </p>
                            {sa.address && (
                              <p className="text-[11px] text-muted-foreground truncate">
                                {sa.address}
                              </p>
                            )}
                            {(sa.city || sa.state || sa.pincode) && (
                              <p className="text-[11px] text-muted-foreground">
                                {[sa.city, sa.state, sa.pincode].filter(Boolean).join(", ")}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="Edit Shipping Address"
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingShippingEntry(sa);
                                setAddShippingOpen(true);
                              }}
                            >
                              <SquarePen className="w-3.5 h-3.5" />
                            </Button>
                            {shippingAddresses.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                title="Delete Shipping Address"
                                className="h-7 w-7 text-destructive"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShippingAddresses((prev) => {
                                    const next = prev.filter((x) => x.id !== sa.id);
                                    if (selectedShippingId === sa.id) {
                                      setSelectedShippingId(next[0]?.id || null);
                                    }
                                    return next;
                                  });
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            <span
                              aria-hidden="true"
                              className={cn(
                                "w-4 h-4 rounded-full border-2 flex items-center justify-center",
                                isSelected ? "border-primary" : "border-muted-foreground/40"
                              )}
                            >
                              {isSelected && <span className="w-2 h-2 rounded-full bg-primary" />}
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingShippingEntry(null);
                        setAddShippingOpen(true);
                      }}
                      className="w-full py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add New Shipping Address
                    </button>
                  </div>
                </>
              )}

              {activeTab === "credit" && (
                <div className="space-y-3">
                  <div className="rounded-xl border border-border p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Credit Period</Label>
                        <div className="flex items-center">
                          <Input
                            type="number"
                            min={0}
                            value={creditPeriodValue}
                            onChange={(e) => setCreditPeriodValue(e.target.value)}
                            className="h-9 rounded-r-none text-xs font-mono"
                          />
                          <Select
                            value={creditPeriodUnit}
                            onValueChange={(v) =>
                              setCreditPeriodUnit(v as "Days" | "Weeks" | "Months")
                            }
                          >
                            <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Days">Days</SelectItem>
                              <SelectItem value="Weeks">Weeks</SelectItem>
                              <SelectItem value="Months">Months</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Credit Limit</Label>
                        <div className="flex items-center">
                          <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                            ₹
                          </span>
                          <Input
                            type="number"
                            min={0}
                            value={creditLimit}
                            onChange={(e) => setCreditLimit(e.target.value)}
                            className="h-9 rounded-l-none text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {partyType === "customer" && (
                    <div className="rounded-xl border border-border p-4 space-y-3">
                      {(stepRateEnabled || litreRateEnabled) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {stepRateEnabled && (
                            <div className="space-y-1.5">
                              <Label className="text-[11px] font-medium">
                                Ladder Per-Step Rate (₹/Step)
                              </Label>
                              <div className="flex items-center">
                                <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                                  ₹
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={stepRateInput}
                                  onChange={(e) => setStepRateInput(e.target.value)}
                                  placeholder="e.g. 500"
                                  className="h-9 rounded-l-none text-xs font-mono"
                                />
                              </div>
                            </div>
                          )}

                          {litreRateEnabled && (
                            <div className="space-y-1.5">
                              <Label className="text-[11px] font-medium">
                                Tank Per-Litre Rate (₹/Litre)
                              </Label>
                              <div className="flex items-center">
                                <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                                  ₹
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={litreRateInput}
                                  onChange={(e) => setLitreRateInput(e.target.value)}
                                  placeholder="e.g. 4.50"
                                  className="h-9 rounded-l-none text-xs font-mono"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div
                        className={`${
                          stepRateEnabled || litreRateEnabled ? "pt-2 border-t border-border " : ""
                        }flex items-center justify-between gap-3`}
                      >
                        <div className="space-y-0.5">
                          <p className="text-xs font-semibold text-foreground">
                            Custom Inventory
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Enable custom per-product pricing for this party.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {customInventoryEnabled && (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              className="h-auto p-0 text-[11px]"
                              onClick={() => setActiveTab("custom_inventory")}
                            >
                              Set Prices →
                            </Button>
                          )}
                          <Switch
                            aria-label="Custom Inventory Pricing"
                            checked={customInventoryEnabled}
                            onCheckedChange={setCustomInventoryEnabled}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "custom_inventory" && partyType === "customer" && (
                <PartyProductPricesEditor
                  partyName={name || partyToEdit?.name}
                  customInventoryEnabled={customInventoryEnabled}
                  onToggleCustomInventory={setCustomInventoryEnabled}
                  products={ciProducts}
                  loadingProducts={ciLoadingProducts}
                  priceDrafts={ciPriceDrafts}
                  onChangePriceDraft={(productId, val) =>
                    setCiPriceDrafts((prev) => ({ ...prev, [productId]: val }))
                  }
                />
              )}

              {activeTab === "contact" && (
                <div className="rounded-xl border border-border p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Contact Person Name</Label>
                      <Input
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Ex: Ankit Mishra"
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5 relative">
                      <Label className="text-[11px] font-medium">Date of Birth</Label>
                      <button
                        type="button"
                        onClick={() => setDobPickerOpen((v) => !v)}
                        className="w-full h-9 px-3 rounded-md border border-input bg-background text-xs flex items-center justify-between text-left hover:bg-muted/20 transition-colors"
                      >
                        <span
                          className={
                            contactDob ? "text-foreground" : "text-muted-foreground"
                          }
                        >
                          {contactDob ? formatDobDisplay(contactDob) : "Select Date"}
                        </span>
                        <Calendar className="w-4 h-4 text-muted-foreground" />
                      </button>

                      {dobPickerOpen && (
                        <InlineCalendarPopover
                          value={contactDob}
                          onCancel={() => setDobPickerOpen(false)}
                          onConfirm={(iso) => {
                            setContactDob(iso);
                            setDobPickerOpen(false);
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "bank" && (
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">
                        Bank Account Number<span className="text-destructive">*</span>
                      </Label>
                      <Input
                        value={bankAccountNo}
                        onChange={(e) => setBankAccountNo(e.target.value)}
                        placeholder="Ex: 123456789"
                        className="h-9 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">
                        Re-Enter Bank Account Number<span className="text-destructive">*</span>
                      </Label>
                      <Input
                        value={reEnterBankAccountNo}
                        onChange={(e) => setReEnterBankAccountNo(e.target.value)}
                        placeholder="Ex: 123456789"
                        className={cn(
                          "h-9 text-xs font-mono",
                          bankMismatch && "border-destructive focus-visible:ring-destructive"
                        )}
                      />
                      {bankMismatch && (
                        <p className="text-[10px] text-destructive">
                          Account numbers do not match
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">IFSC Code</Label>
                      <Input
                        value={bankIfsc}
                        onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                        placeholder="Ex: ICIC0001234"
                        className="h-9 text-xs font-mono uppercase"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Account Holder&apos;s Name</Label>
                      <Input
                        value={bankAccountHolder}
                        onChange={(e) => setBankAccountHolder(e.target.value)}
                        placeholder="Ex: Babu Lal"
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Bank Name</Label>
                      <Input
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="Ex: ICICI Bank"
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Branch Name</Label>
                      <Input
                        value={bankBranchName}
                        onChange={(e) => setBankBranchName(e.target.value)}
                        placeholder="Ex: Mumbai"
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">UPI ID</Label>
                      <Input
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="Ex: babulal@upi"
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "custom" && (
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="rounded-lg bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20 px-3.5 py-2.5 flex items-center gap-2 text-xs">
                    <Info className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span>To add/manage party custom fields go to</span>
                    <button
                      type="button"
                      onClick={() => onOpenPartySettings?.()}
                      className="text-primary font-semibold inline-flex items-center gap-1 hover:underline"
                    >
                      Party Settings
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {customFieldDefs.filter((f) => f.name.trim()).length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {customFieldDefs
                        .filter((f) => f.name.trim())
                        .map((cf) => (
                          <div key={cf.id} className="space-y-1.5">
                            <Label className="text-[11px] font-medium">{cf.name}</Label>
                            <Input
                              value={customValues[cf.id] || ""}
                              onChange={(e) =>
                                setCustomValues((prev) => ({
                                  ...prev,
                                  [cf.id]: e.target.value,
                                }))
                              }
                              placeholder={`Enter ${cf.name}`}
                              className="h-9 text-xs"
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="px-5 py-3 border-t border-border bg-muted/10 flex-row items-center justify-between gap-2 shrink-0">
            <Button type="button" variant="outline" size="sm" onClick={requestClose}>
              Cancel
            </Button>
            <div className="flex items-center gap-2">
              {!partyToEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canSave}
                  onClick={() => submitParty(true)}
                >
                  Save &amp; New
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={!canSave}
                onClick={() => submitParty(false)}
              >
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Nested Modal: Create New Category */}
      <Dialog open={createCategoryOpen} onOpenChange={setCreateCategoryOpen}>
        <DialogContent className="max-w-sm p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-5 py-4 border-b border-border">
            <DialogTitle className="text-sm font-bold">Create New Category</DialogTitle>
          </DialogHeader>
          <div className="p-5 space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Category Name</Label>
            <Input
              autoFocus
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCreateCategory();
                }
              }}
              placeholder="Ex: VIP Parties"
              className="h-10 text-xs"
            />
          </div>
          <DialogFooter className="px-5 py-3 border-t border-border flex-row justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCreateCategoryOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!newCategoryName.trim()}
              onClick={handleCreateCategory}
            >
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Nested Modal: Add / Edit Shipping Address */}
      <AddShippingAddressModal
        open={addShippingOpen}
        onOpenChange={(next) => {
          setAddShippingOpen(next);
          if (!next) setEditingShippingEntry(null);
        }}
        initialEntry={editingShippingEntry}
        billing={{
          name: name.trim() || partyToEdit?.name || "",
          address,
          pincode,
          state: stateName,
          city,
        }}
        onSave={(entry) => {
          setShippingAddresses((prev) => {
            const exists = prev.some((item) => item.id === entry.id);
            return exists
              ? prev.map((item) => (item.id === entry.id ? entry : item))
              : [...prev, entry];
          });
          setSelectedShippingId(entry.id);
          setEditingShippingEntry(null);
        }}
      />

      {/* Unsaved Changes Confirmation Dialog */}
      <UnsavedChangesDialog
        open={leaveConfirmOpen}
        onLeave={() => {
          setLeaveConfirmOpen(false);
          onOpenChange(false);
        }}
        onStay={() => setLeaveConfirmOpen(false)}
      />
    </>
  );
}

function AddShippingAddressModal({
  open,
  onOpenChange,
  initialEntry = null,
  billing,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialEntry?: ShippingAddressEntry | null;
  billing: { name?: string; address: string; pincode: string; state: string; city: string };
  onSave: (entry: ShippingAddressEntry) => void;
}) {
  const [shippingName, setShippingName] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [sameAsBilling, setSameAsBilling] = useState(false);
  const [pin, setPin] = useState("");
  const [stateName, setStateName] = useState("");
  const [city, setCity] = useState("");
  const [lookingUp, setLookingUp] = useState(false);

  useEffect(() => {
    if (open) {
      const seededName =
        initialEntry?.name && initialEntry.name !== "Business Name"
          ? initialEntry.name
          : billing.name || "";
      setShippingName(seededName);
      setShippingAddress(initialEntry?.address || "");
      setSameAsBilling(false);
      setPin(initialEntry?.pincode || "");
      setStateName(initialEntry?.state || "");
      setCity(initialEntry?.city || "");
    }
  }, [open, initialEntry, billing.name]);

  const handleToggleSameAsBilling = (checked: boolean) => {
    setSameAsBilling(checked);
    if (checked) {
      if (!shippingName.trim() && billing.name) {
        setShippingName(billing.name);
      }
      setShippingAddress(billing.address);
      setPin(billing.pincode);
      setStateName(billing.state);
      setCity(billing.city);
    }
  };

  const handlePinChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, "").slice(0, 6);
    setPin(clean);
    if (clean.length === 6) {
      setLookingUp(true);
      const res = await lookupPincode(clean);
      setLookingUp(false);
      if (res) {
        if (res.state) setStateName(res.state);
        if (res.city) setCity(res.city);
      }
    }
  };

  const canSave = shippingName.trim().length > 0 && shippingAddress.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border">
          <DialogTitle className="text-sm font-bold">Add Shipping Address</DialogTitle>
        </DialogHeader>
        <div className="p-5 space-y-3.5 max-h-[68vh] overflow-y-auto">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-medium">
              Shipping Name<span className="text-destructive">*</span>
            </Label>
            <Input
              value={shippingName}
              onChange={(e) => setShippingName(e.target.value)}
              placeholder="Enter Name"
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-[11px] font-medium">
                Shipping Address<span className="text-destructive">*</span>
              </Label>
              <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                <Checkbox
                  checked={sameAsBilling}
                  onCheckedChange={(checked) => handleToggleSameAsBilling(Boolean(checked))}
                />
                <span>Same as Billing Address</span>
              </label>
            </div>
            <textarea
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              rows={3}
              placeholder="Enter Shipping Address"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-medium">Pincode</Label>
                {lookingUp && <Loader2 className="w-3 h-3 animate-spin text-primary" />}
              </div>
              <Input
                value={pin}
                onChange={(e) => void handlePinChange(e.target.value)}
                placeholder="Enter pin code"
                className="h-9 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-medium">State</Label>
              <Select value={stateName || undefined} onValueChange={setStateName}>
                <SelectTrigger className="h-9 text-xs">
                  <span className="flex items-center gap-1.5 truncate">
                    <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <SelectValue placeholder="Select State" />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {INDIAN_STATES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground">Note:</span> You can auto populate
            State &amp; City from Pincode
          </p>

          <div className="space-y-1.5">
            <Label className="text-[11px] font-medium">City</Label>
            <Input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Enter City"
              className="h-9 text-xs"
            />
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t border-border bg-muted/10 flex-row justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSave}
            onClick={() => {
              onSave({
                id: initialEntry?.id || `ship-${Date.now()}`,
                name: shippingName.trim(),
                address: shippingAddress.trim(),
                pincode: pin.trim(),
                state: stateName.trim(),
                city: city.trim(),
              });
              onOpenChange(false);
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InlineCalendarPopover({
  value,
  onCancel,
  onConfirm,
}: {
  value: string;
  onCancel: () => void;
  onConfirm: (isoDate: string) => void;
}) {
  const initialDate = value ? new Date(value + "T00:00:00") : new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [selectedIso, setSelectedIso] = useState(
    value ||
      `${initialDate.getFullYear()}-${String(initialDate.getMonth() + 1).padStart(2, "0")}-${String(
        initialDate.getDate()
      ).padStart(2, "0")}`
  );

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

  const cells: Array<{ day: number; monthOffset: number }> = [];
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    cells.push({ day: prevMonthDays - i, monthOffset: -1 });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ day: d, monthOffset: 0 });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: cells.length - (firstDayOfWeek + daysInMonth) + 1, monthOffset: 1 });
  }

  return (
    <div className="absolute right-0 top-full mt-1.5 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-popover p-3.5 shadow-xl space-y-3">
      <p className="text-xs font-semibold text-center">Select Date</p>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 border border-border rounded-md px-1.5 py-1">
          <button
            type="button"
            onClick={() => {
              if (viewMonth === 0) {
                setViewMonth(11);
                setViewYear((y) => y - 1);
              } else {
                setViewMonth((m) => m - 1);
              }
            }}
            className="p-0.5 hover:bg-muted rounded"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-medium w-20 text-center">{MONTHS[viewMonth]}</span>
          <button
            type="button"
            onClick={() => {
              if (viewMonth === 11) {
                setViewMonth(0);
                setViewYear((y) => y + 1);
              } else {
                setViewMonth((m) => m + 1);
              }
            }}
            className="p-0.5 hover:bg-muted rounded"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 border border-border rounded-md px-1.5 py-1">
          <button
            type="button"
            onClick={() => setViewYear((y) => y - 1)}
            className="p-0.5 hover:bg-muted rounded"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs font-medium w-11 text-center">{viewYear}</span>
          <button
            type="button"
            onClick={() => setViewYear((y) => y + 1)}
            className="p-0.5 hover:bg-muted rounded"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-muted-foreground font-medium py-1">
            {w}
          </span>
        ))}
        {cells.map((cell, idx) => {
          const cellDate = new Date(viewYear, viewMonth + cell.monthOffset, cell.day);
          const iso = `${cellDate.getFullYear()}-${String(cellDate.getMonth() + 1).padStart(
            2,
            "0"
          )}-${String(cellDate.getDate()).padStart(2, "0")}`;
          const isSelected = iso === selectedIso;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setSelectedIso(iso)}
              className={cn(
                "h-7 w-7 mx-auto rounded-full text-[11px] flex items-center justify-center transition-colors",
                cell.monthOffset !== 0 && "text-muted-foreground/40",
                isSelected
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "hover:bg-muted"
              )}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-end gap-3 pt-1 border-t border-border">
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
        >
          CANCEL
        </button>
        <button
          type="button"
          onClick={() => onConfirm(selectedIso)}
          className="text-[11px] font-semibold text-primary hover:underline"
        >
          OK
        </button>
      </div>
    </div>
  );
}
