import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useOrganization } from "@/hooks/useOrganization";
import { resolveStorePricingFeatures } from "@/config/brand";
import { documentsService } from "@/services/documentsService";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { partyPricesService } from "@/services/partyPricesService";
import {
  productsService,
  resolveProductItemKind,
  type ProductItemKind,
  type ProductRecord,
} from "@/services/productsService";
import type { BusinessDocument, DocumentLineItem, DocumentStatus } from "@/types/documents";
import { calculateInvoiceBreakdown, isInterStateSupply } from "@/utils/invoiceCalculations";
import { inferLadderHsn } from "@/utils/bundlePricing";
import {
  isTankProductOrLine,
  recalculateLinesForCustomerStepRate,
  resolveStepsCount,
  resolveTankLitres,
} from "@/utils/stepPricing";
import {
  EWB_NUMBER_MAX_LENGTH,
  sanitizeEwbNumberInput,
  validateOptionalEwbNumber,
} from "@/utils/ewayBillValidation";
import {
  CreateNewPartyModal,
  type PartySectionTab,
  type ShippingAddressEntry,
} from "@/components/parties/CreateNewPartyModal";
import { PartySettingsModal } from "@/components/parties/PartySettingsModal";
import { ItemSettingsModal } from "@/components/items/ItemSettingsModal";
import {
  AddItemsToBillModal,
  type SelectedBillItem,
} from "@/components/invoices/AddItemsToBillModal";
import {
  DEFAULT_INVOICE_QUICK_SETTINGS,
  useInvoiceDesignSettings,
  useInvoiceQuickSettings,
  useInvoiceSignature,
  useSaveInvoiceSignature,
  useUpdateInvoiceQuickSettings,
  type BankAccountRecord,
  type InvoiceQuickSettingsValue,
} from "@/hooks/useStoreSettings";
import { AddBankAccountModal } from "@/components/invoices/AddBankAccountModal";
import { SelectPaymentQrModal } from "@/components/invoices/SelectPaymentQrModal";
import { SignatureModal } from "@/components/invoices/SignatureModal";
import {
  SalesInvoicePreview,
  type PreviewInvoiceLine,
  type PreviewShippingAddress,
} from "@/components/invoices/SalesInvoicePreview";
import {
  CustomizeInvoiceModal,
  type CustomizePreviewData,
} from "@/components/invoices/CustomizeInvoiceModal";
import { SavedReceiptPreviewModal } from "@/components/invoices/SavedReceiptPreviewModal";
import { buildUpiPaymentUri, generateUpiQrDataUrl } from "@/utils/upiQr";
import {
  QuickSettingsModal,
  type QuickSettingsTab,
} from "@/components/invoices/QuickSettingsModal";
import {
  KeyboardShortcutsDrawer,
  type ShortcutContextMode,
} from "@/components/invoices/KeyboardShortcutsDrawer";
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
import { cn, formatINR } from "@/lib/utils";
import { toast } from "sonner";
import {
  ArrowLeft,
  Building2,
  Camera,
  ChevronDown,
  Droplets,
  Eye,
  FilePlus2,
  HelpCircle,
  Info,
  Keyboard,
  Layers,
  Package,
  Paintbrush,
  Pencil,
  Percent,
  Plus,
  PlusCircle,
  QrCode,
  RefreshCw,
  ScanBarcode,
  Settings,
  SquarePen,
  Trash2,
  X,
  XCircle,
} from "lucide-react";

interface AdditionalChargeLine {
  id: string;
  name: string;
  amount: string;
  taxRate: string;
}

interface SplitPaymentLine {
  id: string;
  amount: string;
  mode: string;
}

const PAYMENT_MODES = [
  "Cash",
  "UPI",
  "Card",
  "Netbanking",
  "Bank Transfer",
  "Cheque",
] as const;

interface DraftInvoiceLine {
  id: string;
  productId?: string;
  itemKind?: ProductItemKind;
  trackInStockflow?: boolean;
  productName: string;
  hsn: string;
  steps?: number | null;
  stepRate?: number | null;
  litres?: number | null;
  litreRate?: number | null;
  pricingMode?: "manual" | "step_rate" | "litre_rate" | "party_price";
  quantity: number;
  unit: string;
  rate: number;
  discountPercent: number;
  taxRate: number;
  customValues: Record<string, string>;
}

type RepeatUnit = "Days" | "Weeks" | "Months" | "Years";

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

function addIntervalToIsoDate(isoDate: string, amount: number, unit: RepeatUnit): string {
  const safeAmount = Math.max(1, Math.floor(amount) || 1);
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  if (unit === "Days") d.setDate(d.getDate() + safeAmount);
  else if (unit === "Weeks") d.setDate(d.getDate() + safeAmount * 7);
  else if (unit === "Months") d.setMonth(d.getMonth() + safeAmount);
  else if (unit === "Years") d.setFullYear(d.getFullYear() + safeAmount);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return `${String(d).padStart(2, "0")} ${MONTHS_SHORT[m - 1] || ""} ${y}`;
}

const CASH_SALE_PARTY: PartyRecord = {
  id: "cash-sale-demo",
  org_id: "default",
  party_type: "customer",
  name: "Cash Sale",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  state_code: "",
  pincode: "",
  gstin: "",
  pan: "",
  opening_balance: 0,
  balance_type: "receivable",
  is_active: true,
};

export type CreateDocumentMode =
  | "sales"
  | "purchase"
  | "quotation"
  | "delivery_challan"
  | "proforma_invoice";

const DOC_MODE_CONFIG: Record<
  CreateDocumentMode,
  {
    docType:
      | "sales_invoice"
      | "purchase_invoice"
      | "quotation"
      | "delivery_challan"
      | "proforma_invoice";
    label: string;
    pageTitle: string;
    editPageTitle: string;
    exitPath: string;
    numberLabel: string;
    dateLabel: string;
    hasDueDate: boolean;
    hasPaymentSection: boolean;
  }
> = {
  sales: {
    docType: "sales_invoice",
    label: "Sales Invoice",
    pageTitle: "Create Sales Invoice",
    editPageTitle: "Edit Sales Invoice",
    exitPath: "/sales",
    numberLabel: "Sales Invoice No.",
    dateLabel: "Sales Invoice Date",
    hasDueDate: true,
    hasPaymentSection: true,
  },
  purchase: {
    docType: "purchase_invoice",
    label: "Purchase Invoice",
    pageTitle: "Create Purchase Invoice",
    editPageTitle: "Edit Purchase Invoice",
    exitPath: "/purchases",
    numberLabel: "Purchase Invoice No.",
    dateLabel: "Purchase Invoice Date",
    hasDueDate: true,
    hasPaymentSection: true,
  },
  quotation: {
    docType: "quotation",
    label: "Quotation",
    pageTitle: "Create Quotation / Estimate",
    editPageTitle: "Edit Quotation / Estimate",
    exitPath: "/sales?tab=quotation",
    numberLabel: "Quotation No.",
    dateLabel: "Quotation Date",
    hasDueDate: true,
    hasPaymentSection: false,
  },
  delivery_challan: {
    docType: "delivery_challan",
    label: "Delivery Challan",
    pageTitle: "Create Delivery Challan",
    editPageTitle: "Edit Delivery Challan",
    exitPath: "/sales?tab=delivery_challan",
    numberLabel: "Challan No.",
    dateLabel: "Challan Date",
    hasDueDate: false,
    hasPaymentSection: false,
  },
  proforma_invoice: {
    docType: "proforma_invoice",
    label: "Proforma Invoice",
    pageTitle: "Create Proforma Invoice",
    editPageTitle: "Edit Proforma Invoice",
    exitPath: "/sales?tab=proforma_invoice",
    numberLabel: "Proforma Invoice No.",
    dateLabel: "Proforma Invoice Date",
    hasDueDate: true,
    hasPaymentSection: false,
  },
};

export interface CreateSalesInvoiceProps {
  mode?: CreateDocumentMode;
}

