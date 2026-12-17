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
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  productsService,
  PRODUCT_ITEM_KIND_LABELS,
  resolveProductItemKind,
  isLadderItemKind,
  isTankItemKind,
  type ProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { partyPricesService } from "@/services/partyPricesService";
import { resolveStorePricingFeatures } from "@/config/brand";
import { useOrganization } from "@/hooks/useOrganization";
import { inferTankLitres } from "@/utils/stepPricing";
import { isSupabaseConfigured } from "@/integrations/supabase/client";
import type { PartyCustomFieldDef } from "@/hooks/useStoreSettings";
import { searchHSNCodes, searchSACCodes } from "@/utils/hsnLookup";
import { UnsavedChangesDialog } from "@/components/common/UnsavedChangesDialog";
import { Switch } from "@/components/ui/switch";
import { cn, formatINR } from "@/lib/utils";
import { toast } from "sonner";
import {
  Barcode,
  ChevronDown,
  Droplets,
  ExternalLink,
  FileText,
  IndianRupee,
  Info,
  Package,
  PackagePlus,
  Pause,
  Plus,
  Search,
  TableProperties,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";

type ItemSectionTab =
  | "basic"
  | "stock"
  | "pricing"
  | "other"
  | "party_prices"
  | "custom";

interface MeasuringUnitOption {
  code: string;
  label: string;
}

const MEASURING_UNITS: MeasuringUnitOption[] = [
  { code: "PCS", label: "Pieces(PCS)" },
  { code: "BOX", label: "Box(BOX)" },
  { code: "PKT", label: "Packet(PKT)" },
  { code: "KG", label: "Kilogram(KG)" },
  { code: "GM", label: "Gram(GM)" },
  { code: "LTR", label: "Litre(LTR)" },
  { code: "ML", label: "Millilitre(ML)" },
  { code: "MTR", label: "Metre(MTR)" },
  { code: "CM", label: "Centimetre(CM)" },
  { code: "FT", label: "Feet(FT)" },
  { code: "IN", label: "Inch(IN)" },
  { code: "SQFT", label: "Square Feet(SQFT)" },
  { code: "SQM", label: "Square Metre(SQM)" },
  { code: "CBM", label: "Cubic Metre(CBM)" },
  { code: "DOZ", label: "Dozen(DOZ)" },
  { code: "PRS", label: "Pair(PRS)" },
  { code: "SET", label: "Set(SET)" },
  { code: "BDL", label: "Bundle(BDL)" },
  { code: "CTN", label: "Carton(CTN)" },
  { code: "CRT", label: "Crate(CRT)" },
  { code: "BAG", label: "Bag(BAG)" },
  { code: "BTL", label: "Bottle(BTL)" },
  { code: "CAN", label: "Can(CAN)" },
  { code: "ROL", label: "Roll(ROL)" },
  { code: "SHT", label: "Sheet(SHT)" },
  { code: "STP", label: "Strip(STP)" },
  { code: "PAC", label: "Pack(PAC)" },
  { code: "UNT", label: "Unit(UNT)" },
  { code: "NOS", label: "Numbers(NOS)" },
  { code: "QTL", label: "Quintal(QTL)" },
  { code: "TON", label: "Tonne(TON)" },
  { code: "HRS", label: "Hours(HRS)" },
  { code: "DAY", label: "Days(DAY)" },
  { code: "MON", label: "Months(MON)" },
  { code: "YRS", label: "Years(YRS)" },
];

interface GstRateOption {
  id: string;
  label: string;
  rate: number;
}

const GST_RATE_OPTIONS: GstRateOption[] = [
  { id: "none", label: "None", rate: 0 },
  { id: "exempted", label: "Exempted", rate: 0 },
  { id: "gst_0", label: "GST @ 0%", rate: 0 },
  { id: "gst_0.1", label: "GST @ 0.1%", rate: 0.1 },
  { id: "gst_0.25", label: "GST @ 0.25%", rate: 0.25 },
  { id: "gst_1.5", label: "GST @ 1.5%", rate: 1.5 },
  { id: "gst_3", label: "GST @ 3%", rate: 3 },
  { id: "gst_5", label: "GST @ 5%", rate: 5 },
  { id: "gst_6", label: "GST @ 6%", rate: 6 },
  { id: "gst_8.9", label: "GST @ 8.9%", rate: 8.9 },
  { id: "gst_12", label: "GST @ 12%", rate: 12 },
  { id: "gst_13.8", label: "GST @ 13.8%", rate: 13.8 },
  { id: "gst_18", label: "GST @ 18%", rate: 18 },
  { id: "gst_14_cess_12", label: "GST @ 14% + cess @ 12%", rate: 26 },
  { id: "gst_28", label: "GST @ 28%", rate: 28 },
  { id: "gst_28_cess_5", label: "GST @ 28% + Cess @ 5%", rate: 33 },
  { id: "gst_40", label: "GST @ 40%", rate: 40 },
  { id: "gst_28_cess_36", label: "GST @ 28% + Cess @ 36%", rate: 64 },
  { id: "gst_28_cess_60", label: "GST @ 28% + Cess @ 60%", rate: 88 },
];

const LOCAL_ITEM_CATEGORIES_KEY = "himgiri_biller_item_categories";

const PRODUCT_ADVANCE_TABS: Array<{
  id: ItemSectionTab;
  label: string;
  icon: typeof PackagePlus;
}> = [
  { id: "stock", label: "Stock Details", icon: PackagePlus },
  { id: "pricing", label: "Pricing Details", icon: IndianRupee },
  { id: "party_prices", label: "Party Wise Prices", icon: Users },
  { id: "custom", label: "Custom Fields", icon: TableProperties },
];

const SERVICE_ADVANCE_TABS: Array<{
  id: ItemSectionTab;
  label: string;
  icon: typeof PackagePlus;
}> = [
  { id: "other", label: "Other Details", icon: Pause },
  { id: "party_prices", label: "Party Wise Prices", icon: Users },
  { id: "custom", label: "Custom Fields", icon: TableProperties },
];

function loadSavedItemCategories(seed: string[]): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_ITEM_CATEGORIES_KEY);
    const saved = raw ? (JSON.parse(raw) as string[]) : [];
    const merged = new Set([...seed, ...(Array.isArray(saved) ? saved : [])]);
    return Array.from(merged).filter(Boolean).sort();
  } catch {
    return Array.from(new Set(seed)).filter(Boolean).sort();
  }
}

interface CreateNewItemModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId?: string | null;
  itemToEdit?: ProductRecord | null;
  defaultItemKind?: ProductItemKind;
  existingCategories?: string[];
  customFieldDefs?: PartyCustomFieldDef[];
  onOpenItemSettings?: () => void;
  onCreated?: (product: ProductRecord) => void;
}

