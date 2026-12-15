import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import {
  STORE_METADATA,
  type BrandingSettingsValue,
  type ThemeSettingsValue,
  type WatermarkSettingsValue,
} from "@/config/brand";

const LOCAL_SETTINGS_PREFIX = "himgiri_biller_setting_";

function normalizeSettingValue<T>(raw: unknown, fallback: T): T {
  if (Array.isArray(fallback)) {
    if (Array.isArray(raw)) return raw as T;
    if (raw && typeof raw === "object") {
      // Recover arrays previously corrupted by object-spreading `{ ...[], ...array }`
      const recovered = Object.entries(raw as Record<string, unknown>)
        .filter(([k]) => /^\d+$/.test(k))
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([, v]) => v);
      return recovered as unknown as T;
    }
    return fallback;
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { ...fallback, ...(raw as Record<string, unknown>) } as T;
  }
  return fallback;
}

function readLocalSetting<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${LOCAL_SETTINGS_PREFIX}${key}`);
    return raw ? normalizeSettingValue(JSON.parse(raw), fallback) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalSetting<T>(key: string, value: T) {
  try {
    localStorage.setItem(`${LOCAL_SETTINGS_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

const DEFAULT_BRANDING: BrandingSettingsValue = {
  store_name: STORE_METADATA.appName,
  tagline: STORE_METADATA.motto,
};

const DEFAULT_THEME: ThemeSettingsValue = {
  color_scheme: "himgiri",
  radius: 0.5,
};

const DEFAULT_WATERMARK: WatermarkSettingsValue = {
  enabled: false,
  text: STORE_METADATA.name.toUpperCase(),
  opacity: 0.06,
};

async function fetchStoreSetting<T>(orgId: string | null | undefined, settingKey: string, fallback: T): Promise<T> {
  const localFallback = readLocalSetting<T>(settingKey, fallback);
  if (!isSupabaseConfigured || !orgId) return localFallback;

  try {
    const { data, error } = await supabase
      .from("store_settings")
      .select("setting_value")
      .eq("org_id", orgId)
      .eq("setting_key", settingKey)
      .maybeSingle();

    if (error || !data?.setting_value) return localFallback;
    const merged = normalizeSettingValue(data.setting_value, fallback);
    writeLocalSetting(settingKey, merged);
    return merged;
  } catch {
    return localFallback;
  }
}

async function upsertStoreSetting<T>(orgId: string | null | undefined, settingKey: string, value: T): Promise<T> {
  writeLocalSetting(settingKey, value);
  if (!isSupabaseConfigured || !orgId) return value;

  const { error } = await supabase
    .from("store_settings")
    .upsert(
      {
        org_id: orgId,
        setting_key: settingKey,
        setting_value: value as Record<string, unknown>,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,setting_key" }
    );

  if (error) {
    throw error;
  }
  return value;
}

export function useBrandingSettings(orgId?: string | null) {
  return useQuery({
    queryKey: ["store-setting", orgId || "local", "branding"],
    queryFn: () => fetchStoreSetting(orgId, "branding", DEFAULT_BRANDING),
    staleTime: 60_000,
  });
}

export function useUpdateBrandingSettings(orgId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: BrandingSettingsValue) => upsertStoreSetting(orgId, "branding", value),
    onSuccess: (data) => {
      qc.setQueryData(["store-setting", orgId || "local", "branding"], data);
      qc.invalidateQueries({ queryKey: ["store-setting"] });
    },
  });
}

export function useThemeSettings(orgId?: string | null) {
  return useQuery({
    queryKey: ["store-setting", orgId || "local", "theme"],
    queryFn: () => fetchStoreSetting(orgId, "theme", DEFAULT_THEME),
    staleTime: 60_000,
  });
}

export function useUpdateThemeSettings(orgId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: ThemeSettingsValue) => upsertStoreSetting(orgId, "theme", value),
    onSuccess: (data) => {
      qc.setQueryData(["store-setting", orgId || "local", "theme"], data);
      qc.invalidateQueries({ queryKey: ["store-setting"] });
    },
  });
}

export function useWatermarkSettings(orgId?: string | null) {
  return useQuery({
    queryKey: ["store-setting", orgId || "local", "watermark"],
    queryFn: () => fetchStoreSetting(orgId, "watermark", DEFAULT_WATERMARK),
    staleTime: 60_000,
  });
}

