import type { EwayBillStatus, EwayTransMode } from "@/types/ewayBill";

/**
 * Standard e-Way Bill numbers expand from 12 to 14 digits on Jan 1, 2027.
 * Both lengths are valid during the transition window.
 */
export const EWB_NUMBER_MAX_LENGTH = 14;
export const EWB_NUMBER_REGEX = /^(?:\d{12}|\d{14})$/;

/**
 * Consolidated e-Way Bill numbers expand from 10 to 11 digits on Jan 1, 2027.
 */
export const CEWB_NUMBER_MAX_LENGTH = 11;
export const CEWB_NUMBER_REGEX = /^(?:\d{10}|\d{11})$/;

export interface EwayTransModeMeta {
  value: EwayTransMode;
  label: string;
  docLabel: string;
  docPlaceholder: string;
  /** True when NIC requires Transport Document Number in UI & API/JSON payload. */
  requiresTransDoc: boolean;
  /** True when road Vehicle Number is expected to complete Part-B. */
  usesVehicleNo: boolean;
}

export const EWAY_TRANS_MODES: readonly EwayTransModeMeta[] = [
  {
    value: "1",
    label: "Road",
    docLabel: "LR / GR No.",
    docPlaceholder: "Optional LR / GR number",
    requiresTransDoc: false,
    usesVehicleNo: true,
  },
  {
    value: "2",
    label: "Rail",
    docLabel: "RR / Railway Receipt No.",
    docPlaceholder: "Railway receipt number",
    requiresTransDoc: false,
    usesVehicleNo: false,
  },
  {
    value: "3",
    label: "Air",
    docLabel: "AWB / Air Waybill No.",
    docPlaceholder: "Air waybill number",
    requiresTransDoc: false,
    usesVehicleNo: false,
  },
  {
    value: "4",
    label: "Ship",
    docLabel: "Bill of Lading No.",
    docPlaceholder: "Bill of lading / doc number",
    requiresTransDoc: false,
    usesVehicleNo: false,
  },
  {
    value: "5",
    label: "In Transit",
    docLabel: "Transit Doc No.",
    docPlaceholder: "Transit document number",
    requiresTransDoc: false,
    usesVehicleNo: false,
  },
  {
    value: "6",
    label: "Metro Rail",
    docLabel: "Metro Rail Doc / Receipt No.",
    docPlaceholder: "Mandatory Metro Rail doc no.",
    requiresTransDoc: true,
    usesVehicleNo: false,
  },
] as const;

const TRANS_MODE_MAP: Record<EwayTransMode, EwayTransModeMeta> = EWAY_TRANS_MODES.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<EwayTransMode, EwayTransModeMeta>
);

export function getTransModeMeta(mode?: string | null): EwayTransModeMeta {
  if (mode && mode in TRANS_MODE_MAP) {
    return TRANS_MODE_MAP[mode as EwayTransMode];
  }
  return TRANS_MODE_MAP["1"];
}

export function getTransModeLabel(mode?: string | null): string {
  return getTransModeMeta(mode).label;
}

export function isTransDocMandatory(mode?: string | null): boolean {
  return getTransModeMeta(mode).requiresTransDoc;
}

export function usesRoadVehicleNo(mode?: string | null): boolean {
  return getTransModeMeta(mode).usesVehicleNo;
}

export function sanitizeEwbNumberInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, EWB_NUMBER_MAX_LENGTH);
}

export function sanitizeConsolidatedEwbInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, CEWB_NUMBER_MAX_LENGTH);
}

export function isValidEwbNumber(value: string): boolean {
  return EWB_NUMBER_REGEX.test(value.trim());
}

export function isValidConsolidatedEwbNumber(value: string): boolean {
  return CEWB_NUMBER_REGEX.test(value.trim());
}

/**
 * Returns an error message when an optional EBN is non-empty but invalid,
 * or null when empty or valid (12 or 14 digits).
 */
export function validateOptionalEwbNumber(value?: string | null): string | null {
  const clean = (value || "").trim();
  if (!clean) return null;
  if (!isValidEwbNumber(clean)) {
    return "e-Way Bill Number must be 12 digits (legacy) or 14 digits (from Jan 1, 2027).";
  }
  return null;
}

/**
 * Returns an error message when an optional Consolidated EWB number is non-empty
 * but does not match 10 or 11 digits.
 */
export function validateOptionalConsolidatedEwbNumber(value?: string | null): string | null {
  const clean = (value || "").trim();
  if (!clean) return null;
  if (!isValidConsolidatedEwbNumber(clean)) {
    return "Consolidated e-Way Bill Number must be 10 digits (legacy) or 11 digits (from Jan 1, 2027).";
  }
  return null;
}

/**
 * Validates mode-specific Part-B / transport rules (e.g. Metro Rail Rule 138(2A)).
 * Returns an error string or null if valid.
 */
export function validateTransportForMode(params: {
  transMode?: string | null;
  transDocNo?: string | null;
  transDocDate?: string | null;
  contextLabel?: string;
}): string | null {
  const meta = getTransModeMeta(params.transMode);
  if (meta.requiresTransDoc) {
    const suffix = params.contextLabel ? ` (${params.contextLabel})` : "";
    if (!params.transDocNo?.trim()) {
      return `Transport Document Number is mandatory when ${meta.label} is selected under Rule 138(2A)${suffix}.`;
    }
    if (!params.transDocDate?.trim()) {
      return `Transport Document Date is mandatory when ${meta.label} is selected under Rule 138(2A)${suffix}.`;
    }
  }
  return null;
}

/**
 * Resolves Part-A vs Active status considering non-road transport modes.
 * For Road ("1"), Vehicle Number completes Part-B.
 * For Rail/Air/Ship/Metro Rail, Transport Document No. (or Vehicle No.) completes Part-B.
 */
export function resolveEwayBillStatus(params: {
  transMode: EwayTransMode;
  vehicleNo?: string | null;
  transDocNo?: string | null;
  currentStatus?: EwayBillStatus;
}): EwayBillStatus {
  if (params.currentStatus === "cancelled") return "cancelled";
  const hasVehicle = Boolean(params.vehicleNo?.trim());
  const hasTransDoc = Boolean(params.transDocNo?.trim());
  if (params.transMode === "1") {
    return hasVehicle ? "active" : "part_a_only";
  }
  return hasTransDoc || hasVehicle ? "active" : "part_a_only";
}