export default function CreateSalesInvoice({ mode = "sales" }: CreateSalesInvoiceProps) {
  const modeConfig = DOC_MODE_CONFIG[mode];
  const isPurchase = mode === "purchase";
  const isSales = mode === "sales";
  const navigate = useNavigate();
  const { documentId: routeDocumentId } = useParams<{ documentId?: string }>();
  const [searchParams] = useSearchParams();
  const editDocumentId = routeDocumentId || searchParams.get("edit") || undefined;
  const isEditingDocument = Boolean(editDocumentId);
  const { user } = useAuth();
  const { org, orgId, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isStepRateEnabled: stepRateEnabled, isLitreRateEnabled: litreRateEnabled } =
    resolveStorePricingFeatures({
      org,
      isPrimarySeller,
      isStepRateEnabled,
      isLitreRateEnabled,
    });
  const [savingAction, setSavingAction] = useState<null | "save" | "save_and_new">(null);
  const [editingDocument, setEditingDocument] = useState<BusinessDocument | null>(null);
  const [loadingEditingDocument, setLoadingEditingDocument] = useState(Boolean(editDocumentId));
  const hydratedEditIdRef = useRef<string | null>(null);
  const [requireInwardRequest, setRequireInwardRequest] = useState(true);
  const [savedReceiptDoc, setSavedReceiptDoc] = useState<BusinessDocument | null>(null);
  const { data: quickSettingsData } = useInvoiceQuickSettings(orgId);
  const updateQuickSettings = useUpdateInvoiceQuickSettings(orgId);
  const { data: savedSignature } = useInvoiceSignature(orgId);
  const saveInvoiceSignature = useSaveInvoiceSignature(orgId);
  const { data: invoiceDesign } = useInvoiceDesignSettings(orgId);

  const quickSettings = quickSettingsData || DEFAULT_INVOICE_QUICK_SETTINGS;

  // Quick Settings & Modals state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<QuickSettingsTab>("invoice_details");
  const [partySettingsOpen, setPartySettingsOpen] = useState(false);
  const [itemSettingsOpen, setItemSettingsOpen] = useState(false);
  const [addItemsOpen, setAddItemsOpen] = useState(false);
  const [addItemsMode, setAddItemsMode] = useState<"browse" | "scan">("browse");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [addBankOpen, setAddBankOpen] = useState(false);
  const [selectedBankAccount, setSelectedBankAccount] = useState<BankAccountRecord | null>(null);
  const [paymentQrOpen, setPaymentQrOpen] = useState(false);
  const [selectedQrAccount, setSelectedQrAccount] = useState<BankAccountRecord | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  // Catalog & Invoice Line Items state
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [invoiceLines, setInvoiceLines] = useState<DraftInvoiceLine[]>([]);

  // Party / Bill To state
  const [parties, setParties] = useState<PartyRecord[]>([]);
  const [partyPricesMatrix, setPartyPricesMatrix] = useState<
    Record<string, Record<string, number>>
  >({});
  const [selectedParty, setSelectedParty] = useState<PartyRecord | null>(null);
  const [customerStepRateOverride, setCustomerStepRateOverride] = useState<number | null>(null);
  const [customerLitreRateOverride, setCustomerLitreRateOverride] = useState<number | null>(null);
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);
  const [partySearch, setPartySearch] = useState("");
  const [createPartyOpen, setCreatePartyOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<PartyRecord | null>(null);
  const [partyModalInitialTab, setPartyModalInitialTab] = useState<PartySectionTab>("basic");
  const [partyShippingMap, setPartyShippingMap] = useState<
    Record<string, { addresses: ShippingAddressEntry[]; selectedId: string | null }>
  >({});
  const [partyCustomValues, setPartyCustomValues] = useState<Record<string, string>>({});
  const partyPickerRef = useRef<HTMLDivElement>(null);

  const activeShippingAddress = useMemo<ShippingAddressEntry | null>(() => {
    if (!selectedParty) return null;
    const savedShip = partyShippingMap[selectedParty.id];
    if (!savedShip) return null;
    return (
      savedShip.addresses.find((s) => s.id === savedShip.selectedId) ||
      savedShip.addresses[0] ||
      null
    );
  }, [selectedParty, partyShippingMap]);

  const previewShippingAddress = useMemo<PreviewShippingAddress | null>(() => {
    if (!selectedParty) return null;
    const partyDisplayName = selectedParty.name || selectedParty.company_name || "Party";
    return {
      name: activeShippingAddress?.name || partyDisplayName,
      address: activeShippingAddress?.address || selectedParty.address || "",
      city: activeShippingAddress?.city ?? selectedParty.city ?? "",
      state: activeShippingAddress?.state ?? selectedParty.state ?? "",
      pincode: activeShippingAddress?.pincode ?? selectedParty.pincode ?? "",
      phone: selectedParty.phone || "",
    };
  }, [selectedParty, activeShippingAddress]);

  // Page mode
  const [viewMode, setViewMode] = useState<"edit" | "preview">("edit");

  // Invoice Details state
  const [repeatInvoice, setRepeatInvoice] = useState(false);
  const [repeatStartDate, setRepeatStartDate] = useState(
    () => new Date().toISOString().split("T")[0]
  );
  const [repeatEndDate, setRepeatEndDate] = useState(() =>
    addIntervalToIsoDate(new Date().toISOString().split("T")[0], 1, "Years")
  );
  const [repeatEveryValue, setRepeatEveryValue] = useState("1");
  const [repeatEveryUnit, setRepeatEveryUnit] = useState<RepeatUnit>("Weeks");
  const [repeatPaymentTerms, setRepeatPaymentTerms] = useState("30");
  const [invoiceNumber, setInvoiceNumber] = useState("1");
  const [originalInvoiceNumber, setOriginalInvoiceNumber] = useState("");
  const [phoneUploadFile, setPhoneUploadFile] = useState<string | null>(null);
  const phoneUploadRef = useRef<HTMLInputElement>(null);
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [showDueDate, setShowDueDate] = useState(false);
  const [paymentTermsDays, setPaymentTermsDays] = useState("30");
  const [dueDate, setDueDate] = useState(() =>
    addIntervalToIsoDate(new Date().toISOString().split("T")[0], 30, "Days")
  );

  // Invoice custom field values driven by Quick Settings
  const [poNumber, setPoNumber] = useState("");
  const [ewayBillNumber, setEwayBillNumber] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [invoiceCustomValues, setInvoiceCustomValues] = useState<Record<string, string>>({});

  // Footer state
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState("");
  const [showTerms, setShowTerms] = useState(true);
  const [terms, setTerms] = useState(
    "1. Goods once sold will not be taken back or exchanged\n2. All disputes are subject to jurisdiction only"
  );
  const [additionalCharges, setAdditionalCharges] = useState<AdditionalChargeLine[]>([]);
  const [chargeValidationError, setChargeValidationError] = useState<string | null>(null);
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountTiming, setDiscountTiming] = useState<"before_tax" | "after_tax">("after_tax");
  const [discountMode, setDiscountMode] = useState<"percent" | "flat">("flat");
  const [discountPercentInput, setDiscountPercentInput] = useState("0");
  const [discountAmountInput, setDiscountAmountInput] = useState("0");
  const [autoRoundOff, setAutoRoundOff] = useState(false);
  const [roundOffSign, setRoundOffSign] = useState<"add" | "reduce">("add");
  const [manualRoundOff, setManualRoundOff] = useState("0");
  const [amountReceived, setAmountReceived] = useState("0");
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [splitPayments, setSplitPayments] = useState<SplitPaymentLine[]>([]);
  const [markFullyPaid, setMarkFullyPaid] = useState(false);

  // Sync Invoice Number by checking the last saved document number for this org & voucher type
  const resolveNextFromSaved = async (justSavedNumber?: string): Promise<string> => {
    const numberOptions =
      isSales && quickSettings.invoiceDetails.enablePrefixSequence
        ? {
            prefix: quickSettings.invoiceDetails.invoicePrefix,
            minSequence: quickSettings.invoiceDetails.sequenceNumber || 1,
            extraSavedNumbers: justSavedNumber ? [justSavedNumber] : undefined,
          }
        : {
            defaultNumber: "1",
            extraSavedNumbers: justSavedNumber ? [justSavedNumber] : undefined,
          };

    if (!orgId) {
      return numberOptions.prefix !== undefined
        ? `${numberOptions.prefix}${numberOptions.minSequence}`
        : "1";
    }
    return documentsService.peekNextNumber(orgId, modeConfig.docType, numberOptions);
  };

  useEffect(() => {
    if (!orgId || isEditingDocument) return;
    let cancelled = false;

    const refreshNumber = () => {
      resolveNextFromSaved()
        .then((num) => {
          if (!cancelled && num) setInvoiceNumber(num);
        })
        .catch(() => {});
    };

    refreshNumber();
    window.addEventListener("himgiri_document_changed", refreshNumber);
    return () => {
      cancelled = true;
      window.removeEventListener("himgiri_document_changed", refreshNumber);
    };
  }, [
    orgId,
    isSales,
    isEditingDocument,
    modeConfig.docType,
    quickSettings.invoiceDetails.enablePrefixSequence,
    quickSettings.invoiceDetails.invoicePrefix,
    quickSettings.invoiceDetails.sequenceNumber,
  ]);

  // Load customer or supplier parties and products
  useEffect(() => {
    if (!orgId) return;
    if (!isEditingDocument) {
      setSelectedParty(null);
      setCustomerStepRateOverride(null);
      setCustomerLitreRateOverride(null);
    }
    setRepeatInvoice(false);
    const loader = isPurchase
      ? partiesService.listSuppliers(orgId)
      : partiesService.listCustomers(orgId);
    loader.then(setParties).catch(() => {});

    const loadProducts = () => {
      productsService
        .list(orgId)
        .then(setProducts)
        .catch(() => {});
    };
    const loadPartyPrices = () => {
      if (isPurchase) return;
      partyPricesService
        .listForOrg(orgId)
        .then((rows) => setPartyPricesMatrix(partyPricesService.buildPartyPriceMatrix(rows)))
        .catch(() => {});
    };
    loadProducts();
    loadPartyPrices();
    window.addEventListener("himgiri_stock_updated", loadProducts);
    window.addEventListener("himgiri_party_prices_changed", loadPartyPrices);
    return () => {
      window.removeEventListener("himgiri_stock_updated", loadProducts);
      window.removeEventListener("himgiri_party_prices_changed", loadPartyPrices);
    };
  }, [orgId, isPurchase, isEditingDocument]);

  // Load existing document when editing
  useEffect(() => {
    if (!orgId || !editDocumentId) {
      setEditingDocument(null);
      setLoadingEditingDocument(false);
      hydratedEditIdRef.current = null;
      return;
    }

    let cancelled = false;
    setLoadingEditingDocument(true);
    documentsService
      .getDocumentById(orgId, editDocumentId)
      .then((doc) => {
        if (cancelled) return;
        if (!doc) {
          toast.error("Invoice not found");
          navigate(modeConfig.exitPath, { replace: true });
          return;
        }
        setEditingDocument(doc);
        if (hydratedEditIdRef.current === doc.id) return;
        hydratedEditIdRef.current = doc.id;

        setInvoiceNumber(doc.documentNumber || "1");
        setOriginalInvoiceNumber(doc.originalInvoiceNumber || "");
        setInvoiceDate(doc.docDate || new Date().toISOString().split("T")[0]);
        if (doc.dueDate) {
          setShowDueDate(true);
          setDueDate(doc.dueDate);
          const daysMatch = String(doc.paymentTerms || "").match(/(\d+)/);
          if (daysMatch) setPaymentTermsDays(daysMatch[1]);
        } else {
          setShowDueDate(false);
        }
        setPoNumber(doc.referenceNumber || "");
        setEwayBillNumber(doc.transportDetails?.ewayBillNo || "");
        setVehicleNumber(doc.transportDetails?.vehicleNumber || "");
        setNotes(doc.notes || "");
        setShowNotes(Boolean(doc.notes?.trim()));
        if (doc.terms !== undefined) {
          setTerms(doc.terms);
          setShowTerms(Boolean(doc.terms.trim()));
        }

        setInvoiceLines(
          doc.items.map((it, idx) => ({
            id: it.id || `line-${idx}-${Date.now()}`,
            productId: it.productId,
            itemKind: it.itemKind,
            trackInStockflow: it.trackInStockflow,
            productName: it.productName,
            hsn: it.hsn || "",
            steps: it.steps ?? null,
            stepRate: it.stepRate ?? null,
            litres: it.litres ?? null,
            litreRate: it.litreRate ?? null,
            pricingMode: it.pricingMode || "manual",
            quantity: Number(it.quantity || 1),
            unit: it.unit || "PCS",
            rate: Number(it.rate || 0),
            discountPercent: Number(it.discountPercent || 0),
            taxRate: it.taxRate ?? 18,
            customValues: {},
          }))
        );

        const lineDiscounts = doc.items.reduce(
          (sum, it) => sum + Number(it.discountAmount || 0),
          0
        );
        const extraDiscount = Number((Number(doc.discountTotal || 0) - lineDiscounts).toFixed(2));
        if (extraDiscount > 0.05) {
          setShowDiscount(true);
          setDiscountTiming("after_tax");
          setDiscountMode("flat");
          setDiscountAmountInput(String(extraDiscount));
        } else {
          setShowDiscount(false);
          setDiscountAmountInput("0");
        }

        const lineTaxableSum = doc.items.reduce(
          (sum, it) => sum + Number(it.taxableAmount || 0),
          0
        );
        const extraChargeBase = Number((Number(doc.taxableTotal || 0) - lineTaxableSum).toFixed(2));
        if (extraChargeBase > 0.05) {
          setAdditionalCharges([
            {
              id: `charge-edit-${Date.now()}`,
              name: "Additional Charges",
              amount: String(extraChargeBase),
              taxRate: "none",
            },
          ]);
        } else {
          setAdditionalCharges([]);
        }

        const roundVal = Number(doc.roundOff || 0);
        setAutoRoundOff(false);
        if (roundVal !== 0) {
          setRoundOffSign(roundVal < 0 ? "reduce" : "add");
          setManualRoundOff(String(Math.abs(roundVal)));
        } else {
          setManualRoundOff("0");
        }

        const paid = Number(doc.paidAmount || 0);
        setAmountReceived(String(paid));
        setMarkFullyPaid(doc.grandTotal > 0 && Number(doc.balanceDue || 0) <= 0);
        const matchedMode = PAYMENT_MODES.find(
          (m) => m.toLowerCase() === String(doc.paymentMethod || "").trim().toLowerCase()
        );
        setPaymentMode(matchedMode || "Cash");

        const partyIdForMap = doc.partyId || `edit-party-${doc.id}`;
        const fallbackParty: PartyRecord =
          !doc.partyId && doc.partyName.trim().toLowerCase() === "cash sale"
            ? CASH_SALE_PARTY
            : {
                id: partyIdForMap,
                org_id: orgId,
                party_type: doc.partyType || (isPurchase ? "supplier" : "customer"),
                name: doc.partyName,
                phone: doc.partyPhone || "",
                email: doc.partyEmail || "",
                address: doc.partyAddress || "",
                city: "",
                state: "",
                state_code: String(doc.placeOfSupply || "").match(/^(\d{2})/)?.[1] || "",
                pincode:
                  !doc.billingAddress ||
                  doc.billingAddress.trim() === (doc.partyAddress || "").trim()
                    ? doc.billingPincode || ""
                    : "",
                gstin: doc.partyGstin || "",
                pan:
                  doc.partyGstin && doc.partyGstin.trim().length >= 12
                    ? doc.partyGstin.trim().slice(2, 12)
                    : "",
                opening_balance: 0,
                balance_type: isPurchase ? "payable" : "receivable",
                is_active: true,
              };
        setSelectedParty(fallbackParty);

        if (
          doc.billingAddress &&
          doc.billingAddress.trim() !== (doc.partyAddress || "").trim()
        ) {
          setPartyShippingMap((prev) => ({
            ...prev,
            [partyIdForMap]: {
              addresses: [
                {
                  id: "saved-shipping",
                  name: doc.partyName,
                  address: doc.billingAddress || "",
                  pincode: doc.billingPincode || "",
                  state: "",
                  city: "",
                },
              ],
              selectedId: "saved-shipping",
            },
          }));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : "Failed to load invoice for editing");
          navigate(modeConfig.exitPath, { replace: true });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingEditingDocument(false);
      });

    return () => {
      cancelled = true;
    };
  }, [orgId, editDocumentId, isPurchase, modeConfig.exitPath, navigate]);

  // Upgrade synthetic loaded party to live customer/supplier record once parties list finishes loading
  useEffect(() => {
    if (!editingDocument?.partyId || parties.length === 0) return;
    const liveParty = parties.find((p) => p.id === editingDocument.partyId);
    if (liveParty) {
      setSelectedParty((prev) => (prev?.id === liveParty.id ? liveParty : prev));
    }
  }, [editingDocument?.partyId, parties]);

  // Close party dropdown when clicking outside
  useEffect(() => {
    if (!partyDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (partyPickerRef.current && !partyPickerRef.current.contains(e.target as Node)) {
        setPartyDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [partyDropdownOpen]);

  const filteredParties = useMemo(() => {
    const all = isPurchase
      ? parties
      : [
          CASH_SALE_PARTY,
          ...parties.filter((p) => p.name.trim().toLowerCase() !== "cash sale"),
        ];
    const q = partySearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.phone || "").toLowerCase().includes(q) ||
        (p.gstin || "").toLowerCase().includes(q)
    );
  }, [parties, partySearch, isPurchase]);

  const shortcutContext: ShortcutContextMode =
    addItemsOpen
      ? "add_item"
      : createPartyOpen || partySettingsOpen
      ? "upsert_party"
      : settingsOpen
      ? "quick_settings"
      : "invoice";

  // Global keyboard shortcuts & Alt-key drawer toggle
  useEffect(() => {
    let altOnlyPending = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt" && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
        altOnlyPending = true;
        return;
      }

      if (e.key !== "Alt") {
        altOnlyPending = false;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      // Only trigger invoice form / create shortcuts when no modal is blocking
      const modalOpen =
        createPartyOpen ||
        partySettingsOpen ||
        settingsOpen ||
        addItemsOpen ||
        addBankOpen ||
        paymentQrOpen ||
        signatureOpen ||
        customizeOpen;
      if (modalOpen) return;

      const key = e.key.toLowerCase();

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === "Enter") {
          e.preventDefault();
          void handleSaveInvoice("save");
        } else if (key === "y") {
          e.preventDefault();
          setEditingParty(null);
          setPartyModalInitialTab("basic");
          setCreatePartyOpen(true);
        } else if (key === "s") {
          e.preventDefault();
          navigate("/sales/create");
        } else if (key === "p") {
          e.preventDefault();
          navigate("/purchases");
        } else if (key === "m") {
          e.preventDefault();
          navigate("/items");
        }
        return;
      }

      if (e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === "Enter" && target?.tagName !== "TEXTAREA") {
          e.preventDefault();
          void handleSaveInvoice("save_and_new");
        } else if (!isEditable && key === "y") {
          e.preventDefault();
          setPartySearch("");
          setPartyDropdownOpen(true);
        } else if (!isEditable && key === "m") {
          e.preventDefault();
          setAddItemsMode("browse");
          setAddItemsOpen(true);
        } else if (!isEditable && key === "b") {
          e.preventDefault();
          setAddItemsMode("scan");
          setAddItemsOpen(true);
        }
        return;
      }

      if (e.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (partyDropdownOpen) {
          setPartyDropdownOpen(false);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt" && altOnlyPending) {
        altOnlyPending = false;
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [
    createPartyOpen,
    partySettingsOpen,
    settingsOpen,
    addItemsOpen,
    shortcutsOpen,
    partyDropdownOpen,
    navigate,
  ]);

  const openQuickSettings = (tab: QuickSettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleSaveQuickSettings = async (next: InvoiceQuickSettingsValue) => {
    await updateQuickSettings.mutateAsync(next);
    toast.success("Quick Settings saved");
  };

  const nextRepeatDate = useMemo(
    () =>
      addIntervalToIsoDate(
        repeatStartDate,
        Math.max(1, Number(repeatEveryValue) || 1),
        repeatEveryUnit
      ),
    [repeatStartDate, repeatEveryValue, repeatEveryUnit]
  );

  const scheduledInvoiceCount = useMemo(() => {
    const startMs = new Date(`${repeatStartDate}T00:00:00`).getTime();
    const endMs = new Date(`${repeatEndDate}T00:00:00`).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return 0;
    if (endMs === startMs) return 1;

    const step = Math.max(1, Number(repeatEveryValue) || 1);
    let count = 1;
    let cursor = repeatStartDate;
    for (let i = 0; i < 1000; i++) {
      cursor = addIntervalToIsoDate(cursor, step, repeatEveryUnit);
      const cursorMs = new Date(`${cursor}T00:00:00`).getTime();
      if (cursorMs >= endMs) break;
      count += 1;
    }
    return count;
  }, [repeatStartDate, repeatEndDate, repeatEveryValue, repeatEveryUnit]);

  const { invoiceDetails, itemTableDetails } = quickSettings;
  const enabledCustomColumns = itemTableDetails.customColumns.filter(
    (c) => c.enabled && c.name.trim()
  );
  const enabledInvoiceCustomFields = invoiceDetails.customFields.filter(
    (f) => f.enabled && f.name.trim()
  );
  const hasInvoiceExtraFields =
    invoiceDetails.suggestedFields.poNumber ||
    invoiceDetails.suggestedFields.ewayBillNumber ||
    enabledInvoiceCustomFields.length > 0;

  const isInterState = isInterStateSupply(
    org?.state_code,
    selectedParty?.gstin || selectedParty?.state_code
  );

  const additionalChargesSummary = useMemo(() => {
    let base = 0;
    let tax = 0;
    for (const charge of additionalCharges) {
      const amt = Math.max(0, Number(charge.amount) || 0);
      const rate = charge.taxRate === "none" ? 0 : Math.max(0, Number(charge.taxRate) || 0);
      base += amt;
      tax += (amt * rate) / 100;
    }
    return {
      base: Number(base.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number((base + tax).toFixed(2)),
    };
  }, [additionalCharges]);

  const preDiscountBreakdown = useMemo(
    () =>
      calculateInvoiceBreakdown({
        items: invoiceLines.map((l) => ({
          quantity: l.quantity,
          rate: l.rate,
          discountPercent: l.discountPercent,
          discountAmount: 0,
          taxRate: l.taxRate,
          taxType: "exclusive",
        })),
        defaultTaxType: "exclusive",
        overallDiscountType: "flat",
        overallDiscountValue: 0,
        showAdditionalCharges: additionalCharges.length > 0,
        additionalChargesAmount: additionalChargesSummary.total,
        autoRoundOff: false,
        manualRoundOff: 0,
        isInterState,
      }),
    [invoiceLines, additionalCharges.length, additionalChargesSummary.total, isInterState]
  );

  const discountBaseAmount =
    discountTiming === "before_tax"
      ? preDiscountBreakdown.totals.taxableTotal
      : preDiscountBreakdown.totals.grandTotal;

  const invoiceCalc = useMemo(() => {
    const manualAdj =
      roundOffSign === "reduce"
        ? -Math.abs(Number(manualRoundOff) || 0)
        : Math.abs(Number(manualRoundOff) || 0);
    const activeDiscountVal = showDiscount
      ? discountMode === "percent"
        ? Math.max(0, Number(discountPercentInput) || 0)
        : Math.max(0, Number(discountAmountInput) || 0)
      : 0;
    return calculateInvoiceBreakdown({
      items: invoiceLines.map((l) => ({
        quantity: l.quantity,
        rate: l.rate,
        discountPercent: l.discountPercent,
        discountAmount: 0,
        taxRate: l.taxRate,
        taxType: "exclusive",
      })),
      defaultTaxType: "exclusive",
      overallDiscountType: discountMode,
      overallDiscountValue: activeDiscountVal,
      discountTiming,
      showAdditionalCharges: additionalCharges.length > 0,
      additionalChargesAmount: additionalChargesSummary.total,
      autoRoundOff,
      manualRoundOff: manualAdj,
      isInterState,
    });
  }, [
    invoiceLines,
    showDiscount,
    discountMode,
    discountPercentInput,
    discountAmountInput,
    discountTiming,
    additionalCharges.length,
    additionalChargesSummary.total,
    autoRoundOff,
    roundOffSign,
    manualRoundOff,
    isInterState,
  ]);

  const hasSplitPayments = splitPayments.length > 0;
  const splitPaymentsTotal = useMemo(
    () =>
      splitPayments.reduce(
        (sum, entry) => sum + Math.max(0, Number(entry.amount) || 0),
        0
      ),
    [splitPayments]
  );

  const primaryPaidAmount =
    !hasSplitPayments && markFullyPaid
      ? invoiceCalc.totals.grandTotal
      : Math.max(0, Number(amountReceived) || 0);

  const effectivePaidAmount = Number((primaryPaidAmount + splitPaymentsTotal).toFixed(2));
  const balanceAmount = Math.max(
    0,
    Number((invoiceCalc.totals.grandTotal - effectivePaidAmount).toFixed(2))
  );

  const effectiveCustomerStepRate = isPurchase || !stepRateEnabled
    ? 0
    : Math.max(0, Number(customerStepRateOverride ?? selectedParty?.step_rate ?? 0));
  const effectiveCustomerLitreRate =
    isPurchase || !litreRateEnabled
      ? 0
      : Math.max(0, Number(customerLitreRateOverride ?? selectedParty?.litre_rate ?? 0));
  const useSelectedPartyCustomInventory = Boolean(
    !isPurchase && selectedParty?.custom_inventory_enabled && selectedParty?.id
  );
  const selectedPartyCustomPrices =
    useSelectedPartyCustomInventory && selectedParty
      ? partyPricesMatrix[selectedParty.id] || {}
      : {};

  const previewLines = useMemo<PreviewInvoiceLine[]>(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    return invoiceLines.map((line, idx) => {
      const calc = invoiceCalc.recalculatedItems[idx];
      const matched = line.productId ? productById.get(line.productId) : undefined;
      const itemKind = line.itemKind || (matched ? resolveProductItemKind(matched) : undefined);
      const isTank = isTankProductOrLine({
        productName: line.productName || matched?.name,
        category: matched?.category,
        itemKind,
        litres: line.litres ?? matched?.litres,
      });
      const resolvedLitres =
        litreRateEnabled && isTank
          ? line.litres ??
            resolveTankLitres(
              line.productName || matched?.name,
              matched?.litres,
              undefined,
              matched?.category,
              itemKind
            )
          : null;
      const resolvedSteps = isTank
        ? null
        : line.steps ?? resolveStepsCount(line.productName, matched?.steps);
      return {
        id: line.id,
        productName: line.productName,
        hsn: line.hsn,
        quantity: line.quantity,
        unit: line.unit,
        rate: line.rate,
        discountPercent: line.discountPercent,
        taxRate: line.taxRate,
        lineTotal: calc?.lineTotal ?? Number((line.quantity * line.rate).toFixed(2)),
        taxableAmount: calc?.taxableAmount,
        discountAmount: calc?.discountAmount,
        cgstAmount: calc?.cgstAmount,
        sgstAmount: calc?.sgstAmount,
        igstAmount: calc?.igstAmount,
        steps: resolvedSteps,
        stepRate:
          stepRateEnabled && !isTank && (line.stepRate || effectiveCustomerStepRate > 0)
            ? Number(line.stepRate || effectiveCustomerStepRate)
            : null,
        litres: resolvedLitres,
        litreRate:
          litreRateEnabled && isTank && (line.litreRate || effectiveCustomerLitreRate > 0)
            ? Number(line.litreRate || effectiveCustomerLitreRate)
            : null,
      };
    });
  }, [
    invoiceLines,
    invoiceCalc.recalculatedItems,
    products,
    effectiveCustomerStepRate,
    effectiveCustomerLitreRate,
    stepRateEnabled,
    litreRateEnabled,
  ]);

  const previewPlaceOfSupply = useMemo(() => {
    if (selectedParty?.state_code && selectedParty?.state) {
      return `${selectedParty.state_code}-${selectedParty.state}`;
    }
    if (selectedParty?.state) return selectedParty.state;
    if (org?.state_code && org?.state) return `${org.state_code}-${org.state}`;
    return org?.state || "";
  }, [selectedParty?.state_code, selectedParty?.state, org?.state_code, org?.state]);

  const selectedQrPayload = useMemo(
    () =>
      buildUpiPaymentUri(selectedQrAccount, invoiceCalc.totals.grandTotal, {
        payeeName: org?.name,
        invoiceNo: invoiceNumber,
      }),
    [selectedQrAccount, invoiceCalc.totals.grandTotal, org?.name, invoiceNumber]
  );

  useEffect(() => {
    let cancelled = false;
    if (!selectedQrPayload.uri) {
      setQrCodeDataUrl(null);
      return;
    }
    generateUpiQrDataUrl(selectedQrPayload.uri, 128)
      .then((url) => {
        if (!cancelled) setQrCodeDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrCodeDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedQrPayload.uri]);

  const handleSelectInvoiceParty = (
    party: PartyRecord,
    matrixOverride?: Record<string, Record<string, number>>
  ) => {
    setSelectedParty(party);
    setCustomerStepRateOverride(null);
    setCustomerLitreRateOverride(null);
    setPartyDropdownOpen(false);
    if (!isPurchase) {
      const nextStepRate = stepRateEnabled ? Math.max(0, Number(party.step_rate || 0)) : 0;
      const nextLitreRate = litreRateEnabled ? Math.max(0, Number(party.litre_rate || 0)) : 0;
      const nextTiers = stepRateEnabled && party.apply_volume_tier_discount !== false;
      const nextCustomInv = Boolean(party.custom_inventory_enabled);
      const sourceMatrix = matrixOverride || partyPricesMatrix;
      const nextPartyPrices = nextCustomInv ? sourceMatrix[party.id] || {} : {};
      setInvoiceLines((prev) =>
        prev.length > 0
          ? recalculateLinesForCustomerStepRate({
              lines: prev,
              products,
              customerStepRate: nextStepRate,
              customerLitreRate: nextLitreRate,
              applyVolumeTiers: nextTiers,
              isPurchase: false,
              isHimgiriStore: litreRateEnabled,
              isStepRateEnabled: stepRateEnabled,
              isLitreRateEnabled: litreRateEnabled,
              usePartyCustomPrices: nextCustomInv,
              partyProductPrices: nextPartyPrices,
            }).lines
          : prev
      );
    }
  };

  const handleInvoiceStepRateOverride = (nextRateVal: number) => {
    if (!stepRateEnabled) return;
    const safeRate = Math.max(0, Number.isFinite(nextRateVal) ? nextRateVal : 0);
    setCustomerStepRateOverride(safeRate);
    if (!isPurchase) {
      setInvoiceLines((prev) =>
        prev.length > 0
          ? recalculateLinesForCustomerStepRate({
              lines: prev,
              products,
              customerStepRate: safeRate,
              customerLitreRate: effectiveCustomerLitreRate,
              applyVolumeTiers: selectedParty?.apply_volume_tier_discount !== false,
              isPurchase: false,
              isHimgiriStore: litreRateEnabled,
              isStepRateEnabled: stepRateEnabled,
              isLitreRateEnabled: litreRateEnabled,
              usePartyCustomPrices: useSelectedPartyCustomInventory,
              partyProductPrices: selectedPartyCustomPrices,
            }).lines
          : prev
      );
    }
  };

  const handleInvoiceLitreRateOverride = (nextRateVal: number) => {
    if (!litreRateEnabled) return;
    const safeRate = Math.max(0, Number.isFinite(nextRateVal) ? nextRateVal : 0);
    setCustomerLitreRateOverride(safeRate);
    if (!isPurchase) {
      setInvoiceLines((prev) =>
        prev.length > 0
          ? recalculateLinesForCustomerStepRate({
              lines: prev,
              products,
              customerStepRate: effectiveCustomerStepRate,
              customerLitreRate: safeRate,
              applyVolumeTiers: selectedParty?.apply_volume_tier_discount !== false,
              isPurchase: false,
              isHimgiriStore: litreRateEnabled,
              isStepRateEnabled: stepRateEnabled,
              isLitreRateEnabled: litreRateEnabled,
              usePartyCustomPrices: useSelectedPartyCustomInventory,
              partyProductPrices: selectedPartyCustomPrices,
            }).lines
          : prev
      );
    }
  };

  const handleAddBillItems = (selected: SelectedBillItem[]) => {
    setInvoiceLines((prev) => {
      const next = [...prev];
      for (const entry of selected) {
        const existingIdx = next.findIndex((l) => l.productId === entry.product.id);
        const appliedStepRate =
          entry.pricingMode === "step_rate" && effectiveCustomerStepRate > 0
            ? effectiveCustomerStepRate
            : null;
        const appliedLitreRate =
          entry.pricingMode === "litre_rate" && effectiveCustomerLitreRate > 0
            ? effectiveCustomerLitreRate
            : null;
        if (existingIdx >= 0) {
          next[existingIdx] = {
            ...next[existingIdx],
            quantity: next[existingIdx].quantity + entry.quantity,
            rate: entry.unitPrice,
            steps: entry.steps ?? next[existingIdx].steps ?? null,
            stepRate: appliedStepRate,
            litres: entry.litres ?? next[existingIdx].litres ?? null,
            litreRate: appliedLitreRate,
            pricingMode: entry.pricingMode || "manual",
          };
        } else {
          next.push({
            id: `line-${entry.product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            productId: entry.product.id,
            itemKind: resolveProductItemKind(entry.product),
            trackInStockflow: Boolean(
              entry.product.track_in_stockflow || entry.product.stockflow_item_id
            ),
            productName: entry.product.name,
            hsn:
              entry.product.hsn_code ||
              inferLadderHsn(entry.product.name, entry.product.material),
            steps: entry.steps ?? null,
            stepRate: appliedStepRate,
            litres: entry.litres ?? null,
            litreRate: appliedLitreRate,
            pricingMode: entry.pricingMode || "manual",
            quantity: entry.quantity,
            unit: entry.product.unit || "PCS",
            rate: entry.unitPrice,
            discountPercent: 0,
            taxRate: entry.product.gst_rate ?? 18,
            customValues: {},
          });
        }
      }
      return next;
    });
  };

  const resetForNewInvoice = async (justSavedNumber?: string) => {
    const todayIso = new Date().toISOString().split("T")[0];
    setSelectedParty(null);
    setCustomerStepRateOverride(null);
    setCustomerLitreRateOverride(null);
    setPartyDropdownOpen(false);
    setPartySearch("");
    setPartyCustomValues({});
    setInvoiceLines([]);
    setOriginalInvoiceNumber("");
    setPhoneUploadFile(null);
    setInvoiceDate(todayIso);
    setShowDueDate(false);
    setPaymentTermsDays("30");
    setDueDate(addIntervalToIsoDate(todayIso, 30, "Days"));
    setPoNumber("");
    setEwayBillNumber("");
    setVehicleNumber("");
    setInvoiceCustomValues({});
    setShowNotes(false);
    setNotes("");
    setAdditionalCharges([]);
    setChargeValidationError(null);
    setShowDiscount(false);
    setDiscountTiming("after_tax");
    setDiscountMode("flat");
    setDiscountPercentInput("0");
    setDiscountAmountInput("0");
    setAutoRoundOff(false);
    setRoundOffSign("add");
    setManualRoundOff("0");
    setAmountReceived("0");
    setPaymentMode("Cash");
    setSplitPayments([]);
    setMarkFullyPaid(false);
    setViewMode("edit");

    try {
      const nextNum = await resolveNextFromSaved(justSavedNumber);
      setInvoiceNumber(nextNum);
      if (isSales && quickSettings.invoiceDetails.enablePrefixSequence) {
        const trailingMatch = nextNum.match(/(\d+)$/);
        const nextSeq = trailingMatch
          ? parseInt(trailingMatch[1], 10)
          : Number(quickSettings.invoiceDetails.sequenceNumber || 1) + 1;
        void updateQuickSettings.mutateAsync({
          ...quickSettings,
          invoiceDetails: {
            ...quickSettings.invoiceDetails,
            sequenceNumber: nextSeq,
          },
        });
      }
      return;
    } catch {
      // Fallback numeric increment below
    }
    const parsedNum = Number(invoiceNumber);
    if (Number.isFinite(parsedNum) && parsedNum >= 1) {
      setInvoiceNumber(String(parsedNum + 1));
    }
  };

  const handleSaveInvoice = async (action: "save" | "save_and_new") => {
    if (savingAction) return;
    if (!orgId) {
      toast.error("No active organization selected");
      return;
    }
    if (!selectedParty) {
      toast.error(
        isPurchase
          ? "Please select a supplier (Bill From) before saving."
          : "Please select a party (Bill To) before saving."
      );
      setPartySearch("");
      setPartyDropdownOpen(true);
      return;
    }
    if (invoiceLines.length === 0) {
      toast.error("Please add at least one item to save the invoice.");
      setAddItemsMode("browse");
      setAddItemsOpen(true);
      return;
    }

    const ebnErr = validateOptionalEwbNumber(ewayBillNumber);
    if (ebnErr) {
      toast.error(ebnErr);
      return;
    }

    const docType = editingDocument?.docType || modeConfig.docType;
    const isSyntheticParty =
      selectedParty.id === "cash-sale-demo" ||
      selectedParty.id === "cash-sale-default" ||
      selectedParty.id.startsWith("local-party-") ||
      selectedParty.id.startsWith("edit-party-");

    const mappedItems: DocumentLineItem[] = invoiceLines.map((line, idx) => {
      const calc = invoiceCalc.recalculatedItems[idx];
      const matchedProduct = products.find((p) => p.id === line.productId);
      const hasRealProductId =
        Boolean(line.productId) && !line.productId?.startsWith("local-prod-");

      const itemKind = line.itemKind || resolveProductItemKind(matchedProduct);
      const isTank = isTankProductOrLine({
        productName: line.productName || matchedProduct?.name,
        category: matchedProduct?.category,
        itemKind,
        litres: line.litres ?? matchedProduct?.litres,
      });
      const resolvedLitres =
        litreRateEnabled && isTank
          ? line.litres ??
            resolveTankLitres(
              line.productName || matchedProduct?.name,
              matchedProduct?.litres,
              undefined,
              matchedProduct?.category,
              itemKind
            )
          : null;
      const resolvedSteps = isTank
        ? null
        : line.steps ?? resolveStepsCount(line.productName || matchedProduct?.name, matchedProduct?.steps);

      return {
        id: line.id,
        productId: hasRealProductId ? line.productId : undefined,
        productName: line.productName,
        sku: matchedProduct?.sku || "",
        barcode: matchedProduct?.barcode || "",
        hsn: line.hsn,
        itemKind,
        trackInStockflow:
          line.trackInStockflow ??
          Boolean(matchedProduct?.track_in_stockflow || matchedProduct?.stockflow_item_id),
        steps: resolvedSteps,
        stepRate:
          stepRateEnabled && line.pricingMode === "step_rate"
            ? line.stepRate ?? (effectiveCustomerStepRate > 0 ? effectiveCustomerStepRate : null)
            : null,
        litres: resolvedLitres,
        litreRate:
          litreRateEnabled && line.pricingMode === "litre_rate"
            ? line.litreRate ?? (effectiveCustomerLitreRate > 0 ? effectiveCustomerLitreRate : null)
            : null,
        pricingMode: line.pricingMode || "manual",
        quantity: line.quantity,
        unit: line.unit,
        rate: line.rate,
        taxType: "exclusive",
        discountPercent: line.discountPercent,
        discountAmount: calc?.discountAmount ?? 0,
        taxRate: line.taxRate,
        taxableAmount: calc?.taxableAmount ?? Number((line.quantity * line.rate).toFixed(2)),
        cgstAmount: calc?.cgstAmount ?? 0,
        sgstAmount: calc?.sgstAmount ?? 0,
        igstAmount: calc?.igstAmount ?? 0,
        lineTotal: calc?.lineTotal ?? Number((line.quantity * line.rate).toFixed(2)),
      };
    });

    const grandTotal = invoiceCalc.totals.grandTotal;
    const paidAmount = modeConfig.hasPaymentSection ? Math.min(grandTotal, effectivePaidAmount) : 0;
    const balanceDue = Math.max(0, Number((grandTotal - paidAmount).toFixed(2)));
    const status: DocumentStatus = !modeConfig.hasPaymentSection
      ? "sent"
      : balanceDue <= 0
      ? "paid"
      : paidAmount > 0
      ? "partial"
      : "unpaid";

    const methodSummary = hasSplitPayments
      ? [paymentMode, ...splitPayments.map((s) => s.mode)].filter(Boolean).join(" + ")
      : paidAmount > 0
      ? paymentMode
      : "Credit";

    const placeOfSupply = selectedParty.state_code
      ? `${selectedParty.state_code}-${selectedParty.state || ""}`
      : org?.state_code
      ? `${org.state_code}-${org.state || ""}`
      : "09-Uttar Pradesh";

    setSavingAction(action);
    try {
      const payload = {
        organizationId: orgId,
        docType,
        defaultTaxType: "exclusive" as const,
        documentNumber: invoiceNumber.trim(),
        referenceNumber: poNumber.trim() || undefined,
        originalInvoiceNumber: isPurchase
          ? originalInvoiceNumber.trim() || undefined
          : undefined,
        partyId: isSyntheticParty ? undefined : selectedParty.id,
        partyType: (isPurchase ? "supplier" : "customer") as "supplier" | "customer",
        partyName: selectedParty.name,
        partyPhone: selectedParty.phone || "",
        partyEmail: selectedParty.email || "",
        partyGstin: selectedParty.gstin || "",
        partyAddress: selectedParty.address || "",
        billingAddress: activeShippingAddress?.address || selectedParty.address || "",
        billingPincode: activeShippingAddress?.pincode || selectedParty.pincode || "",
        placeOfSupply,
        docDate: invoiceDate,
        dueDate: showDueDate ? dueDate : undefined,
        paymentTerms: showDueDate ? `${paymentTermsDays || 0} Days` : "Due on Receipt",
        paymentMethod: methodSummary,
        items: mappedItems,
        subtotal: invoiceCalc.totals.rawSubtotal,
        discountTotal: invoiceCalc.totals.totalDiscount,
        taxableTotal: invoiceCalc.totals.taxableTotal + additionalChargesSummary.base,
        cgstTotal: invoiceCalc.totals.cgstTotal + (isInterState ? 0 : additionalChargesSummary.tax / 2),
        sgstTotal: invoiceCalc.totals.sgstTotal + (isInterState ? 0 : additionalChargesSummary.tax / 2),
        igstTotal: invoiceCalc.totals.igstTotal + (isInterState ? additionalChargesSummary.tax : 0),
        taxTotal: invoiceCalc.totals.taxTotal + additionalChargesSummary.tax,
        roundOff: invoiceCalc.totals.roundOff,
        grandTotal,
        paidAmount,
        balanceDue,
        status,
        notes: showNotes ? notes.trim() : "",
        terms: showTerms ? terms.trim() : "",
        transportDetails:
          vehicleNumber.trim() || ewayBillNumber.trim() || editingDocument?.transportDetails
            ? {
                ...(editingDocument?.transportDetails || {}),
                vehicleNumber: vehicleNumber.trim() || undefined,
                ewayBillNo: ewayBillNumber.trim() || undefined,
              }
            : undefined,
        created_at: editingDocument?.created_at || new Date().toISOString(),
      };

      if (editingDocument) {
        const updated = await documentsService.updateDocument(
          orgId,
          editingDocument.id,
          payload,
          user?.id,
          {
            previousDocument: editingDocument,
            catalogProducts: products,
            isPrimarySeller,
          }
        );
        toast.success(`${modeConfig.label} #${updated.documentNumber} updated`);
        setEditingDocument(updated);
        setSavedReceiptDoc(updated);
        return;
      }

      const saved = await documentsService.saveDocument(
        payload,
        user?.id,
        {
          createInwardRequest: isPurchase && requireInwardRequest,
          skipInwardRequest: isPurchase && !requireInwardRequest,
          isPrimarySeller,
          catalogProducts: products,
        }
      );

      if (saved.inwardRequestNumber) {
        toast.success(
          `${modeConfig.label} #${saved.documentNumber} saved • Inward Request #${saved.inwardRequestNumber} created for QC`
        );
      } else {
        toast.success(`${modeConfig.label} #${saved.documentNumber} saved`);
      }

      if (action === "save_and_new") {
        await resetForNewInvoice(saved.documentNumber);
      } else {
        if (isSales && quickSettings.invoiceDetails.enablePrefixSequence) {
          const nextNum = await resolveNextFromSaved(saved.documentNumber);
          const trailingMatch = nextNum.match(/(\d+)$/);
          const nextSeq = trailingMatch
            ? parseInt(trailingMatch[1], 10)
            : Number(quickSettings.invoiceDetails.sequenceNumber || 1) + 1;
          void updateQuickSettings.mutateAsync({
            ...quickSettings,
            invoiceDetails: {
              ...quickSettings.invoiceDetails,
              sequenceNumber: nextSeq,
            },
          });
        }
        setSavedReceiptDoc(saved);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save invoice");
    } finally {
      setSavingAction(null);
    }
  };

  const renderPartyPickerDropdown = (placeholderText: string) => (
    <div ref={partyPickerRef} className="relative">
      <div className="relative">
        <Input
          autoFocus
          value={partySearch}
          onChange={(e) => setPartySearch(e.target.value)}
          placeholder={placeholderText}
          className="h-10 pr-9 text-xs border-primary/60 focus-visible:ring-primary/30"
        />
        <button
          type="button"
          onClick={() => setPartyDropdownOpen(false)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          title="Close party list"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-border bg-popover shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 text-[11px] font-medium text-muted-foreground border-b border-border bg-muted/20">
          <span>Party Name</span>
          <span>Balance</span>
        </div>
        <div className="max-h-52 overflow-y-auto divide-y divide-border/40">
          {filteredParties.length === 0 ? (
            <p className="px-3 py-4 text-xs text-center text-muted-foreground">
              No matching parties found
            </p>
          ) : (
            filteredParties.map((party) => (
              <button
                key={party.id}
                type="button"
                onClick={() => handleSelectInvoiceParty(party)}
                className="w-full px-3 py-2.5 text-xs flex items-center justify-between hover:bg-primary/5 transition-colors text-left"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">{party.name}</p>
                  {party.phone && (
                    <p className="text-[11px] text-muted-foreground">{party.phone}</p>
                  )}
                </div>
                <span className="font-mono text-xs text-foreground shrink-0">
                  {formatINR(party.opening_balance || 0)}
                </span>
              </button>
            ))
          )}
        </div>
        <div className="p-2 border-t border-border bg-background">
          <button
            type="button"
            onClick={() => {
              setPartyDropdownOpen(false);
              setEditingParty(null);
              setPartyModalInitialTab("basic");
              setCreatePartyOpen(true);
            }}
            className="w-full py-2 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Party
          </button>
        </div>
      </div>
    </div>
  );

  const currentPreviewData: CustomizePreviewData = {
    mode,
    org,
    invoiceNumber,
    originalInvoiceNumber,
    invoiceDate,
    dueDate,
    showDueDate,
    poNumber,
    ewayBillNumber,
    vehicleNumber,
    placeOfSupply: previewPlaceOfSupply,
    party: selectedParty,
    shippingAddress: previewShippingAddress,
    lines: previewLines,
    subtotal: invoiceCalc.totals.rawSubtotal,
    taxableTotal: invoiceCalc.totals.taxableTotal,
    cgstTotal: invoiceCalc.totals.cgstTotal,
    sgstTotal: invoiceCalc.totals.sgstTotal,
    igstTotal: invoiceCalc.totals.igstTotal,
    taxTotal: invoiceCalc.totals.taxTotal,
    isInterState,
    additionalCharges,
    additionalChargesBase: additionalChargesSummary.base,
    additionalChargesTax: additionalChargesSummary.tax,
    discountAmount: invoiceCalc.totals.overallDiscount,
    roundOff: invoiceCalc.totals.roundOff,
    grandTotal: invoiceCalc.totals.grandTotal,
    amountReceived: effectivePaidAmount,
    balanceAmount,
    showNotes,
    notes,
    showTerms,
    terms,
    bankAccount: selectedBankAccount,
    qrCodeDataUrl,
    qrVpa: selectedQrPayload.vpa,
    signatureDataUrl: savedSignature?.dataUrl || null,
  };

  return (
    <div className="min-h-screen bg-muted/20 flex flex-col overflow-x-clip">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-background border-b border-border px-2.5 sm:px-5 min-h-14 py-1.5 sm:py-0 pt-safe flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 gap-1.5 text-xs shrink-0"
            onClick={() => navigate(modeConfig.exitPath)}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Exit</span>
          </Button>
          <h1 className="text-sm sm:text-base font-bold truncate">
            {isEditingDocument
              ? modeConfig.editPageTitle
              : isSales && repeatInvoice
              ? "Create Automated Sales Invoice"
              : modeConfig.pageTitle}
          </h1>
          {isEditingDocument && (
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-primary/10 text-primary text-[11px] font-mono font-semibold shrink-0">
              Editing #{invoiceNumber}
            </span>
          )}
        </div>

        {/* Center Edit / Preview Toggle */}
        <div className="hidden md:flex items-center p-0.5 rounded-lg bg-muted border border-border">
          <button
            type="button"
            onClick={() => setViewMode("edit")}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors",
              viewMode === "edit"
                ? "bg-background text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Edit Mode</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("preview")}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors",
              viewMode === "preview"
                ? "bg-background text-primary shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Mode</span>
          </button>
        </div>

        {/* Right Header Actions */}
        <div className="flex items-center flex-wrap justify-end gap-1.5 sm:gap-2 shrink-0 max-w-full">
          {isPurchase && (
            <>
              <input
                ref={phoneUploadRef}
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setPhoneUploadFile(file.name);
                  toast.success(`Attached bill "${file.name}"`);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 gap-1.5 text-xs border-orange-400 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                onClick={() => phoneUploadRef.current?.click()}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">
                  {phoneUploadFile ? `Uploaded: ${phoneUploadFile}` : "Upload using Phone"}
                </span>
                <span className="md:hidden">
                  {phoneUploadFile ? "Uploaded" : "Upload"}
                </span>
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2.5 gap-1.5 text-xs"
            title="Customize Invoice Design"
            onClick={() => setCustomizeOpen(true)}
          >
            <Paintbrush className="w-3.5 h-3.5 text-primary" />
            <span className="hidden md:inline">Customize</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            title="Quick Settings"
            onClick={() => openQuickSettings("invoice_details")}
          >
            <Settings className="w-4 h-4" />
          </Button>
          {!repeatInvoice && !isEditingDocument && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs hidden sm:inline-flex"
              disabled={savingAction !== null}
              onClick={() => void handleSaveInvoice("save_and_new")}
            >
              {savingAction === "save_and_new" ? "Saving..." : "Save & New"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="h-8 text-xs"
            disabled={savingAction !== null || loadingEditingDocument}
            onClick={() => void handleSaveInvoice("save")}
          >
            {savingAction === "save"
              ? isEditingDocument
                ? "Updating..."
                : "Saving..."
              : isEditingDocument
              ? "Update Invoice"
              : "Save"}
          </Button>
          <Button
            type="button"
            variant={shortcutsOpen ? "secondary" : "ghost"}
            size="icon"
            className="h-8 w-8 hidden sm:inline-flex"
            title="Keyboard Shortcuts (Alt)"
            onClick={() => setShortcutsOpen((prev) => !prev)}
          >
            <Keyboard className="w-4 h-4 text-muted-foreground" />
          </Button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0">
        {/* Main Invoice Canvas */}
        <main className="flex-1 p-2.5 sm:p-4 pb-20 sm:pb-6 overflow-y-auto overflow-x-hidden min-w-0">
          {loadingEditingDocument ? (
            <div className="max-w-7xl mx-auto rounded-xl border border-border bg-card p-12 text-center text-xs text-muted-foreground">
              Loading invoice details for editing...
            </div>
          ) : viewMode === "preview" ? (
            <div className="overflow-x-auto pb-1">
              <SalesInvoicePreview {...currentPreviewData} design={invoiceDesign} />
            </div>
          ) : (
            <div className="max-w-7xl mx-auto rounded-xl border border-border bg-card shadow-sm overflow-hidden min-w-0">
              {/* Top 2-column grid: Bill To (+ Ship To when party selected) + Invoice Details */}
              <div className="grid grid-cols-1 lg:grid-cols-12 border-b border-border">
                {/* Bill To / Ship To */}
                {selectedParty ? (
                  <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-border grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                    {/* Bill To */}
                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-medium text-muted-foreground">
                          {isPurchase ? "Bill From" : "Bill To"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-[11px] gap-1"
                            onClick={() => {
                              setEditingParty({
                                ...selectedParty,
                                phone: selectedParty.phone || org?.phone || "",
                              });
                              setPartyModalInitialTab("basic");
                              setCreatePartyOpen(true);
                            }}
                          >
                            <SquarePen className="w-3 h-3" />
                            <span>Edit Party</span>
                          </Button>
                          <div className="relative group">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px] gap-1"
                              onClick={() => {
                                setPartySearch("");
                                setPartyDropdownOpen((prev) => !prev);
                              }}
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Change Party</span>
                            </Button>
                            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-40 px-2 py-1 rounded bg-slate-900 text-white text-[10px] font-medium whitespace-nowrap shadow">
                              Shift+Y
                            </span>
                          </div>
                          <button
                            type="button"
                            title="Party Quick Settings"
                            onClick={() => openQuickSettings("party_details")}
                            className="h-7 w-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                          >
                            <Settings className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {partyDropdownOpen ? (
                        renderPartyPickerDropdown(
                          selectedParty.name || "Search party by name or number"
                        )
                      ) : (
                        <div className="space-y-1 text-xs">
                          <p className="font-bold text-sm text-foreground truncate">
                            {selectedParty.name || selectedParty.company_name || "Party"}
                          </p>
                          {(selectedParty.phone || org?.phone) && (
                            <p className="text-xs text-muted-foreground">
                              Phone Number:{" "}
                              <span className="text-foreground font-medium">
                                {selectedParty.phone || org?.phone}
                              </span>
                            </p>
                          )}
                          {selectedParty.gstin && (
                            <p className="text-[11px] text-muted-foreground">
                              GSTIN: {selectedParty.gstin}
                            </p>
                          )}
                          {selectedParty.address && (
                            <p className="text-[11px] text-muted-foreground truncate">
                              {selectedParty.address}
                            </p>
                          )}

                          {!isPurchase &&
                            ((stepRateEnabled && effectiveCustomerStepRate > 0) ||
                              (litreRateEnabled && effectiveCustomerLitreRate > 0) ||
                              useSelectedPartyCustomInventory) && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {stepRateEnabled && effectiveCustomerStepRate > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-mono">
                                    <Layers className="w-3 h-3 text-primary" />
                                    {formatINR(effectiveCustomerStepRate)}/step
                                  </span>
                                )}
                                {litreRateEnabled && effectiveCustomerLitreRate > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-mono text-primary">
                                    <Droplets className="w-3 h-3" />
                                    {formatINR(effectiveCustomerLitreRate)}/L
                                  </span>
                                )}
                                {useSelectedPartyCustomInventory && (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-mono text-primary">
                                    <Package className="w-3 h-3" />
                                    Custom Inventory
                                  </span>
                                )}
                              </div>
                            )}

                          {quickSettings.partyDetails.customFields.filter((f) => f.name.trim())
                            .length > 0 && (
                            <div className="pt-2 mt-2 border-t border-border/60 grid grid-cols-1 gap-2">
                              {quickSettings.partyDetails.customFields
                                .filter((f) => f.name.trim())
                                .map((cf) => (
                                  <div key={cf.id} className="space-y-1">
                                    <Label className="text-[11px] text-muted-foreground font-normal">
                                      {cf.name}
                                    </Label>
                                    <Input
                                      value={partyCustomValues[cf.id] || ""}
                                      onChange={(e) =>
                                        setPartyCustomValues((prev) => ({
                                          ...prev,
                                          [cf.id]: e.target.value,
                                        }))
                                      }
                                      placeholder={`Enter ${cf.name}`}
                                      className="h-8 text-xs"
                                    />
                                  </div>
                                ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Ship To */}
                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-medium text-muted-foreground">Ship To</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-[11px] gap-1"
                          onClick={() => {
                            setEditingParty({
                              ...selectedParty,
                              phone: selectedParty.phone || org?.phone || "",
                            });
                            setPartyModalInitialTab("address");
                            setCreatePartyOpen(true);
                          }}
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Change Shipping Address</span>
                        </Button>
                      </div>

                      {(() => {
                        const partyDisplayName =
                          selectedParty.name || selectedParty.company_name || "Party";
                        const customShipName =
                          activeShippingAddress?.name &&
                          activeShippingAddress.name.trim() !== "Business Name" &&
                          activeShippingAddress.name.trim().toLowerCase() !==
                            partyDisplayName.trim().toLowerCase()
                            ? activeShippingAddress.name.trim()
                            : "";
                        const shipPhone = selectedParty.phone || org?.phone;
                        const shipAddress =
                          activeShippingAddress?.address || selectedParty.address;
                        const shipMeta = activeShippingAddress
                          ? [
                              activeShippingAddress.city,
                              activeShippingAddress.state,
                              activeShippingAddress.pincode,
                            ]
                              .filter(
                                (part) =>
                                  Boolean(
                                    part &&
                                      !(shipAddress || "")
                                        .toLowerCase()
                                        .includes(part.toLowerCase())
                                  )
                              )
                              .join(", ")
                          : "";
                        return (
                          <div className="space-y-1 text-xs">
                            <p className="font-bold text-sm text-foreground truncate">
                              {partyDisplayName}
                            </p>
                            {customShipName && (
                              <p className="text-xs font-medium text-foreground/80 truncate">
                                {customShipName}
                              </p>
                            )}
                            {shipPhone && (
                              <p className="text-xs text-muted-foreground">
                                Phone Number:{" "}
                                <span className="text-foreground font-medium">{shipPhone}</span>
                              </p>
                            )}
                            {shipAddress && (
                              <p className="text-[11px] text-muted-foreground truncate">
                                {shipAddress}
                              </p>
                            )}
                            {shipMeta && (
                              <p className="text-[11px] text-muted-foreground truncate">
                                {shipMeta}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                ) : (
                  <div className="lg:col-span-7 p-4 border-b lg:border-b-0 lg:border-r border-border space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        {isPurchase ? "Bill From" : "Bill To"}
                      </span>
                      <button
                        type="button"
                        title="Party Quick Settings"
                        onClick={() => openQuickSettings("party_details")}
                        className="h-7 w-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {partyDropdownOpen ? (
                      renderPartyPickerDropdown("Search party by name or number")
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setPartySearch("");
                          setPartyDropdownOpen(true);
                        }}
                        className="w-full sm:w-52 h-28 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        Add Party
                      </button>
                    )}
                  </div>
                )}

                {/* Invoice Details */}
                <div className="lg:col-span-5 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Invoice Details
                    </span>
                    <div className="flex items-center gap-2.5">
                      {isSales && !isEditingDocument && (
                        <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                          <Switch
                            checked={repeatInvoice}
                            onCheckedChange={setRepeatInvoice}
                            className="scale-90"
                          />
                          <span>Repeat this Invoice</span>
                        </label>
                      )}
                      <button
                        type="button"
                        title="Invoice Details Quick Settings"
                        onClick={() => openQuickSettings("invoice_details")}
                        className="h-7 w-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {repeatInvoice ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            Start Date
                          </Label>
                          <Input
                            type="date"
                            value={repeatStartDate}
                            onChange={(e) => setRepeatStartDate(e.target.value)}
                            className="h-9 text-xs"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            End Date
                          </Label>
                          <Input
                            type="date"
                            value={repeatEndDate}
                            onChange={(e) => setRepeatEndDate(e.target.value)}
                            className="h-9 text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            Repeat Every
                          </Label>
                          <div className="flex items-center">
                            <Input
                              type="number"
                              min={1}
                              value={repeatEveryValue}
                              onChange={(e) => setRepeatEveryValue(e.target.value)}
                              className="h-9 rounded-r-none text-xs font-mono"
                            />
                            <Select
                              value={repeatEveryUnit}
                              onValueChange={(v) => setRepeatEveryUnit(v as RepeatUnit)}
                            >
                              <SelectTrigger className="h-9 w-28 rounded-l-none border-l-0 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Days">Days</SelectItem>
                                <SelectItem value="Weeks">Weeks</SelectItem>
                                <SelectItem value="Months">Months</SelectItem>
                                <SelectItem value="Years">Years</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            Payment Terms
                          </Label>
                          <div className="flex items-center">
                            <Input
                              type="number"
                              min={0}
                              value={repeatPaymentTerms}
                              onChange={(e) => setRepeatPaymentTerms(e.target.value)}
                              className="h-9 rounded-r-none text-xs font-mono"
                            />
                            <span className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-muted/30 flex items-center text-xs text-muted-foreground shrink-0">
                              Days
                            </span>
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">Note :</span> Next Invoice
                        will be generated on {formatDisplayDate(nextRepeatDate)}
                      </p>

                      <div className="rounded-lg bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/20 px-3 py-2.5 flex items-start gap-2 text-xs text-foreground">
                        <Info className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                        <p className="leading-relaxed">
                          <span className="font-bold">
                            {scheduledInvoiceCount}{" "}
                            {scheduledInvoiceCount === 1 ? "invoice" : "invoices"}
                          </span>{" "}
                          will be created in this period. Invoice numbers are assigned
                          automatically when each invoice is created.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            {modeConfig.numberLabel}
                          </Label>
                          <Input
                            value={invoiceNumber}
                            onChange={(e) => setInvoiceNumber(e.target.value)}
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            {modeConfig.dateLabel}
                          </Label>
                          <Input
                            type="date"
                            value={invoiceDate}
                            onChange={(e) => {
                              const nextInvDate = e.target.value;
                              setInvoiceDate(nextInvDate);
                              const days = Math.max(0, Number(paymentTermsDays) || 0);
                              if (nextInvDate) {
                                setDueDate(
                                  days === 0
                                    ? nextInvDate
                                    : addIntervalToIsoDate(nextInvDate, days, "Days")
                                );
                              }
                            }}
                            className="h-9 text-xs"
                          />
                        </div>
                      </div>

                      {isPurchase && (
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            Original Invoice No.
                          </Label>
                          <Input
                            value={originalInvoiceNumber}
                            onChange={(e) => setOriginalInvoiceNumber(e.target.value)}
                            placeholder="Original Invoice No."
                            className="h-9 text-xs font-mono"
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label className="text-[11px] text-muted-foreground font-normal">
                          Vehicle Number
                        </Label>
                        <Input
                          value={vehicleNumber}
                          onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                          placeholder="e.g. UP16AB1234"
                          className="h-9 text-xs font-mono uppercase"
                        />
                      </div>

                      {modeConfig.hasDueDate && (showDueDate ? (
                        <div className="relative rounded-lg border border-dashed border-border p-3 pt-2.5">
                          <button
                            type="button"
                            onClick={() => setShowDueDate(false)}
                            title="Remove Due Date"
                            className="absolute -right-2 -top-2 w-5 h-5 rounded-full border border-border bg-background text-muted-foreground hover:text-foreground flex items-center justify-center shadow-xs"
                          >
                            <X className="w-3 h-3" />
                          </button>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <Label className="text-[11px] text-muted-foreground font-normal">
                                Payment Terms
                              </Label>
                              <div className="flex items-center">
                                <Input
                                  type="number"
                                  min={0}
                                  value={paymentTermsDays}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setPaymentTermsDays(raw);
                                    const days = Math.max(0, Math.floor(Number(raw) || 0));
                                    if (invoiceDate) {
                                      setDueDate(
                                        days === 0
                                          ? invoiceDate
                                          : addIntervalToIsoDate(invoiceDate, days, "Days")
                                      );
                                    }
                                  }}
                                  className="h-9 rounded-r-none text-xs font-mono"
                                />
                                <span className="h-9 px-3 rounded-r-md border border-l-0 border-input bg-muted/30 flex items-center text-xs text-muted-foreground shrink-0">
                                  Days
                                </span>
                              </div>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[11px] text-muted-foreground font-normal">
                                Due Date
                              </Label>
                              <Input
                                type="date"
                                value={dueDate}
                                onChange={(e) => {
                                  const nextDue = e.target.value;
                                  setDueDate(nextDue);
                                  if (invoiceDate && nextDue) {
                                    const invMs = new Date(`${invoiceDate}T00:00:00`).getTime();
                                    const dueMs = new Date(`${nextDue}T00:00:00`).getTime();
                                    if (!Number.isNaN(invMs) && !Number.isNaN(dueMs)) {
                                      const diffDays = Math.max(
                                        0,
                                        Math.round((dueMs - invMs) / (1000 * 60 * 60 * 24))
                                      );
                                      setPaymentTermsDays(String(diffDays));
                                    }
                                  }
                                }}
                                className="h-9 text-xs"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const days = Math.max(0, Math.floor(Number(paymentTermsDays) || 30));
                            setPaymentTermsDays(String(days));
                            if (invoiceDate) {
                              setDueDate(
                                days === 0
                                  ? invoiceDate
                                  : addIntervalToIsoDate(invoiceDate, days, "Days")
                              );
                            }
                            setShowDueDate(true);
                          }}
                          className="w-full py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Due Date
                        </button>
                      ))}
                    </>
                  )}

                  {/* Dynamic Invoice Custom Fields from Quick Settings */}
                  {hasInvoiceExtraFields && (
                    <div className="pt-2 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {invoiceDetails.suggestedFields.poNumber && (
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            PO Number
                          </Label>
                          <Input
                            value={poNumber}
                            onChange={(e) => setPoNumber(e.target.value)}
                            placeholder="Enter PO Number"
                            className="h-8 text-xs"
                          />
                        </div>
                      )}
                      {invoiceDetails.suggestedFields.ewayBillNumber && (
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            E-way Bill Number
                          </Label>
                          <Input
                            value={ewayBillNumber}
                            maxLength={EWB_NUMBER_MAX_LENGTH}
                            onChange={(e) => setEwayBillNumber(sanitizeEwbNumberInput(e.target.value))}
                            placeholder="12 or 14-digit E-way Bill No."
                            className="h-8 text-xs font-mono"
                          />
                        </div>
                      )}
                      {enabledInvoiceCustomFields.map((cf) => (
                        <div key={cf.id} className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground font-normal">
                            {cf.name}
                          </Label>
                          <Input
                            value={invoiceCustomValues[cf.id] || ""}
                            onChange={(e) =>
                              setInvoiceCustomValues((prev) => ({
                                ...prev,
                                [cf.id]: e.target.value,
                              }))
                            }
                            placeholder={`Enter ${cf.name}`}
                            className="h-8 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {!isPurchase &&
                ((stepRateEnabled && effectiveCustomerStepRate > 0) ||
                  (litreRateEnabled &&
                    (effectiveCustomerLitreRate > 0 ||
                      (selectedParty && selectedParty.id !== "cash-sale-demo") ||
                      invoiceLines.some(
                        (l) =>
                          l.pricingMode === "litre_rate" ||
                          isTankProductOrLine({
                            productName: l.productName,
                            itemKind: l.itemKind,
                            litres: l.litres,
                          })
                      )))) && (
                  <div className="px-4 py-2.5 border-b border-border bg-muted/20 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                      {stepRateEnabled && effectiveCustomerStepRate > 0 && (
                        <div className="flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span className="text-[11px] font-medium text-muted-foreground">
                            ₹/Step:
                          </span>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={effectiveCustomerStepRate || ""}
                            placeholder="0"
                            onChange={(e) =>
                              handleInvoiceStepRateOverride(Number(e.target.value || 0))
                            }
                            className="h-7 w-20 text-xs font-mono"
                          />
                        </div>
                      )}
                      {litreRateEnabled && (
                        <div className="flex items-center gap-1.5">
                          <Droplets className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Tank ₹/Litre:
                          </span>
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={effectiveCustomerLitreRate || ""}
                            placeholder="0.00"
                            onChange={(e) =>
                              handleInvoiceLitreRateOverride(Number(e.target.value || 0))
                            }
                            className="h-7 w-24 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>
                    {litreRateEnabled && effectiveCustomerLitreRate > 0 && (
                      <div className="flex flex-wrap gap-3 text-[11px] font-mono text-muted-foreground">
                        <span>500L: {formatINR(500 * effectiveCustomerLitreRate)}</span>
                        <span>1000L: {formatINR(1000 * effectiveCustomerLitreRate)}</span>
                        <span>2000L: {formatINR(2000 * effectiveCustomerLitreRate)}</span>
                      </div>
                    )}
                  </div>
                )}

              {/* Item Table Section */}
              <div className="border-b border-border overflow-x-auto">
                <table className="w-full text-xs border-collapse min-w-[720px]">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-[11px] font-semibold uppercase text-muted-foreground">
                      <th className="px-3 py-2.5 text-left w-12 border-r border-border/60">NO</th>
                      <th className="px-3 py-2.5 text-left border-r border-border/60">ITEMS</th>
                      {itemTableDetails.fixedColumns.hsn && (
                        <th className="px-3 py-2.5 text-left w-28 border-r border-border/60">
                          HSN
                        </th>
                      )}
                      <th className="px-3 py-2.5 text-right w-24 border-r border-border/60">QTY</th>
                      <th className="px-3 py-2.5 text-right w-32 border-r border-border/60">
                        PRICE/ITEM (₹)
                      </th>
                      {itemTableDetails.fixedColumns.discount && (
                        <th className="px-3 py-2.5 text-right w-28 border-r border-border/60">
                          DISCOUNT
                        </th>
                      )}
                      {itemTableDetails.fixedColumns.tax && (
                        <th className="px-3 py-2.5 text-right w-24 border-r border-border/60">
                          TAX
                        </th>
                      )}
                      {enabledCustomColumns.map((col) => (
                        <th
                          key={col.id}
                          className="px-3 py-2.5 text-left w-28 border-r border-border/60"
                        >
                          {col.name}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right w-32 border-r border-border/60">
                        AMOUNT (₹)
                      </th>
                      <th className="px-2 py-2 text-center w-12">
                        <button
                          type="button"
                          title="Item Table Quick Settings"
                          onClick={() => openQuickSettings("item_table")}
                          className="h-7 w-7 rounded-md border border-border inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-background transition-colors"
                        >
                          <Settings className="w-3.5 h-3.5" />
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceLines.map((line, idx) => {
                      const calcLine = invoiceCalc.recalculatedItems[idx];
                      return (
                        <tr key={line.id} className="border-b border-border hover:bg-muted/15">
                          <td className="px-3 py-2 text-muted-foreground font-mono border-r border-border/60">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2 border-r border-border/60">
                            <p className="font-medium text-foreground">{line.productName}</p>
                          </td>
                          {itemTableDetails.fixedColumns.hsn && (
                            <td className="px-2 py-1.5 border-r border-border/60">
                              <Input
                                value={line.hsn}
                                onChange={(e) =>
                                  setInvoiceLines((prev) =>
                                    prev.map((l) =>
                                      l.id === line.id ? { ...l, hsn: e.target.value } : l
                                    )
                                  )
                                }
                                className="h-7 text-xs font-mono"
                              />
                            </td>
                          )}
                          <td className="px-2 py-1.5 border-r border-border/60">
                            <Input
                              type="number"
                              min={1}
                              value={line.quantity}
                              onChange={(e) =>
                                setInvoiceLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) }
                                      : l
                                  )
                                )
                              }
                              className="h-7 text-xs font-mono text-right"
                            />
                          </td>
                          <td className="px-2 py-1.5 border-r border-border/60">
                            <Input
                              type="number"
                              min={0}
                              value={line.rate}
                              onChange={(e) =>
                                setInvoiceLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? {
                                          ...l,
                                          rate: Math.max(0, Number(e.target.value) || 0),
                                          pricingMode: "manual",
                                          stepRate: null,
                                          litreRate: null,
                                        }
                                      : l
                                  )
                                )
                              }
                              className="h-7 text-xs font-mono text-right"
                            />
                            {line.pricingMode === "party_price" ? (
                              <p className="text-[10px] text-primary font-mono text-right mt-0.5">
                                Party Price
                              </p>
                            ) : line.pricingMode === "step_rate" && line.steps && line.stepRate ? (
                              <p className="text-[10px] text-primary font-mono text-right mt-0.5">
                                {line.steps}×₹{line.stepRate}/step
                              </p>
                            ) : line.pricingMode === "litre_rate" && line.litres && line.litreRate ? (
                              <p className="text-[10px] text-primary font-mono text-right mt-0.5">
                                {line.litres}L×₹{line.litreRate}/L
                              </p>
                            ) : null}
                          </td>
                          {itemTableDetails.fixedColumns.discount && (
                            <td className="px-2 py-1.5 border-r border-border/60">
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                value={line.discountPercent}
                                onChange={(e) =>
                                  setInvoiceLines((prev) =>
                                    prev.map((l) =>
                                      l.id === line.id
                                        ? {
                                            ...l,
                                            discountPercent: Math.min(
                                              100,
                                              Math.max(0, Number(e.target.value) || 0)
                                            ),
                                          }
                                        : l
                                    )
                                  )
                                }
                                placeholder="%"
                                className="h-7 text-xs font-mono text-right"
                              />
                            </td>
                          )}
                          {itemTableDetails.fixedColumns.tax && (
                            <td className="px-2 py-1.5 border-r border-border/60">
                              <Input
                                type="number"
                                min={0}
                                value={line.taxRate}
                                onChange={(e) =>
                                  setInvoiceLines((prev) =>
                                    prev.map((l) =>
                                      l.id === line.id
                                        ? { ...l, taxRate: Math.max(0, Number(e.target.value) || 0) }
                                        : l
                                    )
                                  )
                                }
                                placeholder="%"
                                className="h-7 text-xs font-mono text-right"
                              />
                            </td>
                          )}
                          {enabledCustomColumns.map((col) => (
                            <td key={col.id} className="px-2 py-1.5 border-r border-border/60">
                              <Input
                                value={line.customValues[col.id] || ""}
                                onChange={(e) =>
                                  setInvoiceLines((prev) =>
                                    prev.map((l) =>
                                      l.id === line.id
                                        ? {
                                            ...l,
                                            customValues: {
                                              ...l.customValues,
                                              [col.id]: e.target.value,
                                            },
                                          }
                                        : l
                                    )
                                  )
                                }
                                className="h-7 text-xs"
                              />
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right font-mono font-semibold border-r border-border/60">
                            {formatINR(calcLine?.lineTotal || 0)}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              title="Remove Item"
                              onClick={() =>
                                setInvoiceLines((prev) => prev.filter((l) => l.id !== line.id))
                              }
                              className="p-1 text-destructive hover:bg-destructive/10 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="border-b border-border">
                      <td
                        colSpan={
                          5 +
                          (itemTableDetails.fixedColumns.hsn ? 1 : 0) +
                          (itemTableDetails.fixedColumns.discount ? 1 : 0) +
                          (itemTableDetails.fixedColumns.tax ? 1 : 0) +
                          enabledCustomColumns.length
                        }
                        className="p-2.5"
                      >
                        <div className="sticky left-2.5 z-10 flex items-center gap-2 w-[calc(100vw-3.25rem)] sm:w-full sm:static">
                          <button
                            type="button"
                            onClick={() => {
                              setAddItemsMode("browse");
                              setAddItemsOpen(true);
                            }}
                            className="flex-1 py-2.5 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1.5"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Item
                          </button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 text-xs gap-1.5 shrink-0"
                            onClick={() => {
                              setAddItemsMode("scan");
                              setAddItemsOpen(true);
                            }}
                          >
                            <ScanBarcode className="w-4 h-4" />
                            Scan Barcode
                          </Button>
                        </div>
                      </td>
                    </tr>
                    <tr className="bg-muted/20 font-semibold">
                      <td
                        colSpan={2 + (itemTableDetails.fixedColumns.hsn ? 1 : 0)}
                        className="px-3 py-2.5 text-right border-r border-border/60"
                      >
                        Subtotal
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono border-r border-border/60">
                        {invoiceCalc.totals.totalQty}
                      </td>
                      <td className="px-3 py-2.5 border-r border-border/60" />
                      {itemTableDetails.fixedColumns.discount && (
                        <td className="px-3 py-2.5 text-right font-mono border-r border-border/60">
                          {formatINR(invoiceCalc.totals.itemDiscounts)}
                        </td>
                      )}
                      {itemTableDetails.fixedColumns.tax && (
                        <td className="px-3 py-2.5 text-right font-mono border-r border-border/60">
                          {formatINR(invoiceCalc.totals.taxTotal)}
                        </td>
                      )}
                      {enabledCustomColumns.map((col) => (
                        <td key={col.id} className="px-3 py-2.5 border-r border-border/60" />
                      ))}
                      <td className="px-3 py-2.5 text-right font-mono border-r border-border/60">
                        {formatINR(invoiceCalc.totals.grandTotal)}
                      </td>
                      <td className="px-2 py-2.5" />
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Bottom 2-Column Split */}
              <div className="grid grid-cols-1 lg:grid-cols-12">
                {/* Bottom Left: Notes, Terms, Bank, Payment QR */}
                <div className="lg:col-span-7 border-b lg:border-b-0 lg:border-r border-border divide-y divide-border text-xs">
                  <div className="p-4">
                    {showNotes ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Label className="text-xs text-muted-foreground">Notes</Label>
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-foreground"
                            onClick={() => setShowNotes(false)}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          rows={2}
                          placeholder="Add notes..."
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowNotes(true)}
                        className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                      >
                        <FilePlus2 className="w-4 h-4" />
                        Add Notes
                      </button>
                    )}
                  </div>

                  <div className="p-4">
                    {showTerms ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-muted-foreground font-medium">
                            Terms &amp; Conditions
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowTerms(false)}
                            className="text-muted-foreground hover:text-foreground"
                            title="Hide Terms & Conditions"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <textarea
                          value={terms}
                          onChange={(e) => setTerms(e.target.value)}
                          rows={3}
                          placeholder="Enter your terms and conditions"
                          className="w-full rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowTerms(true)}
                        className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                      >
                        <FilePlus2 className="w-4 h-4" />
                        Add Terms &amp; Conditions
                      </button>
                    )}
                  </div>

                  {!isPurchase && (
                    <>
                      <div className="p-4">
                        {selectedBankAccount ? (
                          <div className="rounded-md border border-border bg-muted/20 p-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                <Building2 className="w-4 h-4 text-primary shrink-0" />
                                <span>{selectedBankAccount.accountName}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setAddBankOpen(true)}
                                  className="text-xs font-medium text-primary hover:underline"
                                >
                                  Change
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedBankAccount(null)}
                                  aria-label="Remove bank account"
                                  className="text-muted-foreground hover:text-foreground"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            {(selectedBankAccount.bankName || selectedBankAccount.branchName) && (
                              <p className="text-xs text-muted-foreground">
                                {[selectedBankAccount.bankName, selectedBankAccount.branchName]
                                  .filter(Boolean)
                                  .join(", ")}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                              {selectedBankAccount.accountHolderName && (
                                <span>Holder: {selectedBankAccount.accountHolderName}</span>
                              )}
                              {selectedBankAccount.accountNumber && (
                                <span>A/c: {selectedBankAccount.accountNumber}</span>
                              )}
                              {selectedBankAccount.ifscCode && (
                                <span>IFSC: {selectedBankAccount.ifscCode}</span>
                              )}
                              {selectedBankAccount.upiId && (
                                <span>UPI: {selectedBankAccount.upiId}</span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAddBankOpen(true)}
                            className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                          >
                            <Building2 className="w-4 h-4" />
                            Add Bank Account
                          </button>
                        )}
                      </div>

                      <div className="p-4">
                        {selectedQrAccount ? (
                          <div className="rounded-md border border-border bg-muted/20 p-3 flex items-center gap-3">
                            {qrCodeDataUrl ? (
                              <img
                                src={qrCodeDataUrl}
                                alt="UPI Payment QR"
                                className="w-16 h-16 rounded bg-white p-1 border border-border/60 shrink-0"
                              />
                            ) : (
                              <div className="w-16 h-16 rounded bg-white border border-border/60 flex items-center justify-center shrink-0">
                                <QrCode className="w-6 h-6 text-muted-foreground" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-foreground truncate">
                                  {selectedQrAccount.accountName}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setPaymentQrOpen(true)}
                                    className="text-xs font-medium text-primary hover:underline"
                                  >
                                    Change
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedQrAccount(null)}
                                    aria-label="Remove Payment QR"
                                    className="text-muted-foreground hover:text-foreground"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              {selectedQrPayload.vpa && (
                                <p className="text-xs text-muted-foreground truncate">
                                  UPI: {selectedQrPayload.vpa}
                                </p>
                              )}
                              <p className="text-xs font-medium text-foreground">
                                QR Amount: {formatINR(invoiceCalc.totals.grandTotal)}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPaymentQrOpen(true)}
                            className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                          >
                            <QrCode className="w-4 h-4" />
                            Add Payment QR
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Bottom Right: Charges, Discount, Totals, Payment, Signature */}
                <div className="lg:col-span-5 divide-y divide-border text-xs">
                  <div className="p-4 space-y-2.5">
                    {additionalCharges.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setChargeValidationError(null);
                          setAdditionalCharges([
                            {
                              id: `chg-${Date.now()}`,
                              name: "",
                              amount: "0",
                              taxRate: "none",
                            },
                          ]);
                        }}
                        className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                      >
                        <PlusCircle className="w-4 h-4" />
                        Add Additional Charges
                      </button>
                    ) : (
                      <div className="space-y-2">
                        {additionalCharges.map((charge) => (
                          <div key={charge.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                            <Input
                              value={charge.name}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val.trim()) setChargeValidationError(null);
                                setAdditionalCharges((prev) =>
                                  prev.map((c) =>
                                    c.id === charge.id ? { ...c, name: val } : c
                                  )
                                );
                              }}
                              placeholder="Enter charge"
                              className="h-8 text-xs flex-1 min-w-[140px]"
                            />
                            <div className="flex items-center w-24 shrink-0">
                              <span className="h-8 px-2 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-muted-foreground">
                                ₹
                              </span>
                              <Input
                                type="number"
                                min="0"
                                step="0.01"
                                value={charge.amount}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setAdditionalCharges((prev) =>
                                    prev.map((c) =>
                                      c.id === charge.id ? { ...c, amount: val } : c
                                    )
                                  );
                                }}
                                className="h-8 rounded-l-none text-xs font-mono"
                              />
                            </div>
                            <Select
                              value={charge.taxRate}
                              onValueChange={(val) =>
                                setAdditionalCharges((prev) =>
                                  prev.map((c) =>
                                    c.id === charge.id ? { ...c, taxRate: val } : c
                                  )
                                )
                              }
                            >
                              <SelectTrigger className="h-8 flex-1 min-w-[130px] sm:flex-none sm:w-[142px] text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">No Tax Applicable</SelectItem>
                                <SelectItem value="0">GST @ 0%</SelectItem>
                                <SelectItem value="5">GST @ 5%</SelectItem>
                                <SelectItem value="12">GST @ 12%</SelectItem>
                                <SelectItem value="18">GST @ 18%</SelectItem>
                                <SelectItem value="28">GST @ 28%</SelectItem>
                              </SelectContent>
                            </Select>
                            <button
                              type="button"
                              aria-label="Remove additional charge"
                              onClick={() => {
                                setChargeValidationError(null);
                                setAdditionalCharges((prev) =>
                                  prev.filter((c) => c.id !== charge.id)
                                );
                              }}
                              className="text-muted-foreground hover:text-foreground shrink-0"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          </div>
                        ))}

                        {chargeValidationError && (
                          <p className="text-[11px] font-medium text-destructive">
                            {chargeValidationError}
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const hasEmptyChargeName = additionalCharges.some(
                              (c) => !c.name.trim()
                            );
                            if (hasEmptyChargeName) {
                              const msg =
                                "Please name the current additional charge before adding another";
                              setChargeValidationError(msg);
                              toast.error(msg);
                              return;
                            }
                            setChargeValidationError(null);
                            setAdditionalCharges((prev) => [
                              ...prev,
                              {
                                id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                name: "",
                                amount: "0",
                                taxRate: "none",
                              },
                            ]);
                          }}
                          className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                        >
                          <PlusCircle className="w-4 h-4" />
                          Add Another Charge
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="font-medium">Taxable Amount</span>
                      <span className="font-mono font-semibold">
                        {formatINR(invoiceCalc.totals.taxableTotal + additionalChargesSummary.base)}
                      </span>
                    </div>
                    {showDiscount ? (
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <Select
                          value={discountTiming}
                          onValueChange={(val) =>
                            setDiscountTiming(val as "before_tax" | "after_tax")
                          }
                        >
                          <SelectTrigger className="h-8 w-full sm:w-auto sm:flex-1 sm:min-w-0 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="before_tax">Before Tax</SelectItem>
                            <SelectItem value="after_tax">After Tax</SelectItem>
                          </SelectContent>
                        </Select>

                        <div className="flex items-center flex-1 min-w-[84px] sm:flex-none sm:w-24 sm:shrink-0">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={discountPercentInput}
                            onChange={(e) => {
                              const pctStr = e.target.value;
                              const pct = Math.max(0, Number(pctStr) || 0);
                              setDiscountMode("percent");
                              setDiscountPercentInput(pctStr);
                              setDiscountAmountInput(
                                discountBaseAmount > 0
                                  ? String(Number(((discountBaseAmount * pct) / 100).toFixed(2)))
                                  : "0"
                              );
                            }}
                            className="h-8 rounded-r-none text-xs font-mono"
                          />
                          <span className="h-8 px-2 rounded-r-md border border-l-0 border-input bg-muted/40 flex items-center text-muted-foreground">
                            %
                          </span>
                        </div>

                        <div className="flex items-center flex-1 min-w-[96px] sm:flex-none sm:w-28 sm:shrink-0">
                          <span className="h-8 px-2 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-muted-foreground">
                            ₹
                          </span>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={discountAmountInput}
                            onChange={(e) => {
                              const amtStr = e.target.value;
                              const amt = Math.max(0, Number(amtStr) || 0);
                              setDiscountMode("flat");
                              setDiscountAmountInput(amtStr);
                              setDiscountPercentInput(
                                discountBaseAmount > 0
                                  ? String(Number(((amt / discountBaseAmount) * 100).toFixed(2)))
                                  : "0"
                              );
                            }}
                            className="h-8 rounded-l-none text-xs font-mono"
                          />
                        </div>

                        <button
                          type="button"
                          aria-label="Remove discount"
                          onClick={() => {
                            setShowDiscount(false);
                            setDiscountMode("flat");
                            setDiscountPercentInput("0");
                            setDiscountAmountInput("0");
                          }}
                          className="text-muted-foreground hover:text-foreground shrink-0"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowDiscount(true)}
                        className="text-primary font-semibold flex items-center gap-1.5 hover:underline"
                      >
                        <Percent className="w-4 h-4" />
                        Add Discount
                      </button>
                    )}
                  </div>

                  <div className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 min-h-[32px]">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={autoRoundOff}
                          onCheckedChange={(checked) => setAutoRoundOff(Boolean(checked))}
                        />
                        <span>Auto Round Off</span>
                      </label>
                      {!autoRoundOff ? (
                        <div className="flex items-center w-full sm:w-48">
                          <Select
                            value={roundOffSign}
                            onValueChange={(v) => setRoundOffSign(v as "add" | "reduce")}
                          >
                            <SelectTrigger className="h-8 w-24 rounded-r-none border-r-0 bg-muted/40 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="add">+ Add</SelectItem>
                              <SelectItem value="reduce">- Reduce</SelectItem>
                            </SelectContent>
                          </Select>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={manualRoundOff}
                            onChange={(e) => setManualRoundOff(e.target.value)}
                            className="h-8 rounded-l-none text-xs font-mono flex-1 min-w-0"
                          />
                        </div>
                      ) : invoiceCalc.totals.roundOff !== 0 ? (
                        <span className="text-xs font-mono text-muted-foreground">
                          {invoiceCalc.totals.roundOff > 0 ? "+" : "-"}
                          {formatINR(Math.abs(invoiceCalc.totals.roundOff))}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
                      <span className="text-sm font-bold">Total Amount:</span>
                      <div className="flex items-center w-full sm:w-48">
                        <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-muted-foreground">
                          ₹
                        </span>
                        <Input
                          value={
                            invoiceCalc.totals.grandTotal > 0
                              ? String(invoiceCalc.totals.grandTotal)
                              : ""
                          }
                          placeholder="Enter payment amount"
                          className="h-9 rounded-l-none text-xs font-mono font-semibold"
                          readOnly
                        />
                      </div>
                    </div>
                  </div>

                  {modeConfig.hasPaymentSection && (
                    <div className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {isPurchase ? "Total Amount Paid" : "Total Amount Received"}
                        </span>
                        <span className="font-mono font-semibold">
                          {formatINR(effectivePaidAmount)}
                        </span>
                      </div>

                      <div className="flex items-center">
                        <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-muted-foreground">
                          ₹
                        </span>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={
                            !hasSplitPayments && markFullyPaid
                              ? String(invoiceCalc.totals.grandTotal)
                              : amountReceived
                          }
                          disabled={!hasSplitPayments && markFullyPaid}
                          onChange={(e) => setAmountReceived(e.target.value)}
                          className="h-9 rounded-none text-xs font-mono"
                        />
                        <Select value={paymentMode} onValueChange={setPaymentMode}>
                          <SelectTrigger className="h-9 w-24 sm:w-32 rounded-l-none border-l-0 text-xs shrink-0">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PAYMENT_MODES.map((mode) => (
                              <SelectItem key={mode} value={mode}>
                                {mode}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {splitPayments.map((split) => (
                        <div key={split.id} className="flex items-center gap-2">
                          <div className="flex items-center flex-1 min-w-0">
                            <span className="h-9 px-2.5 rounded-l-md border border-r-0 border-input bg-muted/40 flex items-center text-muted-foreground">
                              ₹
                            </span>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={split.amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSplitPayments((prev) =>
                                  prev.map((row) =>
                                    row.id === split.id ? { ...row, amount: val } : row
                                  )
                                );
                              }}
                              className="h-9 rounded-none text-xs font-mono"
                            />
                            <Select
                              value={split.mode}
                              onValueChange={(mode) =>
                                setSplitPayments((prev) =>
                                  prev.map((row) =>
                                    row.id === split.id ? { ...row, mode } : row
                                  )
                                )
                              }
                            >
                              <SelectTrigger className="h-9 w-24 sm:w-32 rounded-l-none border-l-0 text-xs shrink-0">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {PAYMENT_MODES.map((mode) => (
                                  <SelectItem key={mode} value={mode}>
                                    {mode}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <button
                            type="button"
                            aria-label="Remove split payment"
                            onClick={() =>
                              setSplitPayments((prev) =>
                                prev.filter((row) => row.id !== split.id)
                              )
                            }
                            className="text-muted-foreground hover:text-foreground shrink-0"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        </div>
                      ))}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          className={cn(
                            "flex items-center gap-2",
                            hasSplitPayments
                              ? "text-muted-foreground cursor-not-allowed opacity-70"
                              : "cursor-pointer"
                          )}
                        >
                          <Checkbox
                            checked={!hasSplitPayments && markFullyPaid}
                            disabled={hasSplitPayments}
                            onCheckedChange={(checked) => setMarkFullyPaid(Boolean(checked))}
                          />
                          <span>Mark as fully paid</span>
                        </label>
                        {!isPurchase && (
                          <button
                            type="button"
                            onClick={() => {
                              setMarkFullyPaid(false);
                              setSplitPayments((prev) => [
                                ...prev,
                                {
                                  id: `split-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                  amount: "0",
                                  mode: "Cash",
                                },
                              ]);
                            }}
                            className="text-primary font-semibold hover:underline"
                          >
                            + Split Payment
                          </button>
                        )}
                      </div>

                      {isPurchase && (
                        <label className="flex items-start gap-2 pt-2 border-t border-border/60 cursor-pointer text-[11px] text-muted-foreground">
                          <Checkbox
                            checked={requireInwardRequest}
                            onCheckedChange={(checked) =>
                              setRequireInwardRequest(Boolean(checked))
                            }
                            className="mt-0.5"
                          />
                          <span>
                            <strong className="text-foreground">
                              Create Inward Request for QC Approval
                            </strong>{" "}
                            (recommended for components &amp; raw materials before updating warehouse stock)
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  <div className="p-4 flex items-center justify-between text-emerald-600 font-semibold">
                    <span>Balance Amount</span>
                    <span className="font-mono">{formatINR(balanceAmount)}</span>
                  </div>

                  <div className="p-4 flex justify-end">
                    {savedSignature?.dataUrl ? (
                      <div className="w-52 rounded-lg border border-border bg-muted/20 p-2.5 space-y-2 text-center">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground font-medium">Signature</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSignatureOpen(true)}
                              className="text-primary font-medium hover:underline"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              aria-label="Remove signature"
                              onClick={() => saveInvoiceSignature.mutate({ dataUrl: null })}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="h-16 bg-white rounded border border-border/60 flex items-center justify-center p-1">
                          <img
                            src={savedSignature.dataUrl}
                            alt="Authorised Signature"
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <p className="text-[11px] font-medium text-muted-foreground">
                          Authorised Signatory
                        </p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSignatureOpen(true)}
                        className="w-44 h-16 rounded-lg border border-dashed border-primary/50 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors flex items-center justify-center gap-1"
                      >
                        + Add Signature
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Floating Help Button */}
      <button
        type="button"
        title="Keyboard Shortcuts & Help"
        onClick={() => setShortcutsOpen(true)}
        className="fixed bottom-4 right-4 z-20 w-9 h-9 rounded-full bg-slate-800 text-white shadow-lg flex items-center justify-center hover:bg-slate-700 transition-colors"
      >
        <HelpCircle className="w-4 h-4" />
      </button>

      {/* Quick Settings Modal */}
      <QuickSettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialTab={settingsTab}
        settings={quickSettings}
        onSave={handleSaveQuickSettings}
        saving={updateQuickSettings.isPending}
      />

      {/* Create / Edit Party Modal */}
      <CreateNewPartyModal
        open={createPartyOpen}
        onOpenChange={(next) => {
          setCreatePartyOpen(next);
          if (!next) setEditingParty(null);
        }}
        orgId={orgId}
        defaultPartyType={isPurchase ? "supplier" : "customer"}
        partyToEdit={editingParty}
        initialTab={partyModalInitialTab}
        defaultShippingName={editingParty?.name || "Business Name"}
        initialShippingAddresses={
          editingParty ? partyShippingMap[editingParty.id]?.addresses : undefined
        }
        initialSelectedShippingId={
          editingParty ? partyShippingMap[editingParty.id]?.selectedId : null
        }
        customFieldDefs={quickSettings.partyDetails.customFields}
        onOpenPartySettings={() => {
          setPartySettingsOpen(true);
        }}
        onCreated={(created, extras) => {
          setParties((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
          handleSelectInvoiceParty(created);
          setEditingParty(null);
          if (extras?.customValues) {
            setPartyCustomValues(extras.customValues);
          }
          if (extras?.shippingAddresses) {
            setPartyShippingMap((prev) => ({
              ...prev,
              [created.id]: {
                addresses: extras.shippingAddresses || [],
                selectedId: extras.selectedShippingAddress?.id || null,
              },
            }));
          }
          if (orgId && !isPurchase && created.custom_inventory_enabled) {
            partyPricesService
              .listForOrg(orgId)
              .then((rows) => {
                const latestMatrix = partyPricesService.buildPartyPriceMatrix(rows);
                setPartyPricesMatrix(latestMatrix);
                handleSelectInvoiceParty(created, latestMatrix);
              })
              .catch(() => {});
          }
        }}
      />

      {/* Party Settings Modal */}
      <PartySettingsModal
        open={partySettingsOpen}
        onOpenChange={setPartySettingsOpen}
        initialTab="custom_fields"
        businessName={org?.name || "Himgiri Biller"}
        settings={quickSettings}
        onSave={handleSaveQuickSettings}
        saving={updateQuickSettings.isPending}
      />

      {/* Add Items to Bill Modal */}
      <AddItemsToBillModal
        open={addItemsOpen}
        onOpenChange={setAddItemsOpen}
        initialMode={addItemsMode}
        priceMode={mode}
        orgId={orgId}
        products={products}
        onProductCreated={(created) =>
          setProducts((prev) => [created, ...prev.filter((p) => p.id !== created.id)])
        }
        showPurchasePrice={itemTableDetails.showPurchasePrice}
        restrictOutOfStock={!isPurchase && itemTableDetails.restrictOutOfStock}
        customerStepRate={effectiveCustomerStepRate}
        customerLitreRate={effectiveCustomerLitreRate}
        isHimgiriStore={litreRateEnabled}
        isStepRateEnabled={stepRateEnabled}
        isLitreRateEnabled={litreRateEnabled}
        usePartyCustomInventory={useSelectedPartyCustomInventory}
        partyProductPrices={selectedPartyCustomPrices}
        itemCustomFields={itemTableDetails.itemCustomFields || []}
        onOpenItemSettings={() => setItemSettingsOpen(true)}
        onAddToBill={handleAddBillItems}
      />

      {/* Item Settings Modal */}
      <ItemSettingsModal
        open={itemSettingsOpen}
        onOpenChange={setItemSettingsOpen}
        initialTab="custom_field"
        settings={quickSettings}
        onOpenInvoiceSettings={() => {
          setItemSettingsOpen(false);
          setAddItemsOpen(false);
          openQuickSettings("item_table");
        }}
        onSave={handleSaveQuickSettings}
        saving={updateQuickSettings.isPending}
      />

      {/* Keyboard Shortcuts Drawer */}
      <KeyboardShortcutsDrawer
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        context={shortcutContext}
      />

      {/* Add Bank Account Modal */}
      <AddBankAccountModal
        open={addBankOpen}
        onOpenChange={setAddBankOpen}
        orgId={orgId}
        selectedAccountId={selectedBankAccount?.id || null}
        onSelectAccount={setSelectedBankAccount}
      />

      {/* Select Payment QR Code Modal */}
      <SelectPaymentQrModal
        open={paymentQrOpen}
        onOpenChange={setPaymentQrOpen}
        orgId={orgId}
        orgName={org?.name}
        invoiceNo={invoiceNumber}
        totalAmount={invoiceCalc.totals.grandTotal}
        selectedQrAccountId={selectedQrAccount?.id || null}
        fallbackBankAccountId={selectedBankAccount?.id || null}
        onSaveQrAccount={setSelectedQrAccount}
        onOpenAddBankAccount={() => setAddBankOpen(true)}
      />

      {/* Signature Upload Modal */}
      <SignatureModal
        open={signatureOpen}
        onOpenChange={setSignatureOpen}
        orgId={orgId}
      />

      {/* Invoice Design Customizer Modal */}
      <CustomizeInvoiceModal
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        orgId={orgId}
        org={org}
        previewData={currentPreviewData}
      />

      {/* Saved Receipt Preview Modal */}
      <SavedReceiptPreviewModal
        open={Boolean(savedReceiptDoc)}
        onClose={() => {
          setSavedReceiptDoc(null);
          navigate(modeConfig.exitPath);
        }}
        document={savedReceiptDoc}
        mode={mode}
        org={org}
        party={selectedParty}
        shippingAddress={previewShippingAddress}
        previewLines={previewLines}
        additionalCharges={additionalCharges}
        additionalChargesBase={additionalChargesSummary.base}
        additionalChargesTax={additionalChargesSummary.tax}
        discountAmount={invoiceCalc.totals.overallDiscount}
        isInterState={isInterState}
        showDueDate={showDueDate}
        dueDate={dueDate}
        poNumber={poNumber}
        ewayBillNumber={ewayBillNumber}
        vehicleNumber={vehicleNumber}
        showNotes={showNotes}
        notes={notes}
        showTerms={showTerms}
        terms={terms}
        bankAccount={selectedBankAccount}
        qrCodeDataUrl={qrCodeDataUrl}
        qrVpa={selectedQrPayload.vpa}
        signatureDataUrl={savedSignature?.dataUrl || null}
        design={invoiceDesign}
      />
    </div>
  );
}