export interface InvoiceCustomFieldDef {
  id: string;
  name: string;
  enabled: boolean;
}

export interface PartyCustomFieldDef {
  id: string;
  name: string;
}

export type StockValueCalculationMode =
  | "purchase_with_tax"
  | "purchase_without_tax"
  | "sales_with_tax"
  | "sales_without_tax";

export interface ItemBasicSettingsValue {
  stockValueCalculation: StockValueCalculationMode;
  enableBatching: boolean;
  alertBeforeExpiry: boolean;
  expiryAlertDays: number;
  expiryAlertUnit: "30 Days" | "60 Days" | "90 Days";
  enableSerialNumber: boolean;
  serialFieldName: string;
  enableMrp: boolean;
  showDiscountOnMrpPreview: boolean;
  enableWholesalePrice: boolean;
  enablePartyWiseItemPrice: boolean;
}

export interface InvoiceQuickSettingsValue {
  invoiceDetails: {
    enablePrefixSequence: boolean;
    invoicePrefix: string;
    sequenceNumber: number;
    industryType: string;
    suggestedFields: {
      poNumber: boolean;
      ewayBillNumber: boolean;
      vehicleNumber: boolean;
    };
    customFields: InvoiceCustomFieldDef[];
  };
  partyDetails: {
    customFields: PartyCustomFieldDef[];
    smartGreetings?: {
      invoiceMilestonesEnabled: boolean;
      invoiceMilestoneTemplate: string;
      birthdayWishesEnabled: boolean;
      birthdayWishTemplate: string;
    };
  };
  itemTableDetails: {
    showPurchasePrice: boolean;
    showItemImage: boolean;
    showPriceHistory: boolean;
    restrictOutOfStock: boolean;
    fixedColumns: {
      hsn: boolean;
      discount: boolean;
      tax: boolean;
    };
    customColumns: InvoiceCustomFieldDef[];
    itemCustomFields?: PartyCustomFieldDef[];
    itemBasicSettings?: ItemBasicSettingsValue;
  };
}

export const DEFAULT_INVOICE_QUICK_SETTINGS: InvoiceQuickSettingsValue = {
  invoiceDetails: {
    enablePrefixSequence: false,
    invoicePrefix: "",
    sequenceNumber: 1,
    industryType: "",
    suggestedFields: {
      poNumber: false,
      ewayBillNumber: false,
      vehicleNumber: true,
    },
    customFields: [],
  },
  partyDetails: {
    customFields: [],
    smartGreetings: {
      invoiceMilestonesEnabled: false,
      invoiceMilestoneTemplate:
        "Hey , {{MilestoneMessage}} with {{YourBusinessName}} — thank you, {{PartyName}}! 🎉 {ViewInvoiceLink}",
      birthdayWishesEnabled: false,
      birthdayWishTemplate:
        "Happy Birthday, {{Party Name}}! 🎂 Wishing you success & smiles.",
    },
  },
  itemTableDetails: {
    showPurchasePrice: true,
    showItemImage: false,
    showPriceHistory: false,
    restrictOutOfStock: false,
    fixedColumns: {
      hsn: true,
      discount: true,
      tax: true,
    },
    customColumns: [],
    itemCustomFields: [],
    itemBasicSettings: {
      stockValueCalculation: "purchase_with_tax",
      enableBatching: false,
      alertBeforeExpiry: true,
      expiryAlertDays: 30,
      expiryAlertUnit: "30 Days",
      enableSerialNumber: false,
      serialFieldName: "IMEI/Serial No",
      enableMrp: false,
      showDiscountOnMrpPreview: true,
      enableWholesalePrice: false,
      enablePartyWiseItemPrice: false,
    },
  },
};

export function useUpdateWatermarkSettings(orgId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: WatermarkSettingsValue) => upsertStoreSetting(orgId, "watermark", value),
    onSuccess: (data) => {
      qc.setQueryData(["store-setting", orgId || "local", "watermark"], data);
      qc.invalidateQueries({ queryKey: ["store-setting"] });
    },
  });
}