export function CreateNewItemModal({
  open,
  onOpenChange,
  orgId,
  itemToEdit = null,
  defaultItemKind,
  existingCategories = [],
  customFieldDefs = [],
  onOpenItemSettings,
  onCreated,
}: CreateNewItemModalProps) {
  const { org, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isLitreRateEnabled: litreRateEnabled } = resolveStorePricingFeatures({
    org,
    isPrimarySeller,
    isStepRateEnabled,
    isLitreRateEnabled,
  });
  const [activeTab, setActiveTab] = useState<ItemSectionTab>("basic");
  const [saving, setSaving] = useState(false);

  // Basic Details
  const [itemType, setItemType] = useState<"product" | "service">(
    defaultItemKind === "service" ? "service" : "product"
  );
  const [productKind, setProductKind] = useState<Exclude<ProductItemKind, "service">>(
    defaultItemKind && defaultItemKind !== "service" ? defaultItemKind : "general"
  );
  const [trackInStockflow, setTrackInStockflow] = useState<boolean>(
    defaultItemKind ? defaultItemKind !== "general" && defaultItemKind !== "service" && defaultItemKind !== "tank" : false
  );
  const [tankLitres, setTankLitres] = useState("");
  const [categories, setCategories] = useState<string[]>(() =>
    loadSavedItemCategories(existingCategories)
  );
  const [category, setCategory] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const categoryBoxRef = useRef<HTMLDivElement>(null);

  const [itemName, setItemName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [salesPrice, setSalesPrice] = useState("");
  const [salesTaxMode, setSalesTaxMode] = useState<"with_tax" | "without_tax">("with_tax");
  const [gstOptionId, setGstOptionId] = useState("none");
  const [gstSearch, setGstSearch] = useState("");
  const [gstDropdownOpen, setGstDropdownOpen] = useState(false);
  const gstBoxRef = useRef<HTMLDivElement>(null);

  const [unitCode, setUnitCode] = useState("PCS");
  const [unitSearch, setUnitSearch] = useState("");
  const [unitDropdownOpen, setUnitDropdownOpen] = useState(false);
  const [openingStock, setOpeningStock] = useState("");

  // Stock Details
  const [itemCode, setItemCode] = useState("");
  const [barcodeGenerated, setBarcodeGenerated] = useState(false);
  const [viewBarcodeOpen, setViewBarcodeOpen] = useState(false);
  const [hsnCode, setHsnCode] = useState("");
  const [findHsnOpen, setFindHsnOpen] = useState(false);
  const [hsnQuery, setHsnQuery] = useState("");

  const [showAltUnit, setShowAltUnit] = useState(false);
  const [secondaryUnitCode, setSecondaryUnitCode] = useState("");
  const [secondaryUnitSearch, setSecondaryUnitSearch] = useState("");
  const [secondaryUnitDropdownOpen, setSecondaryUnitDropdownOpen] = useState(false);
  const [conversionRate, setConversionRate] = useState("");

  const [asOfDate, setAsOfDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [showLowStockWarning, setShowLowStockWarning] = useState(false);
  const [lowStockQty, setLowStockQty] = useState("");
  const [description, setDescription] = useState("");
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ name: string; previewUrl: string }>>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Service-specific fields
  const [serviceCode, setServiceCode] = useState("");
  const [sacCode, setSacCode] = useState("");
  const [findSacOpen, setFindSacOpen] = useState(false);
  const [sacQuery, setSacQuery] = useState("");

  // Pricing Details
  const [purchasePrice, setPurchasePrice] = useState("");
  const [purchaseTaxMode, setPurchaseTaxMode] = useState<"with_tax" | "without_tax">("with_tax");
  const [salesDiscountPercent, setSalesDiscountPercent] = useState("");

  // Custom Fields
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  // Party Wise Prices
  const [partyCustomers, setPartyCustomers] = useState<PartyRecord[]>([]);
  const [loadingPartyPrices, setLoadingPartyPrices] = useState(false);
  const [partyPriceSearch, setPartyPriceSearch] = useState("");
  const [showAllPartiesInPriceTab, setShowAllPartiesInPriceTab] = useState(false);
  const [partyPriceDrafts, setPartyPriceDrafts] = useState<Record<string, string>>({});
  const [initialPartyPriceDrafts, setInitialPartyPriceDrafts] = useState<Record<string, string>>({});
  const [togglingPartyPriceId, setTogglingPartyPriceId] = useState<string | null>(null);

  // Leave confirmation
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [pendingOpenItemSettings, setPendingOpenItemSettings] = useState(false);

  const resetForm = () => {
    setActiveTab("basic");
    const initKind = defaultItemKind || "general";
    setItemType(initKind === "service" ? "service" : "product");
    setProductKind(initKind !== "service" ? initKind : "general");
    setTrackInStockflow(initKind !== "general" && initKind !== "service" && initKind !== "tank");
    setTankLitres("");
    setCategories(loadSavedItemCategories(existingCategories));
    setCategory("");
    setCategorySearch("");
    setCategoryDropdownOpen(false);
    setItemName("");
    setNameTouched(false);
    setSalesPrice("");
    setSalesTaxMode("with_tax");
    setGstOptionId("none");
    setGstSearch("");
    setGstDropdownOpen(false);
    setUnitCode("PCS");
    setUnitSearch("");
    setUnitDropdownOpen(false);
    setOpeningStock("");
    setItemCode("");
    setBarcodeGenerated(false);
    setViewBarcodeOpen(false);
    setHsnCode("");
    setFindHsnOpen(false);
    setHsnQuery("");
    setShowAltUnit(false);
    setSecondaryUnitCode("");
    setSecondaryUnitSearch("");
    setSecondaryUnitDropdownOpen(false);
    setConversionRate("");
    setAsOfDate(new Date().toISOString().split("T")[0]);
    setShowLowStockWarning(false);
    setLowStockQty("");
    setDescription("");
    setUploadedFiles([]);
    setServiceCode("");
    setSacCode("");
    setFindSacOpen(false);
    setSacQuery("");
    setPurchasePrice("");
    setPurchaseTaxMode("with_tax");
    setSalesDiscountPercent("");
    setCustomValues({});
    setPartyPriceSearch("");
    setShowAllPartiesInPriceTab(false);
    setPartyPriceDrafts({});
    setInitialPartyPriceDrafts({});
    setLeaveConfirmOpen(false);
    setPendingOpenItemSettings(false);
  };

  useEffect(() => {
    if (open) {
      resetForm();
      if (itemToEdit) {
        const matchedGst =
          GST_RATE_OPTIONS.find((g) => g.rate === Number(itemToEdit.gst_rate ?? 0)) ||
          GST_RATE_OPTIONS[0];
        const matchedUnit =
          MEASURING_UNITS.find(
            (u) => u.code.toUpperCase() === (itemToEdit.unit || "PCS").toUpperCase()
          ) || MEASURING_UNITS[0];

        const resolvedKind = resolveProductItemKind(itemToEdit);
        setItemType(resolvedKind === "service" ? "service" : "product");
        if (resolvedKind !== "service") {
          setProductKind(resolvedKind);
        }
        setTrackInStockflow(
          Boolean(itemToEdit.track_in_stockflow || itemToEdit.stockflow_item_id)
        );
        setTankLitres(
          itemToEdit.litres && itemToEdit.litres > 0 ? String(itemToEdit.litres) : ""
        );
        setCategory(itemToEdit.category || "");
        setItemName(itemToEdit.name || "");
        setSalesPrice(
          itemToEdit.selling_price > 0 ? String(itemToEdit.selling_price) : ""
        );
        setGstOptionId(matchedGst.id);
        setUnitCode(matchedUnit.code);
        setOpeningStock(
          itemToEdit.stock_quantity !== undefined ? String(itemToEdit.stock_quantity) : ""
        );
        setItemCode(itemToEdit.sku || itemToEdit.barcode || "");
        setBarcodeGenerated(Boolean(itemToEdit.barcode));
        setHsnCode(itemToEdit.hsn_code || "");
        if (itemToEdit.alt_unit) {
          setShowAltUnit(true);
          setSecondaryUnitCode(itemToEdit.alt_unit.toUpperCase());
          setConversionRate(
            itemToEdit.alt_unit_conversion ? String(itemToEdit.alt_unit_conversion) : ""
          );
        }
        if (itemToEdit.low_stock_alert && itemToEdit.low_stock_alert !== 5) {
          setShowLowStockWarning(true);
          setLowStockQty(String(itemToEdit.low_stock_alert));
        }
        setPurchasePrice(
          itemToEdit.purchase_price > 0 ? String(itemToEdit.purchase_price) : ""
        );
      }
    }
  }, [open, itemToEdit, defaultItemKind]);

  useEffect(() => {
    if (!open || !orgId) return;
    let cancelled = false;
    setLoadingPartyPrices(true);
    const loadList: [
      Promise<PartyRecord[]>,
      Promise<Array<{ party_id: string; custom_price: number }>>
    ] = [
      partiesService.listCustomers(orgId),
      itemToEdit
        ? partyPricesService.listForProduct(orgId, itemToEdit.id)
        : Promise.resolve([]),
    ];
    Promise.all(loadList)
      .then(([custs, prices]) => {
        if (cancelled) return;
        setPartyCustomers(custs);
        const map: Record<string, string> = {};
        for (const p of prices) {
          map[p.party_id] = String(p.custom_price);
        }
        setPartyPriceDrafts(map);
        setInitialPartyPriceDrafts(map);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPartyPrices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, orgId, itemToEdit]);

  // Close inline dropdowns on outside click
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (categoryBoxRef.current && !categoryBoxRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
      if (gstBoxRef.current && !gstBoxRef.current.contains(e.target as Node)) {
        setGstDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const selectedUnit =
    MEASURING_UNITS.find((u) => u.code === unitCode) || MEASURING_UNITS[0];
  const selectedSecondaryUnit = MEASURING_UNITS.find(
    (u) => u.code === secondaryUnitCode
  );
  const selectedGstOption =
    GST_RATE_OPTIONS.find((g) => g.id === gstOptionId) || GST_RATE_OPTIONS[0];

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    return q
      ? categories.filter((c) => c.toLowerCase().includes(q))
      : categories;
  }, [categories, categorySearch]);

  const filteredGstOptions = useMemo(() => {
    const q = gstSearch.trim().toLowerCase();
    return q
      ? GST_RATE_OPTIONS.filter((g) => g.label.toLowerCase().includes(q))
      : GST_RATE_OPTIONS;
  }, [gstSearch]);

  const filteredUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    return q
      ? MEASURING_UNITS.filter(
          (u) =>
            u.label.toLowerCase().includes(q) || u.code.toLowerCase().includes(q)
        )
      : MEASURING_UNITS;
  }, [unitSearch]);

  const filteredSecondaryUnits = useMemo(() => {
    const q = secondaryUnitSearch.trim().toLowerCase();
    const list = MEASURING_UNITS.filter((u) => u.code !== unitCode);
    return q
      ? list.filter(
          (u) =>
            u.label.toLowerCase().includes(q) || u.code.toLowerCase().includes(q)
        )
      : list;
  }, [secondaryUnitSearch, unitCode]);

  const hsnResults = useMemo(() => searchHSNCodes(hsnQuery), [hsnQuery]);
  const sacResults = useMemo(() => searchSACCodes(sacQuery), [sacQuery]);

  const advanceTabs =
    itemType === "service" ? SERVICE_ADVANCE_TABS : PRODUCT_ADVANCE_TABS;

  const isItemDirty = useMemo(() => {
    const hasCustom = Object.values(customValues).some((v) => v.trim().length > 0);
    if (itemToEdit) {
      const initialGst =
        GST_RATE_OPTIONS.find((g) => g.rate === Number(itemToEdit.gst_rate ?? 0))?.id ||
        GST_RATE_OPTIONS[0].id;
      const initialUnit =
        MEASURING_UNITS.find(
          (u) => u.code.toUpperCase() === (itemToEdit.unit || "PCS").toUpperCase()
        )?.code || "PCS";
      const initialSales =
        itemToEdit.selling_price > 0 ? String(itemToEdit.selling_price) : "";
      const initialPurchase =
        itemToEdit.purchase_price > 0 ? String(itemToEdit.purchase_price) : "";
      const initialStock =
        itemToEdit.stock_quantity !== undefined ? String(itemToEdit.stock_quantity) : "";
      const initialCode = itemToEdit.sku || itemToEdit.barcode || "";
      const initialLitres =
        itemToEdit.litres && itemToEdit.litres > 0 ? String(itemToEdit.litres) : "";
      return Boolean(
        category !== (itemToEdit.category || "") ||
          itemName.trim() !== (itemToEdit.name || "").trim() ||
          salesPrice.trim() !== initialSales ||
          gstOptionId !== initialGst ||
          unitCode !== initialUnit ||
          openingStock.trim() !== initialStock ||
          itemCode.trim() !== initialCode ||
          hsnCode.trim() !== (itemToEdit.hsn_code || "") ||
          purchasePrice.trim() !== initialPurchase ||
          tankLitres.trim() !== initialLitres ||
          JSON.stringify(partyPriceDrafts) !== JSON.stringify(initialPartyPriceDrafts) ||
          description.trim() ||
          uploadedFiles.length > 0 ||
          salesDiscountPercent.trim() ||
          hasCustom
      );
    }
    return Boolean(
      itemType !== "product" ||
        category ||
        itemName.trim() ||
        salesPrice.trim() ||
        gstOptionId !== "none" ||
        unitCode !== "PCS" ||
        openingStock.trim() ||
        serviceCode.trim() ||
        sacCode.trim() ||
        itemCode.trim() ||
        hsnCode.trim() ||
        tankLitres.trim() ||
        showAltUnit ||
        showLowStockWarning ||
        description.trim() ||
        uploadedFiles.length > 0 ||
        purchasePrice.trim() ||
        salesDiscountPercent.trim() ||
        Object.values(partyPriceDrafts).some((v) => v.trim().length > 0) ||
        hasCustom
    );
  }, [
    itemToEdit,
    itemType,
    category,
    itemName,
    salesPrice,
    gstOptionId,
    unitCode,
    openingStock,
    serviceCode,
    sacCode,
    itemCode,
    hsnCode,
    showAltUnit,
    showLowStockWarning,
    description,
    uploadedFiles.length,
    purchasePrice,
    tankLitres,
    salesDiscountPercent,
    partyPriceDrafts,
    initialPartyPriceDrafts,
    customValues,
  ]);

  const conversionRateMissing =
    itemType === "product" &&
    showAltUnit &&
    Boolean(secondaryUnitCode) &&
    !conversionRate.trim();

  const canSave = itemName.trim().length > 0 && !conversionRateMissing && !saving;

  const requestClose = () => {
    if (!isItemDirty) {
      onOpenChange(false);
      return;
    }
    setPendingOpenItemSettings(false);
    setLeaveConfirmOpen(true);
  };

  const handleClickItemSettings = () => {
    if (isItemDirty) {
      setPendingOpenItemSettings(true);
      setLeaveConfirmOpen(true);
    } else {
      onOpenChange(false);
      onOpenItemSettings?.();
    }
  };

  const handleGenerateBarcode = () => {
    if (barcodeGenerated && itemCode.trim()) {
      setViewBarcodeOpen(true);
      return;
    }
    const generated = `915${Math.floor(10000000 + Math.random() * 90000000)}`;
    setItemCode(generated);
    setBarcodeGenerated(true);
    toast.success(`Generated barcode ${generated}`);
  };

  const handleFilesAdded = (files: FileList | null) => {
    if (!files) return;
    const valid: Array<{ name: string; previewUrl: string }> = [];
    Array.from(files).forEach((file) => {
      if (uploadedFiles.length + valid.length >= 5) return;
      if (!["image/png", "image/jpeg", "image/jpg"].includes(file.type)) {
        toast.error(`${file.name}: Only PNG or JPEG images are supported.`);
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.error(`${file.name}: File size must not exceed 5 MB.`);
        return;
      }
      valid.push({ name: file.name, previewUrl: URL.createObjectURL(file) });
    });
    if (valid.length > 0) {
      setUploadedFiles((prev) => [...prev, ...valid].slice(0, 5));
    }
  };

  const handleCreateCategory = () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (!categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      const next = [...categories, trimmed].sort();
      setCategories(next);
      try {
        localStorage.setItem(LOCAL_ITEM_CATEGORIES_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
    setCategory(trimmed);
    setCategorySearch("");
    setNewCategoryName("");
    setCreateCategoryOpen(false);
    setCategoryDropdownOpen(false);
    toast.success(`Category "${trimmed}" added`);
  };

  const handleSaveItem = async () => {
    setNameTouched(true);
    if (!itemName.trim()) {
      setActiveTab("basic");
      toast.error(
        itemType === "service"
          ? "Please enter the service name."
          : "Please enter the item name."
      );
      return;
    }
    if (conversionRateMissing) {
      setActiveTab("stock");
      toast.error("Please enter the conversion rate.");
      return;
    }

    setSaving(true);
    try {
      const gstRate = selectedGstOption.rate;
      const numericSales = Number(salesPrice || 0);
      const numericPurchase = itemType === "service" ? 0 : Number(purchasePrice || 0);
      const numericOpening = itemType === "service" ? 0 : Number(openingStock || 0);
      const numericLowStock = showLowStockWarning ? Number(lowStockQty || 5) : 5;
      const resolvedSku =
        itemType === "service" ? serviceCode.trim() : itemCode.trim();
      const resolvedHsn =
        itemType === "service" ? sacCode.trim() : hsnCode.trim();

      const resolvedItemKind: ProductItemKind =
        itemType === "service" ? "service" : productKind;
      const defaultCat =
        itemType === "service"
          ? "Services"
          : isTankItemKind(productKind)
          ? "Water Tanks"
          : productKind === "component"
          ? "Components & Parts"
          : productKind === "raw_material"
          ? "Raw Materials"
          : isLadderItemKind(productKind)
          ? "Step Ladders"
          : "General";
      const explicitLitresNum = Number(tankLitres || 0);
      const isTankCandidate =
        itemType === "product" &&
        litreRateEnabled &&
        (isTankItemKind(productKind) || /\btanks?\b/i.test(`${itemName} ${category}`));
      const resolvedLitres =
        itemType === "product" && litreRateEnabled
          ? explicitLitresNum > 0
            ? Math.round(explicitLitresNum * 100) / 100
            : isTankCandidate
            ? inferTankLitres(itemName, undefined, category || defaultCat, resolvedItemKind, true)
            : null
          : itemToEdit?.litres ?? null;

      const persistProductPartyPrices = async (savedProduct: ProductRecord) => {
        if (!orgId) return;
        const allPartyIds = new Set([
          ...Object.keys(initialPartyPriceDrafts),
          ...Object.keys(partyPriceDrafts),
        ]);
        const changed: Array<{ party_id: string; custom_price: number | null }> = [];
        for (const pid of allPartyIds) {
          const prevRaw = (initialPartyPriceDrafts[pid] || "").trim();
          const nextRaw = (partyPriceDrafts[pid] || "").trim();
          if (prevRaw === nextRaw) continue;
          if (nextRaw === "") {
            changed.push({ party_id: pid, custom_price: null });
          } else {
            const parsed = Number(nextRaw);
            if (Number.isFinite(parsed) && parsed >= 0) {
              changed.push({ party_id: pid, custom_price: parsed });
            }
          }
        }
        if (changed.length > 0) {
          await partyPricesService.savePricesForProduct(orgId, savedProduct.id, changed);
        }
      };

      let created: ProductRecord;
      if (itemToEdit) {
        const patch: Partial<ProductRecord> = {
          name: itemName.trim(),
          sku: resolvedSku || itemToEdit.sku,
          barcode:
            itemType === "product" && barcodeGenerated
              ? itemCode.trim()
              : itemToEdit.barcode,
          hsn_code: resolvedHsn || (isTankItemKind(productKind) ? "39251000" : itemToEdit.hsn_code),
          category: category.trim() || itemToEdit.category || defaultCat,
          item_kind: resolvedItemKind,
          track_in_stockflow: itemType === "service" ? false : trackInStockflow,
          ...(litreRateEnabled ? { litres: resolvedLitres ?? null } : {}),
          unit: selectedUnit.code,
          alt_unit:
            itemType === "product" && showAltUnit && secondaryUnitCode
              ? secondaryUnitCode
              : null,
          alt_unit_conversion:
            itemType === "product" && showAltUnit && conversionRate
              ? Number(conversionRate)
              : null,
          selling_price: numericSales,
          purchase_price: numericPurchase,
          mrp: itemToEdit.mrp > 0 ? itemToEdit.mrp : numericSales,
          gst_rate: gstRate,
          stock_quantity: numericOpening,
          low_stock_alert: numericLowStock,
        };
        if (orgId && isSupabaseConfigured && !itemToEdit.id.startsWith("local-prod-")) {
          created = await productsService.update(orgId, itemToEdit.id, patch);
        } else {
          created = { ...itemToEdit, ...patch };
        }
        await persistProductPartyPrices(created);
        toast.success(`Item "${created.name}" updated`);
        onCreated?.(created);
        onOpenChange(false);
        return;
      } else if (orgId && isSupabaseConfigured) {
        created = await productsService.create(orgId, {
          name: itemName.trim(),
          sku: resolvedSku || undefined,
          barcode: itemType === "product" && barcodeGenerated ? itemCode.trim() : "",
          hsn_code: resolvedHsn || (isTankItemKind(productKind) ? "39251000" : undefined),
          category: category.trim() || defaultCat,
          item_kind: resolvedItemKind,
          track_in_stockflow: itemType === "service" ? false : trackInStockflow,
          ...(resolvedLitres != null ? { litres: resolvedLitres } : {}),
          unit: selectedUnit.code,
          alt_unit:
            itemType === "product" && showAltUnit && secondaryUnitCode
              ? secondaryUnitCode
              : null,
          alt_unit_conversion:
            itemType === "product" && showAltUnit && conversionRate
              ? Number(conversionRate)
              : null,
          selling_price: numericSales,
          purchase_price: numericPurchase,
          gst_rate: gstRate,
          stock_quantity: numericOpening,
          low_stock_alert: numericLowStock,
        });
      } else {
        created = {
          id: `local-prod-${Date.now()}`,
          org_id: orgId || "local",
          name: itemName.trim(),
          sku: resolvedSku || `ITM-${Date.now().toString(36).toUpperCase()}`,
          barcode: itemType === "product" && barcodeGenerated ? itemCode.trim() : "",
          hsn_code: resolvedHsn || (itemType === "service" ? "9987" : isTankItemKind(productKind) ? "39251000" : "7616"),
          category: category.trim() || defaultCat,
          item_kind: resolvedItemKind,
          track_in_stockflow: itemType === "service" ? false : trackInStockflow,
          material: "",
          ...(resolvedLitres != null ? { litres: resolvedLitres } : {}),
          unit: selectedUnit.code,
          alt_unit:
            itemType === "product" && showAltUnit && secondaryUnitCode
              ? secondaryUnitCode
              : null,
          alt_unit_conversion:
            itemType === "product" && showAltUnit && conversionRate
              ? Number(conversionRate)
              : null,
          purchase_price: numericPurchase,
          selling_price: numericSales,
          mrp: numericSales,
          gst_rate: gstRate,
          stock_quantity: numericOpening,
          low_stock_alert: numericLowStock,
          is_active: true,
        };
      }

      await persistProductPartyPrices(created);
      toast.success(`Item "${created.name}" created`);
      onCreated?.(created);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create item");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) requestClose();
          else onOpenChange(true);
        }}
      >
        <DialogContent
          className="max-w-3xl max-h-[90dvh] flex flex-col p-0 gap-0 overflow-hidden"
          onEscapeKeyDown={(e) => {
            if (findHsnOpen || findSacOpen) {
              e.preventDefault();
              setFindHsnOpen(false);
              setFindSacOpen(false);
              return;
            }
            e.preventDefault();
            requestClose();
          }}
          onPointerDownOutside={(e) => {
            if (findHsnOpen || findSacOpen) {
              e.preventDefault();
              return;
            }
            e.preventDefault();
            requestClose();
          }}
        >
          <DialogHeader className="px-5 py-3.5 border-b border-border shrink-0">
            <DialogTitle className="text-base font-bold">
              {itemToEdit ? "Edit Item" : "Create New Item"}
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
            {/* Left Sidebar */}
            <aside className="sm:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-border p-3 bg-muted/20 space-y-3 sm:overflow-y-auto">
              <button
                type="button"
                onClick={() => setActiveTab("basic")}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors text-left",
                  activeTab === "basic"
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>
                  Basic Details <span className="text-destructive">*</span>
                </span>
              </button>

              <div className="hidden sm:block border-t border-border pt-3 space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold text-foreground">
                  Advance Details
                </p>
                {advanceTabs.map((tab) => {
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

              <nav className="flex sm:hidden gap-1 overflow-x-auto no-scrollbar pt-1 border-t border-border">
                {advanceTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap",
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
                <div className="rounded-xl border border-border p-4 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Item Type */}
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">
                        Item Type <span className="text-destructive">*</span>
                      </Label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { value: "product", label: "Product" },
                            { value: "service", label: "Service" },
                          ] as const
                        ).map((opt) => {
                          const selected = itemType === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                setItemType(opt.value);
                                if (opt.value === "service" && (activeTab === "stock" || activeTab === "pricing")) {
                                  setActiveTab("basic");
                                } else if (opt.value === "product" && activeTab === "other") {
                                  setActiveTab("basic");
                                }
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

                    {/* Category */}
                    <div className="space-y-1.5" ref={categoryBoxRef}>
                      <Label className="text-[11px] font-medium">Category</Label>
                      <div className="relative">
                        <Input
                          value={categoryDropdownOpen ? categorySearch : category}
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
                                      setCategory(cat);
                                      setCategorySearch("");
                                      setCategoryDropdownOpen(false);
                                    }}
                                    className={cn(
                                      "w-full px-3 py-2 text-xs text-left hover:bg-primary/5 transition-colors",
                                      category === cat && "bg-primary/10 text-primary font-medium"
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
                                Add Category
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Product Classification (Ladder vs Water Tank vs Component vs Non-Ladder General) */}
                  {itemType === "product" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-muted/30 border border-border/80">
                      {litreRateEnabled && (
                        <div className="sm:col-span-2 flex flex-wrap items-center gap-1.5 pb-1">
                          <span className="text-[11px] font-medium text-muted-foreground mr-1">
                            Quick Type:
                          </span>
                          {(
                            [
                              { kind: "finished", label: "Ladder" },
                              { kind: "tank", label: "Water Tank", icon: true },
                              { kind: "component", label: "Component" },
                              { kind: "general", label: "General" },
                            ] as const
                          ).map((preset) => {
                            const active = productKind === preset.kind;
                            return (
                              <button
                                key={preset.kind}
                                type="button"
                                onClick={() => {
                                  setProductKind(preset.kind);
                                  if (preset.kind === "tank") {
                                    setTrackInStockflow(false);
                                  } else if (preset.kind !== "general") {
                                    setTrackInStockflow(true);
                                  }
                                }}
                                className={cn(
                                  "px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors",
                                  active
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                                )}
                              >
                                {"icon" in preset && preset.icon && (
                                  <Droplets className="w-3 h-3" />
                                )}
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <div className="space-y-1">
                        <Label className="text-[11px] font-medium">
                          Inventory Classification
                        </Label>
                        <Select
                          value={productKind}
                          onValueChange={(v) => {
                            const next = v as Exclude<ProductItemKind, "service">;
                            setProductKind(next);
                            if (next !== "general" && next !== "tank") {
                              setTrackInStockflow(true);
                            } else if (next === "tank") {
                              setTrackInStockflow(false);
                            }
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs bg-background">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(
                              litreRateEnabled || productKind === "tank"
                                ? (["finished", "assembly", "tank", "component", "raw_material", "general"] as const)
                                : (["finished", "assembly", "component", "raw_material", "general"] as const)
                            ).map((k) => (
                              <SelectItem key={k} value={k}>
                                {PRODUCT_ITEM_KIND_LABELS[k]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <label className="flex items-center gap-2 pt-4 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={trackInStockflow}
                          onChange={(e) => setTrackInStockflow(e.target.checked)}
                          className="rounded border-input accent-primary h-4 w-4"
                        />
                        <span>Sync stock changes with StockFlow warehouse</span>
                      </label>
                      {litreRateEnabled &&
                        (productKind === "tank" ||
                          /\btanks?\b/i.test(`${itemName} ${category}`)) && (
                          <div className="sm:col-span-2 space-y-1 pt-2 border-t border-border/60">
                            <Label className="text-[11px] font-medium">
                              Tank Capacity (Litres) — for Per-Litre Pricing
                            </Label>
                            <div className="flex items-center max-w-xs">
                              <Input
                                type="number"
                                min={0}
                                step="any"
                                value={tankLitres}
                                onChange={(e) => setTankLitres(e.target.value)}
                                placeholder={
                                  inferTankLitres(itemName, undefined, category, productKind, true)
                                    ? `Auto-detected: ${inferTankLitres(
                                        itemName,
                                        undefined,
                                        category,
                                        productKind,
                                        true
                                      )}`
                                    : "ex: 1000"
                                }
                                className="h-8 rounded-r-none text-xs font-mono bg-background"
                              />
                              <span className="h-8 px-2.5 rounded-r-md border border-l-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground font-mono">
                                LTR
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                              <span className="text-[10px] text-muted-foreground mr-0.5">
                                Quick Size:
                              </span>
                              {[300, 500, 750, 1000, 1500, 2000, 3000, 5000].map((size) => {
                                const selectedSize = Number(tankLitres) === size;
                                return (
                                  <button
                                    key={size}
                                    type="button"
                                    onClick={() => {
                                      setTankLitres(String(size));
                                      if (
                                        !itemName.trim() ||
                                        /^Himgiri \d+(?:\.\d+)?L Water Tank$/i.test(itemName.trim())
                                      ) {
                                        setItemName(`Himgiri ${size}L Water Tank`);
                                      }
                                    }}
                                    className={cn(
                                      "px-2 py-0.5 rounded border text-[11px] font-mono transition-colors",
                                      selectedSize
                                        ? "border-primary bg-primary/10 text-primary font-bold"
                                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                                    )}
                                  >
                                    {size}L
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {/* Item Name / Service Name */}
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-medium">
                      {itemType === "service" ? "Service Name" : "Item Name"}{" "}
                      <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      autoFocus
                      value={itemName}
                      onBlur={() => setNameTouched(true)}
                      onChange={(e) => setItemName(e.target.value)}
                      placeholder={
                        itemType === "service"
                          ? "ex: Mobile service"
                          : productKind === "tank"
                          ? "ex: Himgiri 1000L Water Tank"
                          : "ex: Maggie 20gm"
                      }
                      className={cn(
                        "h-9 text-xs",
                        nameTouched && !itemName.trim() && "border-destructive"
                      )}
                    />
                    {nameTouched && !itemName.trim() && (
                      <p className="text-[11px] text-destructive">
                        {itemType === "service"
                          ? "Please enter the service name"
                          : "Please enter the item name"}
                      </p>
                    )}
                  </div>

                  {/* Sales Price & GST Tax Rate */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Sales Price</Label>
                      <div className="flex items-center">
                        <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                          ₹
                        </span>
                        <Input
                          type="number"
                          min={0}
                          value={salesPrice}
                          onChange={(e) => setSalesPrice(e.target.value)}
                          placeholder="ex: ₹200"
                          className="h-9 rounded-none text-xs font-mono"
                        />
                        <Select
                          value={salesTaxMode}
                          onValueChange={(v) =>
                            setSalesTaxMode(v as "with_tax" | "without_tax")
                          }
                        >
                          <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs shrink-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="with_tax">With Tax</SelectItem>
                            <SelectItem value="without_tax">Without Tax</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* GST Tax Rate (%) */}
                    <div className="space-y-1.5" ref={gstBoxRef}>
                      <Label className="text-[11px] font-medium">GST Tax Rate(%)</Label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          value={gstDropdownOpen ? gstSearch : selectedGstOption.label}
                          onFocus={() => {
                            setGstSearch("");
                            setGstDropdownOpen(true);
                          }}
                          onChange={(e) => {
                            setGstSearch(e.target.value);
                            if (!gstDropdownOpen) setGstDropdownOpen(true);
                          }}
                          className="h-9 pl-8 pr-8 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setGstDropdownOpen((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>

                        {gstDropdownOpen && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-lg border border-border bg-popover shadow-lg max-h-56 overflow-y-auto divide-y divide-border/40">
                            {filteredGstOptions.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setGstOptionId(opt.id);
                                  setGstSearch("");
                                  setGstDropdownOpen(false);
                                }}
                                className={cn(
                                  "w-full px-3 py-2 text-xs text-left hover:bg-primary/5 transition-colors",
                                  gstOptionId === opt.id &&
                                    "bg-primary/10 text-primary font-semibold"
                                )}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Measuring Unit & Opening Stock */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SearchableUnitField
                      label="Measuring Unit"
                      value={selectedUnit}
                      search={unitSearch}
                      onSearchChange={setUnitSearch}
                      dropdownOpen={unitDropdownOpen}
                      onDropdownOpenChange={setUnitDropdownOpen}
                      options={filteredUnits}
                      onSelect={(code) => {
                        setUnitCode(code);
                        if (secondaryUnitCode === code) setSecondaryUnitCode("");
                      }}
                    />

                    {itemType === "product" ? (
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Opening Stock</Label>
                        <div className="flex items-center">
                          <Input
                            type="number"
                            min={0}
                            value={openingStock}
                            onChange={(e) => setOpeningStock(e.target.value)}
                            placeholder={`ex: 150 ${selectedUnit.code}`}
                            className="h-9 rounded-r-none text-xs font-mono"
                          />
                          <span className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-muted/30 flex items-center text-xs text-muted-foreground shrink-0 font-mono">
                            {selectedUnit.code}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label className="text-[11px] font-medium">Service Code</Label>
                        <Input
                          value={serviceCode}
                          onChange={(e) => setServiceCode(e.target.value)}
                          placeholder="Enter Service Code"
                          className="h-9 text-xs font-mono"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === "stock" && (
                <div className="rounded-xl border border-border p-4 space-y-4">
                  {/* Item Code + Generate Barcode & HSN Code + Find HSN Code */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Item Code</Label>
                      <div className="flex items-center">
                        <Input
                          value={itemCode}
                          onChange={(e) => {
                            setItemCode(e.target.value);
                            if (!e.target.value.trim()) setBarcodeGenerated(false);
                          }}
                          placeholder="ex: ITM12549"
                          className="h-9 rounded-r-none text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={handleGenerateBarcode}
                          className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-colors shrink-0"
                        >
                          {barcodeGenerated && itemCode.trim()
                            ? "View Barcode"
                            : "Generate Barcode"}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">HSN code</Label>
                      <Input
                        value={hsnCode}
                        onChange={(e) => setHsnCode(e.target.value)}
                        placeholder="ex: 4010"
                        className="h-9 text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setHsnQuery(hsnCode || itemName || "");
                          setFindHsnOpen(true);
                        }}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        Find HSN Code
                      </button>
                    </div>
                  </div>

                  {/* Measuring Unit */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <SearchableUnitField
                      label="Measuring Unit"
                      value={selectedUnit}
                      search={unitSearch}
                      onSearchChange={setUnitSearch}
                      dropdownOpen={unitDropdownOpen}
                      onDropdownOpenChange={setUnitDropdownOpen}
                      options={filteredUnits}
                      onSelect={(code) => {
                        setUnitCode(code);
                        if (secondaryUnitCode === code) setSecondaryUnitCode("");
                      }}
                    />
                  </div>

                  {/* Alternative Unit */}
                  {!showAltUnit ? (
                    <button
                      type="button"
                      onClick={() => setShowAltUnit(true)}
                      className="text-xs font-semibold text-primary flex items-center gap-1 hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Alternative Unit
                    </button>
                  ) : (
                    <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <SearchableUnitField
                          label="Secondary Unit"
                          placeholder="Select Secondary Unit"
                          value={selectedSecondaryUnit}
                          search={secondaryUnitSearch}
                          onSearchChange={setSecondaryUnitSearch}
                          dropdownOpen={secondaryUnitDropdownOpen}
                          onDropdownOpenChange={setSecondaryUnitDropdownOpen}
                          options={filteredSecondaryUnits}
                          onSelect={(code) => setSecondaryUnitCode(code)}
                        />

                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-medium">
                            Conversion Rate <span className="text-destructive">*</span>
                          </Label>
                          <div
                            className={cn(
                              "flex items-center rounded-md border overflow-hidden bg-background",
                              conversionRateMissing
                                ? "border-destructive"
                                : "border-input"
                            )}
                          >
                            <span className="h-9 px-2.5 bg-muted/30 border-r border-input flex items-center text-xs text-muted-foreground font-mono shrink-0">
                              1 {selectedUnit.code} =
                            </span>
                            <Input
                              type="number"
                              min={0}
                              step="any"
                              value={conversionRate}
                              onChange={(e) => setConversionRate(e.target.value)}
                              placeholder="Enter Conversion Rate"
                              className="h-9 border-0 rounded-none text-xs font-mono focus-visible:ring-0"
                            />
                            <span className="h-9 px-2.5 bg-muted/30 border-l border-input flex items-center text-xs text-muted-foreground font-mono shrink-0">
                              {selectedSecondaryUnit?.code || "Unit"}
                            </span>
                          </div>
                          {conversionRateMissing && (
                            <p className="text-[11px] text-destructive">
                              Please enter the conversion rate
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setShowAltUnit(false);
                          setSecondaryUnitCode("");
                          setConversionRate("");
                        }}
                        className="text-xs font-semibold text-primary flex items-center gap-1 hover:underline"
                      >
                        <X className="w-3.5 h-3.5" />
                        Remove Alternative Unit
                      </button>
                    </div>
                  )}

                  {/* Opening Stock & As of Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Opening Stock</Label>
                      <div className="flex items-center">
                        <Input
                          type="number"
                          min={0}
                          value={openingStock}
                          onChange={(e) => setOpeningStock(e.target.value)}
                          placeholder={`ex: 150 ${selectedUnit.code}`}
                          className="h-9 rounded-r-none text-xs font-mono"
                        />
                        <span className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-muted/30 flex items-center text-xs text-muted-foreground shrink-0 font-mono">
                          {selectedUnit.code}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">As of Date</Label>
                      <Input
                        type="date"
                        value={asOfDate}
                        onChange={(e) => setAsOfDate(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Low stock quantity warning */}
                  {!showLowStockWarning ? (
                    <button
                      type="button"
                      onClick={() => setShowLowStockWarning(true)}
                      className="text-xs font-semibold text-primary flex items-center gap-1.5 hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Enable Low stock quantity warning</span>
                      <Info className="w-3.5 h-3.5 text-muted-foreground" />
                    </button>
                  ) : (
                    <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-2.5">
                      <div className="space-y-1.5 max-w-xs">
                        <Label className="text-[11px] font-medium">
                          Low Stock Quantity
                        </Label>
                        <div className="flex items-center">
                          <Input
                            type="number"
                            min={0}
                            value={lowStockQty}
                            onChange={(e) => setLowStockQty(e.target.value)}
                            placeholder="Enter Low Stock Quantity"
                            className="h-9 rounded-r-none text-xs font-mono"
                          />
                          <span className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-muted/30 flex items-center text-xs text-muted-foreground shrink-0 font-mono">
                            {selectedUnit.code}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setShowLowStockWarning(false);
                          setLowStockQty("");
                        }}
                        className="text-xs font-semibold text-primary flex items-center gap-1.5 hover:underline"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Remove Low stock quantity warning</span>
                        <Info className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  )}

                  {/* Description */}
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-medium">Description</Label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={2}
                      placeholder="Enter Description"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  {/* Image Dropzone */}
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleFilesAdded(e.dataTransfer.files);
                    }}
                    className="rounded-lg border border-dashed border-border p-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-muted/10"
                  >
                    <div className="flex items-center gap-3 text-xs">
                      <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center text-muted-foreground shrink-0">
                        <Upload className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-foreground">
                          Please select or drag and drop 5 files.
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Maximum of 5 images in PNG or JPEG, file size no more than 5 MB
                        </p>
                      </div>
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={(e) => handleFilesAdded(e.target.files)}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-8 text-xs bg-primary/10 text-primary hover:bg-primary/20 shrink-0"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Select File
                    </Button>
                  </div>

                  {uploadedFiles.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {uploadedFiles.map((f, idx) => (
                        <div
                          key={`${f.name}-${idx}`}
                          className="relative w-16 h-16 rounded-lg border border-border overflow-hidden"
                        >
                          <img
                            src={f.previewUrl}
                            alt={f.name}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setUploadedFiles((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white flex items-center justify-center"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === "pricing" && (
                <div className="rounded-xl border border-border p-4 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Sales Price</Label>
                      <div className="flex items-center">
                        <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                          ₹
                        </span>
                        <Input
                          type="number"
                          min={0}
                          value={salesPrice}
                          onChange={(e) => setSalesPrice(e.target.value)}
                          placeholder="ex: ₹200"
                          className="h-9 rounded-none text-xs font-mono"
                        />
                        <Select
                          value={salesTaxMode}
                          onValueChange={(v) =>
                            setSalesTaxMode(v as "with_tax" | "without_tax")
                          }
                        >
                          <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs shrink-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="with_tax">With Tax</SelectItem>
                            <SelectItem value="without_tax">Without Tax</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium">Purchase Price</Label>
                      <div className="flex items-center">
                        <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-xs text-muted-foreground">
                          ₹
                        </span>
                        <Input
                          type="number"
                          min={0}
                          value={purchasePrice}
                          onChange={(e) => setPurchasePrice(e.target.value)}
                          placeholder="ex: ₹200"
                          className="h-9 rounded-none text-xs font-mono"
                        />
                        <Select
                          value={purchaseTaxMode}
                          onValueChange={(v) =>
                            setPurchaseTaxMode(v as "with_tax" | "without_tax")
                          }
                        >
                          <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs shrink-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="with_tax">With Tax</SelectItem>
                            <SelectItem value="without_tax">Without Tax</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5" ref={gstBoxRef}>
                      <Label className="text-[11px] font-medium">GST Tax Rate(%)</Label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          value={gstDropdownOpen ? gstSearch : selectedGstOption.label}
                          onFocus={() => {
                            setGstSearch("");
                            setGstDropdownOpen(true);
                          }}
                          onChange={(e) => {
                            setGstSearch(e.target.value);
                            if (!gstDropdownOpen) setGstDropdownOpen(true);
                          }}
                          className="h-9 pl-8 pr-8 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setGstDropdownOpen((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>

                        {gstDropdownOpen && (
                          <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-lg border border-border bg-popover shadow-lg max-h-56 overflow-y-auto divide-y divide-border/40">
                            {filteredGstOptions.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setGstOptionId(opt.id);
                                  setGstSearch("");
                                  setGstDropdownOpen(false);
                                }}
                                className={cn(
                                  "w-full px-3 py-2 text-xs text-left hover:bg-primary/5 transition-colors",
                                  gstOptionId === opt.id &&
                                    "bg-primary/10 text-primary font-semibold"
                                )}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] font-medium flex items-center gap-1">
                        <span>Discount on Sales Price</span>
                        <Info className="w-3.5 h-3.5 text-muted-foreground" />
                      </Label>
                      <div className="flex items-center">
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          value={salesDiscountPercent}
                          onChange={(e) => setSalesDiscountPercent(e.target.value)}
                          placeholder="ex: 12"
                          className="h-9 rounded-r-none text-xs font-mono"
                        />
                        <span className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-muted/30 flex items-center text-xs text-muted-foreground">
                          %
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "other" && (
                <div className="rounded-xl border border-border p-4 space-y-4">
                  <div className="space-y-1.5 max-w-xs">
                    <Label className="text-[11px] font-medium">SAC code</Label>
                    <Input
                      value={sacCode}
                      onChange={(e) => setSacCode(e.target.value)}
                      placeholder="Enter SAC code"
                      className="h-9 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSacQuery(sacCode || itemName || "");
                        setFindSacOpen(true);
                      }}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Find SAC Code
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-medium">Description</Label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={3}
                      placeholder="Enter Description"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
              )}

              {activeTab === "party_prices" && (() => {
                const customEnabledParties = partyCustomers.filter(
                  (c) => Boolean(c.custom_inventory_enabled) || Boolean(partyPriceDrafts[c.id])
                );
                const pool = showAllPartiesInPriceTab ? partyCustomers : customEnabledParties;
                const q = partyPriceSearch.trim().toLowerCase();
                const visibleParties = pool.filter((c) => {
                  if (!q) return true;
                  return (
                    c.name.toLowerCase().includes(q) ||
                    (c.phone || "").toLowerCase().includes(q) ||
                    (c.gstin || "").toLowerCase().includes(q)
                  );
                });

                const handleTogglePartyCustomInvInModal = async (cust: PartyRecord, nextVal: boolean) => {
                  if (!orgId) return;
                  setTogglingPartyPriceId(cust.id);
                  try {
                    const updated = await partiesService.updateCustomer(orgId, cust.id, {
                      custom_inventory_enabled: nextVal,
                    });
                    setPartyCustomers((prev) =>
                      prev.map((p) => (p.id === cust.id ? updated : p))
                    );
                    toast.success(
                      nextVal
                        ? `Custom Inventory enabled for ${cust.name}`
                        : `Custom Inventory disabled for ${cust.name}`
                    );
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : "Failed to update Custom Inventory toggle"
                    );
                  } finally {
                    setTogglingPartyPriceId(null);
                  }
                };

                return (
                  <div className="rounded-xl border border-border overflow-hidden flex flex-col min-h-[340px]">
                    <div className="p-3.5 border-b border-border bg-muted/20 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Users className="w-4 h-4 text-primary" />
                          <p className="text-xs font-bold text-foreground">
                            Party Wise Prices ({customEnabledParties.length} Custom Inventory enabled)
                          </p>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Default Selling Price: {formatINR(Number(salesPrice || itemToEdit?.selling_price || 0))}.
                          Leave blank to use default / step / litre rate.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={showAllPartiesInPriceTab ? "secondary" : "outline"}
                        className="h-8 text-[11px]"
                        onClick={() => setShowAllPartiesInPriceTab((prev) => !prev)}
                      >
                        {showAllPartiesInPriceTab
                          ? `Showing All Parties (${partyCustomers.length})`
                          : `Show All Parties (${partyCustomers.length})`}
                      </Button>
                    </div>

                    <div className="p-3 border-b border-border bg-background">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <Input
                          value={partyPriceSearch}
                          onChange={(e) => setPartyPriceSearch(e.target.value)}
                          placeholder="Search party by name, phone, or GSTIN..."
                          className="h-8 pl-8 text-xs"
                        />
                      </div>
                    </div>

                    {loadingPartyPrices ? (
                      <div className="flex-1 flex items-center justify-center p-8 text-xs text-muted-foreground">
                        Loading parties...
                      </div>
                    ) : visibleParties.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                        <div className="w-12 h-12 rounded-xl bg-muted/40 border border-border flex items-center justify-center text-primary">
                          <Package className="w-6 h-6" />
                        </div>
                        <div className="max-w-sm space-y-1">
                          <p className="text-xs font-semibold text-foreground">
                            {customEnabledParties.length === 0
                              ? "No parties have Custom Inventory enabled yet"
                              : "No matching parties found"}
                          </p>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            {customEnabledParties.length === 0
                              ? "Turn on the Custom Inventory toggle for any party in Parties & Khata, or show all parties below to enable it directly."
                              : "Try a different search query or click Show All Parties."}
                          </p>
                        </div>
                        {!showAllPartiesInPriceTab && partyCustomers.length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-xs"
                            onClick={() => setShowAllPartiesInPriceTab(true)}
                          >
                            Show All Parties ({partyCustomers.length})
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="flex-1 max-h-64 overflow-y-auto divide-y divide-border/60">
                        {visibleParties.map((cust) => {
                          const enabled = Boolean(cust.custom_inventory_enabled);
                          const val = partyPriceDrafts[cust.id] ?? "";
                          return (
                            <div
                              key={cust.id}
                              className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-muted/20"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="font-semibold text-foreground truncate">{cust.name}</p>
                                  <Badge
                                    variant={enabled ? "secondary" : "outline"}
                                    className="text-[10px] px-1.5 py-0"
                                  >
                                    {enabled ? "Custom Inventory ON" : "Custom Inventory OFF"}
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {cust.phone || "No phone"} • GSTIN: {cust.gstin || "Unregistered"}
                                </p>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <Switch
                                  aria-label={`Custom Inventory for ${cust.name}`}
                                  disabled={togglingPartyPriceId === cust.id}
                                  checked={enabled}
                                  onCheckedChange={(checked) =>
                                    void handleTogglePartyCustomInvInModal(cust, checked)
                                  }
                                />
                                <div className="flex items-center">
                                  <span className="h-8 px-2 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-[11px] text-muted-foreground">
                                    ₹
                                  </span>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    aria-label={`Party price for ${cust.name}`}
                                    disabled={!enabled}
                                    value={val}
                                    onChange={(e) =>
                                      setPartyPriceDrafts((prev) => ({
                                        ...prev,
                                        [cust.id]: e.target.value,
                                      }))
                                    }
                                    placeholder={
                                      enabled
                                        ? String(Number(salesPrice || itemToEdit?.selling_price || 0))
                                        : "Off"
                                    }
                                    className="h-8 w-28 rounded-l-none text-xs font-mono text-right"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {activeTab === "custom" && (
                <div className="rounded-xl border border-border p-4 space-y-4 min-h-[340px] flex flex-col">
                  <div className="rounded-lg bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20 px-3.5 py-2.5 flex items-center gap-2 text-xs">
                    <Info className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span>To add/manage item custom fields go to</span>
                    <button
                      type="button"
                      onClick={handleClickItemSettings}
                      className="text-primary font-semibold inline-flex items-center gap-1 hover:underline"
                    >
                      Item Settings
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {customFieldDefs.filter((f) => f.name.trim()).length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-2">
                      <div className="w-12 h-12 rounded-xl bg-muted/40 flex items-center justify-center text-primary">
                        <TableProperties className="w-6 h-6" />
                      </div>
                      <p className="text-xs text-muted-foreground max-w-[200px]">
                        You don&apos;t have any custom fields created yet
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            <Button
              type="button"
              size="sm"
              disabled={!canSave}
              onClick={handleSaveItem}
            >
              {saving ? "Saving..." : "Save Item"}
            </Button>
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

      {/* Nested Modal: View Barcode */}
      <Dialog open={viewBarcodeOpen} onOpenChange={setViewBarcodeOpen}>
        <DialogContent className="max-w-xs p-5 text-center space-y-3">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">Generated Barcode</DialogTitle>
          </DialogHeader>
          <div className="p-4 rounded-xl border border-border bg-white text-slate-900 space-y-2">
            <div className="flex items-center justify-center gap-0.5 h-12">
              {itemCode
                .split("")
                .concat(["1", "4", "2"])
                .map((ch, idx) => (
                  <span
                    key={idx}
                    className="inline-block bg-slate-900 h-full"
                    style={{
                      width: `${(ch.charCodeAt(0) % 3) + 1}px`,
                      marginRight: `${(idx % 2) + 1}px`,
                    }}
                  />
                ))}
            </div>
            <p className="font-mono text-sm font-bold tracking-widest">{itemCode}</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setViewBarcodeOpen(false)}
          >
            Close
          </Button>
        </DialogContent>
      </Dialog>

      {/* Side Panel: Find HSN Code */}
      {findHsnOpen && (
        <aside className="fixed inset-y-0 right-0 z-[80] w-[min(100vw,24rem)] sm:w-96 bg-background border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-150">
          <div className="px-4 py-3.5 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Barcode className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-bold">Find HSN Code</h3>
            </div>
            <button
              type="button"
              onClick={() => setFindHsnOpen(false)}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 border-b border-border">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                autoFocus
                value={hsnQuery}
                onChange={(e) => setHsnQuery(e.target.value)}
                placeholder="Search by HSN Code or Item Name"
                className="h-9 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/60">
            {hsnResults.length === 0 ? (
              <p className="p-6 text-xs text-center text-muted-foreground">
                No matching HSN codes found.
              </p>
            ) : (
              hsnResults.map((rec) => (
                <button
                  key={rec.code}
                  type="button"
                  onClick={() => {
                    setHsnCode(rec.code);
                    if (gstOptionId === "none") {
                      const match = GST_RATE_OPTIONS.find((g) => g.rate === rec.gstRate);
                      if (match) setGstOptionId(match.id);
                    }
                    setFindHsnOpen(false);
                    toast.success(`Selected HSN ${rec.code} (${rec.gstRate}% GST)`);
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-primary/5 transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-primary">
                      {rec.code}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      GST {rec.gstRate}%
                    </Badge>
                  </div>
                  <p className="text-xs text-foreground leading-snug">{rec.description}</p>
                  <p className="text-[10px] text-muted-foreground">{rec.category}</p>
                </button>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Side Panel: Find SAC Code */}
      {findSacOpen && (
        <aside className="fixed inset-y-0 right-0 z-[80] w-[min(100vw,24rem)] sm:w-96 bg-background border-l border-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-150">
          <div className="px-4 py-3.5 border-b border-border flex items-center justify-between">
            <h3 className="text-sm font-bold">SAC Code</h3>
            <button
              type="button"
              onClick={() => setFindSacOpen(false)}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 border-b border-border">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                autoFocus
                value={sacQuery}
                onChange={(e) => setSacQuery(e.target.value)}
                placeholder="Search by SAC Code or Service Name"
                className="h-9 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/60">
            {!sacQuery.trim() ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                <div className="w-14 h-14 rounded-xl bg-muted/40 flex items-center justify-center text-muted-foreground">
                  <FileText className="w-7 h-7" />
                </div>
                <p className="text-xs font-medium text-muted-foreground">
                  Search by SAC Code or Service Name
                </p>
              </div>
            ) : sacResults.length === 0 ? (
              <p className="p-6 text-xs text-center text-muted-foreground">
                No matching SAC codes found.
              </p>
            ) : (
              sacResults.map((rec) => (
                <button
                  key={rec.code}
                  type="button"
                  onClick={() => {
                    setSacCode(rec.code);
                    if (gstOptionId === "none") {
                      const match = GST_RATE_OPTIONS.find((g) => g.rate === rec.gstRate);
                      if (match) setGstOptionId(match.id);
                    }
                    setFindSacOpen(false);
                    toast.success(`Selected SAC ${rec.code} (${rec.gstRate}% GST)`);
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-primary/5 transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-primary">
                      {rec.code}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      GST {rec.gstRate}%
                    </Badge>
                  </div>
                  <p className="text-xs text-foreground leading-snug">{rec.description}</p>
                  <p className="text-[10px] text-muted-foreground">{rec.category}</p>
                </button>
              ))
            )}
          </div>
        </aside>
      )}

      {/* Unsaved Changes Warning Dialog */}
      <UnsavedChangesDialog
        open={leaveConfirmOpen}
        variant="warning"
        title="Are you sure you want to leave this page?"
        subtitle="All unsaved changes will be lost and cannot be recovered!"
        leaveLabel="Leave"
        stayLabel="Stay on Page"
        enableSpaceLeave={false}
        onLeave={() => {
          const shouldOpenSettings = pendingOpenItemSettings;
          setLeaveConfirmOpen(false);
          setPendingOpenItemSettings(false);
          onOpenChange(false);
          if (shouldOpenSettings) {
            onOpenItemSettings?.();
          }
        }}
        onStay={() => {
          setPendingOpenItemSettings(false);
          setLeaveConfirmOpen(false);
        }}
      />
    </>
  );
}

function SearchableUnitField({
  label,
  placeholder,
  value,
  search,
  onSearchChange,
  dropdownOpen,
  onDropdownOpenChange,
  options,
  onSelect,
}: {
  label: string;
  placeholder?: string;
  value?: MeasuringUnitOption;
  search: string;
  onSearchChange: (v: string) => void;
  dropdownOpen: boolean;
  onDropdownOpenChange: (open: boolean) => void;
  options: MeasuringUnitOption[];
  onSelect: (code: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onDropdownOpenChange(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [dropdownOpen, onDropdownOpenChange]);

  return (
    <div className="space-y-1.5" ref={ref}>
      <Label className="text-[11px] font-medium">{label}</Label>
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={dropdownOpen ? search : value?.label || ""}
          placeholder={placeholder || "Select Unit"}
          onFocus={() => {
            onSearchChange("");
            onDropdownOpenChange(true);
          }}
          onChange={(e) => {
            onSearchChange(e.target.value);
            if (!dropdownOpen) onDropdownOpenChange(true);
          }}
          className="h-9 pl-8 pr-8 text-xs"
        />
        <button
          type="button"
          onClick={() => onDropdownOpenChange(!dropdownOpen)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
        >
          <ChevronDown className="w-4 h-4" />
        </button>

        {dropdownOpen && (
          <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-lg border border-border bg-popover shadow-lg max-h-52 overflow-y-auto divide-y divide-border/40">
            {options.length === 0 ? (
              <p className="px-3 py-3 text-xs text-center text-muted-foreground">
                No matching unit
              </p>
            ) : (
              options.map((u) => (
                <button
                  key={u.code}
                  type="button"
                  onClick={() => {
                    onSelect(u.code);
                    onSearchChange("");
                    onDropdownOpenChange(false);
                  }}
                  className={cn(
                    "w-full px-3 py-2 text-xs text-left hover:bg-primary/5 transition-colors",
                    value?.code === u.code && "bg-primary/10 text-primary font-semibold"
                  )}
                >
                  {u.label}
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