export function useInvoiceQuickSettings(orgId?: string | null) {
  return useQuery({
    queryKey: ["store-setting", orgId || "local", "invoice_quick_settings"],
    queryFn: async () => {
      const raw = await fetchStoreSetting(
        orgId,
        "invoice_quick_settings",
        DEFAULT_INVOICE_QUICK_SETTINGS
      );
      return {
        invoiceDetails: {
          ...DEFAULT_INVOICE_QUICK_SETTINGS.invoiceDetails,
          ...raw.invoiceDetails,
          suggestedFields: {
            ...DEFAULT_INVOICE_QUICK_SETTINGS.invoiceDetails.suggestedFields,
            ...(raw.invoiceDetails?.suggestedFields || {}),
          },
          customFields: Array.isArray(raw.invoiceDetails?.customFields)
            ? raw.invoiceDetails.customFields
            : [],
        },
        partyDetails: {
          ...DEFAULT_INVOICE_QUICK_SETTINGS.partyDetails,
          ...raw.partyDetails,
          customFields: Array.isArray(raw.partyDetails?.customFields)
            ? raw.partyDetails.customFields
            : [],
          smartGreetings: {
            ...DEFAULT_INVOICE_QUICK_SETTINGS.partyDetails.smartGreetings!,
            ...(raw.partyDetails?.smartGreetings || {}),
          },
        },
        itemTableDetails: {
          ...DEFAULT_INVOICE_QUICK_SETTINGS.itemTableDetails,
          ...raw.itemTableDetails,
          fixedColumns: {
            ...DEFAULT_INVOICE_QUICK_SETTINGS.itemTableDetails.fixedColumns,
            ...(raw.itemTableDetails?.fixedColumns || {}),
          },
          customColumns: Array.isArray(raw.itemTableDetails?.customColumns)
            ? raw.itemTableDetails.customColumns
            : [],
          itemCustomFields: Array.isArray(raw.itemTableDetails?.itemCustomFields)
            ? raw.itemTableDetails.itemCustomFields
            : [],
          itemBasicSettings: {
            ...DEFAULT_INVOICE_QUICK_SETTINGS.itemTableDetails.itemBasicSettings!,
            ...(raw.itemTableDetails?.itemBasicSettings || {}),
          },
        },
      };
    },
    staleTime: 60_000,
  });
}

export function useUpdateInvoiceQuickSettings(orgId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: InvoiceQuickSettingsValue) =>
      upsertStoreSetting(orgId, "invoice_quick_settings", value),
    onSuccess: (data) => {
      qc.setQueryData(["store-setting", orgId || "local", "invoice_quick_settings"], data);
      qc.invalidateQueries({ queryKey: ["store-setting"] });
    },
  });
}

export interface BankAccountRecord {
  id: string;
  accountName: string;
  openingBalance: string;
  asOfDate: string;
  hasBankDetails: boolean;
  accountNumber?: string;
  ifscCode?: string;
  bankName?: string;
  branchName?: string;
  accountHolderName?: string;
  upiId?: string;
}

export function useBankAccounts(orgId?: string | null) {
  return useQuery({
    queryKey: ["store-setting", orgId || "local", "bank_accounts"],
    queryFn: () => fetchStoreSetting<BankAccountRecord[]>(orgId, "bank_accounts", []),
    select: (data) => normalizeSettingValue(data, [] as BankAccountRecord[]),
  });
}

export function useSaveBankAccounts(orgId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (accounts: BankAccountRecord[]) =>
      upsertStoreSetting(orgId, "bank_accounts", accounts),
    onSuccess: (data) => {
      qc.setQueryData(["store-setting", orgId || "local", "bank_accounts"], data);
      qc.invalidateQueries({ queryKey: ["store-setting"] });
    },
  });
}

export interface InvoiceSignatureValue {
  dataUrl: string | null;
  fileName?: string;
}

export function useInvoiceSignature(orgId?: string | null) {
  return useQuery({
    queryKey: ["store-setting", orgId || "local", "invoice_signature"],
    queryFn: () =>
      fetchStoreSetting<InvoiceSignatureValue>(orgId, "invoice_signature", {
        dataUrl: null,
      }),
  });
}

export function useSaveInvoiceSignature(orgId?: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: InvoiceSignatureValue) =>
      upsertStoreSetting(orgId, "invoice_signature", value),
    onSuccess: (data) => {
      qc.setQueryData(["store-setting", orgId || "local", "invoice_signature"], data);
      qc.invalidateQueries({ queryKey: ["store-setting"] });
    },
  });
}
