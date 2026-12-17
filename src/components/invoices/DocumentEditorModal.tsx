import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useOrganization } from "@/hooks/useOrganization";
import { resolveStorePricingFeatures } from "@/config/brand";
import { useAuth } from "@/contexts/AuthContext";
import { productsService, resolveProductItemKind, type ProductRecord } from "@/services/productsService";
import { partiesService, type PartyRecord } from "@/services/partiesService";
import { partyPricesService } from "@/services/partyPricesService";
import { documentsService } from "@/services/documentsService";
import { networkInvoicingService } from "@/services/networkInvoicingService";
import { calculateInvoiceBreakdown, isInterStateSupply } from "@/utils/invoiceCalculations";
import { inferLadderHsn } from "@/utils/bundlePricing";
import {
  getAggregateVolumeTierForLines,
  isTankProductOrLine,
  recalculateLinesForCustomerStepRate,
  resolveLadderUnitRate,
  resolveStepsCount,
  resolveTankLitres,
  resolveTankUnitRate,
} from "@/utils/stepPricing";
import type { BusinessDocument, DocumentLineItem, DocumentType } from "@/types/documents";
import type { EwayTransMode } from "@/types/ewayBill";
import type { ConnectedOrgInfo } from "@/types/networkInvoicing";
import {
  EWAY_TRANS_MODES,
  EWB_NUMBER_MAX_LENGTH,
  getTransModeMeta,
  isTransDocMandatory,
  sanitizeEwbNumberInput,
  usesRoadVehicleNo,
  validateOptionalEwbNumber,
  validateTransportForMode,
} from "@/utils/ewayBillValidation";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Droplets, Layers, Loader2, Plus, Radio, Trash2, Truck } from "lucide-react";

interface DocumentEditorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultDocType?: DocumentType;
  initialDocument?: BusinessDocument | null;
  onSaved?: (doc: BusinessDocument) => void;
}

interface DraftLine {
  productId?: string;
  productName: string;
  barcode?: string;
  sku?: string;
  hsn: string;
  steps?: number | null;
  stepRate?: number | null;
  litres?: number | null;
  litreRate?: number | null;
  pricingMode?: "manual" | "step_rate" | "litre_rate" | "party_price";
  quantity: number;
  unit: string;
  rate: number;
  taxRate: number;
  discountPercent: number;
}

export function DocumentEditorModal({
  open,
  onOpenChange,
  defaultDocType = "sales_invoice",
  initialDocument = null,
  onSaved,
}: DocumentEditorModalProps) {
  const isEditing = Boolean(initialDocument);
  const { org, orgId, isPrimarySeller, isStepRateEnabled, isLitreRateEnabled } = useOrganization();
  const { isStepRateEnabled: stepRateEnabled, isLitreRateEnabled: litreRateEnabled } =
    resolveStorePricingFeatures({
      org,
      isPrimarySeller,
      isStepRateEnabled,
      isLitreRateEnabled,
    });
  const { user } = useAuth();

  const [docType, setDocType] = useState<DocumentType>(defaultDocType);
  const [taxMode, setTaxMode] = useState<"exclusive" | "inclusive">("exclusive");
  const [partyId, setPartyId] = useState<string>("");
  const [partyName, setPartyName] = useState("");
  const [partyPhone, setPartyPhone] = useState("");
  const [partyEmail, setPartyEmail] = useState("");
  const [partyGstin, setPartyGstin] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState(
    org?.state_code && org?.state ? `${org.state_code}-${org.state}` : ""
  );
  const [paymentMethod, setPaymentMethod] = useState("Credit");
  const [paidAmount, setPaidAmount] = useState(0);
  const [notes, setNotes] = useState("");
  const [showTransport, setShowTransport] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [transMode, setTransMode] = useState<EwayTransMode>("1");
  const [distanceKm, setDistanceKm] = useState<number>(100);
  const [toPincode, setToPincode] = useState("");
  const [transporterName, setTransporterName] = useState("");
  const [transporterId, setTransporterId] = useState("");
  const [lrNumber, setLrNumber] = useState("");
  const [dispatchDate, setDispatchDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [ewayBillNo, setEwayBillNo] = useState("");
  const [sendToNetwork, setSendToNetwork] = useState(true);
  const [matchedOrg, setMatchedOrg] = useState<ConnectedOrgInfo | null>(null);
  const [customerStepRate, setCustomerStepRate] = useState<number>(0);
  const [customerLitreRate, setCustomerLitreRate] = useState<number>(0);
  const [applyVolumeTiers, setApplyVolumeTiers] = useState<boolean>(true);
  const [saving, setSaving] = useState(false);

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [parties, setParties] = useState<PartyRecord[]>([]);
  const [partyPricesMatrix, setPartyPricesMatrix] = useState<Record<string, Record<string, number>>>({});
  const [lines, setLines] = useState<DraftLine[]>([
    { productName: "", hsn: "", quantity: 1, unit: "PCS", rate: 0, taxRate: 18, discountPercent: 0 },
  ]);

  useEffect(() => {
    if (!open) return;
    if (initialDocument) {
      setDocType(initialDocument.docType);
      setTaxMode(initialDocument.defaultTaxType || "exclusive");
      setPartyId(initialDocument.partyId || "");
      setPartyName(initialDocument.partyName || "");
      setPartyPhone(initialDocument.partyPhone || "");
      setPartyEmail(initialDocument.partyEmail || "");
      setPartyGstin(initialDocument.partyGstin || "");
      setPartyAddress(initialDocument.partyAddress || "");
      setPlaceOfSupply(
        initialDocument.placeOfSupply ||
          (org?.state_code && org?.state ? `${org.state_code}-${org.state}` : "")
      );
      setPaymentMethod(initialDocument.paymentMethod || "Credit");
      setPaidAmount(Number(initialDocument.paidAmount || 0));
      setNotes(initialDocument.notes || "");
      const td = initialDocument.transportDetails;
      setShowTransport(Boolean(td && (td.vehicleNumber || td.transporterName || td.lrNumber || td.ewayBillNo)));
      setVehicleNumber(td?.vehicleNumber || "");
      setTransMode(td?.transMode || "1");
      setDistanceKm(Number(td?.distanceKm || 100));
      setToPincode(td?.toPincode || initialDocument.billingPincode || "");
      setTransporterName(td?.transporterName || "");
      setTransporterId(td?.transporterId || "");
      setLrNumber(td?.lrNumber || "");
      setDispatchDate(td?.dispatchDate || initialDocument.docDate || new Date().toISOString().split("T")[0]);
      setEwayBillNo(td?.ewayBillNo || "");
      setLines(
        initialDocument.items.length > 0
          ? initialDocument.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              barcode: it.barcode,
              sku: it.sku,
              hsn: it.hsn || "",
              steps: it.steps ?? null,
              stepRate: it.stepRate ?? null,
              litres: it.litres ?? null,
              litreRate: it.litreRate ?? null,
              pricingMode: it.pricingMode || "manual",
              quantity: it.quantity,
              unit: it.unit || "PCS",
              rate: it.rate,
              taxRate: it.taxRate ?? 18,
              discountPercent: it.discountPercent || 0,
            }))
          : [{ productName: "", hsn: "", quantity: 1, unit: "PCS", rate: 0, taxRate: 18, discountPercent: 0 }]
      );
      const initStepRate = stepRateEnabled
        ? Number(initialDocument.items.find((it) => Number(it.stepRate || 0) > 0)?.stepRate || 0)
        : 0;
      const initLitreRate = litreRateEnabled
        ? Number(
            initialDocument.items.find((it) => Number(it.litreRate || 0) > 0)?.litreRate || 0
          )
        : 0;
      setCustomerStepRate(initStepRate);
      setCustomerLitreRate(initLitreRate);
      return;
    }

    setDocType(defaultDocType);
    setTaxMode("exclusive");
    setPartyId("");
    setPartyName("");
    setPartyPhone("");
    setPartyEmail("");
    setPartyGstin("");
    setPartyAddress("");
    setPlaceOfSupply(org?.state_code && org?.state ? `${org.state_code}-${org.state}` : "");
    setPaymentMethod("Credit");
    setPaidAmount(0);
    setNotes("");
    setShowTransport(false);
    setVehicleNumber("");
    setTransMode("1");
    setDistanceKm(100);
    setToPincode("");
    setTransporterName("");
    setTransporterId("");
    setLrNumber("");
    setDispatchDate(new Date().toISOString().split("T")[0]);
    setEwayBillNo("");
    setCustomerStepRate(0);
    setCustomerLitreRate(0);
    setLines([{ productName: "", hsn: "", quantity: 1, unit: "PCS", rate: 0, taxRate: 18, discountPercent: 0 }]);
  }, [
    open,
    initialDocument,
    defaultDocType,
    org?.state_code,
    org?.state,
    stepRateEnabled,
    litreRateEnabled,
  ]);

  useEffect(() => {
    if (!open || !orgId) return;
    productsService.list(orgId).then(setProducts).catch(() => {});
    const isPurchase = docType.startsWith("purchase");
    (isPurchase ? partiesService.listSuppliers(orgId) : partiesService.listCustomers(orgId))
      .then(setParties)
      .catch(() => {});
    if (!isPurchase) {
      partyPricesService
        .listForOrg(orgId)
        .then((rows) => setPartyPricesMatrix(partyPricesService.buildPartyPriceMatrix(rows)))
        .catch(() => {});
    }
  }, [open, orgId, docType]);

  // Live B2B Network Partner discovery by GSTIN / Phone / Name
  useEffect(() => {
    if (!open || !orgId || docType !== "sales_invoice") {
      setMatchedOrg(null);
      return;
    }
    const timer = setTimeout(async () => {
      if (!partyGstin && !partyPhone && partyName.trim().length < 3) {
        setMatchedOrg(null);
        return;
      }
      const match = await networkInvoicingService.findConnectedOrganization({
        gstin: partyGstin,
        phone: partyPhone,
        name: partyName,
        excludeOrgId: orgId,
      });
      setMatchedOrg(match);
    }, 350);
    return () => clearTimeout(timer);
  }, [open, orgId, docType, partyGstin, partyPhone, partyName]);

  const isInterState = isInterStateSupply(org?.state_code, partyGstin || placeOfSupply);

  const calc = useMemo(
    () =>
      calculateInvoiceBreakdown({
        items: lines.map((l) => ({
          quantity: l.quantity,
          rate: l.rate,
          discountPercent: l.discountPercent,
          discountAmount: 0,
          taxRate: l.taxRate,
          taxType: taxMode,
        })),
        defaultTaxType: taxMode,
        overallDiscountType: "flat",
        overallDiscountValue: 0,
        autoRoundOff: true,
        manualRoundOff: 0,
        isInterState,
      }),
    [lines, taxMode, isInterState]
  );

  const isPurchaseDoc = docType.startsWith("purchase");
  const { totalLadderUnits, tier: activeVolumeTier } = useMemo(
    () => getAggregateVolumeTierForLines(lines),
    [lines]
  );

  const handleSelectParty = (id: string) => {
    setPartyId(id);
    const p = parties.find((x) => x.id === id);
    if (p) {
      setPartyName(p.name);
      setPartyPhone(p.phone);
      setPartyEmail(p.email);
      setPartyGstin(p.gstin);
      setPartyAddress(p.address);
      if (p.pincode) setToPincode(p.pincode);
      if (p.state_code) setPlaceOfSupply(`${p.state_code}-${p.state || "State"}`);

      if (!isPurchaseDoc) {
        const nextRate = stepRateEnabled ? Math.max(0, Number(p.step_rate || 0)) : 0;
        const nextLitreRate = litreRateEnabled ? Math.max(0, Number(p.litre_rate || 0)) : 0;
        const nextTiers = stepRateEnabled && p.apply_volume_tier_discount !== false;
        const nextCustomInv = Boolean(p.custom_inventory_enabled);
        const nextPartyPrices = nextCustomInv ? (partyPricesMatrix[p.id] || {}) : {};
        setCustomerStepRate(nextRate);
        setCustomerLitreRate(nextLitreRate);
        setApplyVolumeTiers(nextTiers);
        setLines((prev) =>
          recalculateLinesForCustomerStepRate({
            lines: prev,
            products,
            customerStepRate: nextRate,
            customerLitreRate: nextLitreRate,
            applyVolumeTiers: nextTiers,
            isPurchase: false,
            isHimgiriStore: litreRateEnabled,
            isStepRateEnabled: stepRateEnabled,
            isLitreRateEnabled: litreRateEnabled,
            usePartyCustomPrices: nextCustomInv,
            partyProductPrices: nextPartyPrices,
          }).lines
        );
      }
    }
  };

  const activePartyRecord = parties.find((x) => x.id === partyId);
  const useActivePartyCustomPrices = Boolean(
    !isPurchaseDoc && activePartyRecord?.custom_inventory_enabled
  );
  const activePartyCustomPrices =
    useActivePartyCustomPrices && partyId ? (partyPricesMatrix[partyId] || {}) : {};

  const handleStepRateOverride = (nextRateValue: number) => {
    if (!stepRateEnabled) return;
    const safeRate = Math.max(0, Number.isFinite(nextRateValue) ? nextRateValue : 0);
    setCustomerStepRate(safeRate);
    setLines((prev) =>
      recalculateLinesForCustomerStepRate({
        lines: prev,
        products,
        customerStepRate: safeRate,
        customerLitreRate,
        applyVolumeTiers,
        isPurchase: isPurchaseDoc,
        isHimgiriStore: litreRateEnabled,
        isStepRateEnabled: stepRateEnabled,
        isLitreRateEnabled: litreRateEnabled,
        usePartyCustomPrices: useActivePartyCustomPrices,
        partyProductPrices: activePartyCustomPrices,
      }).lines
    );
  };

  const handleLitreRateOverride = (nextRateValue: number) => {
    if (!litreRateEnabled) return;
    const safeRate = Math.max(0, Number.isFinite(nextRateValue) ? nextRateValue : 0);
    setCustomerLitreRate(safeRate);
    setLines((prev) =>
      recalculateLinesForCustomerStepRate({
        lines: prev,
        products,
        customerStepRate,
        customerLitreRate: safeRate,
        applyVolumeTiers,
        isPurchase: isPurchaseDoc,
        isHimgiriStore: litreRateEnabled,
        isStepRateEnabled: stepRateEnabled,
        isLitreRateEnabled: litreRateEnabled,
        usePartyCustomPrices: useActivePartyCustomPrices,
        partyProductPrices: activePartyCustomPrices,
      }).lines
    );
  };

  const handleToggleVolumeTiers = (checked: boolean) => {
    setApplyVolumeTiers(checked);
    setLines((prev) =>
      recalculateLinesForCustomerStepRate({
        lines: prev,
        products,
        customerStepRate,
        customerLitreRate,
        applyVolumeTiers: checked,
        isPurchase: isPurchaseDoc,
        isHimgiriStore: litreRateEnabled,
        isStepRateEnabled: stepRateEnabled,
        isLitreRateEnabled: litreRateEnabled,
        usePartyCustomPrices: useActivePartyCustomPrices,
        partyProductPrices: activePartyCustomPrices,
      }).lines
    );
  };

  const handleSelectProduct = (idx: number, prodId: string) => {
    const prod = products.find((p) => p.id === prodId);
    if (!prod) return;
    const itemKind = resolveProductItemKind(prod);
    const isTank = isTankProductOrLine({
      productName: prod.name,
      category: prod.category,
      itemKind,
      litres: prod.litres,
    });
    const litres = isTank
      ? resolveTankLitres(prod.name, prod.litres, undefined, prod.category, itemKind)
      : null;
    const steps = isTank ? null : resolveStepsCount(prod.name, prod.steps);
    const hasCustomPartyPrice =
      useActivePartyCustomPrices &&
      Object.prototype.hasOwnProperty.call(activePartyCustomPrices, prod.id);
    const resolved = isPurchaseDoc
      ? { rate: prod.purchase_price, pricingMode: "manual" as const }
      : hasCustomPartyPrice
      ? {
          rate: Math.round(Number(activePartyCustomPrices[prod.id]) * 100) / 100,
          pricingMode: "party_price" as const,
        }
      : litreRateEnabled && isTank
      ? resolveTankUnitRate({
          litres,
          customerLitreRate,
          fallbackRate: prod.selling_price,
          isHimgiriStore: litreRateEnabled,
          isLitreRateEnabled: litreRateEnabled,
        })
      : resolveLadderUnitRate({
          steps,
          customerStepRate,
          fallbackRate: prod.selling_price,
          isStepRateEnabled: stepRateEnabled,
        });

    setLines((prev) => {
      const updated = prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              productId: prod.id,
              productName: prod.name,
              barcode: prod.barcode,
              sku: prod.sku,
              hsn: prod.hsn_code || inferLadderHsn(prod.name, prod.material),
              steps,
              stepRate: resolved.pricingMode === "step_rate" ? customerStepRate : null,
              litres,
              litreRate: resolved.pricingMode === "litre_rate" ? customerLitreRate : null,
              pricingMode: resolved.pricingMode,
              unit: prod.unit || "PCS",
              rate: resolved.rate,
              taxRate: prod.gst_rate ?? 18,
            }
          : l
      );

      if (
        !isPurchaseDoc &&
        (useActivePartyCustomPrices ||
          (stepRateEnabled && customerStepRate > 0) ||
          (litreRateEnabled && customerLitreRate > 0))
      ) {
        return recalculateLinesForCustomerStepRate({
          lines: updated,
          products,
          customerStepRate,
          customerLitreRate,
          applyVolumeTiers,
          isPurchase: false,
          isHimgiriStore: litreRateEnabled,
          isStepRateEnabled: stepRateEnabled,
          isLitreRateEnabled: litreRateEnabled,
          usePartyCustomPrices: useActivePartyCustomPrices,
          partyProductPrices: activePartyCustomPrices,
        }).lines;
      }
      return updated;
    });
  };

  const handleSave = async () => {
    if (!org || !orgId) return;
    if (!partyName.trim()) {
      toast.error("Please enter a party or buyer name.");
      return;
    }
    const validLines = lines.filter((l) => l.productName.trim() && l.quantity > 0);
    if (validLines.length === 0) {
      toast.error("Add at least one line item.");
      return;
    }

    const ebnErr = validateOptionalEwbNumber(ewayBillNo);
    if (ebnErr) {
      toast.error(ebnErr);
      return;
    }

    const effectiveDispatchDate = dispatchDate.trim() || new Date().toISOString().split("T")[0];
    if (showTransport || transMode !== "1" || lrNumber.trim()) {
      const modeErr = validateTransportForMode({
        transMode,
        transDocNo: lrNumber,
        transDocDate: effectiveDispatchDate,
      });
      if (modeErr) {
        toast.error(modeErr);
        return;
      }
    }

    setSaving(true);
    try {
      const docNumber = initialDocument
        ? initialDocument.documentNumber
        : await documentsService.nextNumber(orgId, docType);
      const nowIso = new Date().toISOString();
      const grand = calc.totals.grandTotal;
      const effectivePaid =
        paymentMethod === "Credit" ? Math.min(grand, Number(paidAmount || 0)) : grand;
      const balance = Math.max(0, Number((grand - effectivePaid).toFixed(2)));
      const status =
        balance <= 0 ? "paid" : effectivePaid > 0 ? "partial" : "unpaid";

      const items: DocumentLineItem[] = validLines.map((l, idx) => {
        const r = calc.recalculatedItems[idx];
        return {
          id: `item-${Date.now()}-${idx}`,
          productId: l.productId,
          productName: l.productName,
          barcode: l.barcode,
          sku: l.sku,
          hsn: l.hsn,
          steps: l.steps ?? null,
          stepRate: l.stepRate ?? null,
          litres: l.litres ?? null,
          litreRate: l.litreRate ?? null,
          pricingMode: l.pricingMode || "manual",
          quantity: l.quantity,
          unit: l.unit,
          rate: l.rate,
          taxType: taxMode,
          discountPercent: l.discountPercent,
          discountAmount: r?.discountAmount || 0,
          taxRate: l.taxRate,
          taxableAmount: r?.taxableAmount || 0,
          cgstAmount: r?.cgstAmount || 0,
          sgstAmount: r?.sgstAmount || 0,
          igstAmount: r?.igstAmount || 0,
          lineTotal: r?.lineTotal || 0,
        };
      });

      const docPayload = {
        organizationId: orgId,
        docType,
        defaultTaxType: taxMode,
        documentNumber: docNumber,
        partyId: partyId || undefined,
        partyType: (docType.startsWith("purchase") ? "supplier" : "customer") as
          | "supplier"
          | "customer",
        partyName: partyName.trim(),
        partyPhone: partyPhone.trim(),
        partyEmail: partyEmail.trim(),
        partyGstin: partyGstin.trim().toUpperCase(),
        partyAddress: partyAddress.trim(),
        billingAddress: partyAddress.trim(),
        billingPincode: toPincode.trim(),
        placeOfSupply,
        docDate: initialDocument?.docDate || nowIso.split("T")[0],
        dueDate: initialDocument?.dueDate || nowIso.split("T")[0],
        paymentTerms: paymentMethod === "Credit" ? "Net 15" : "Due on Receipt",
        paymentMethod,
        items,
        subtotal: calc.totals.rawSubtotal,
        discountTotal: calc.totals.totalDiscount,
        taxableTotal: calc.totals.taxableTotal,
        cgstTotal: calc.totals.cgstTotal,
        sgstTotal: calc.totals.sgstTotal,
        igstTotal: calc.totals.igstTotal,
        taxTotal: calc.totals.taxTotal,
        roundOff: calc.totals.roundOff,
        grandTotal: grand,
        paidAmount: effectivePaid,
        balanceDue: balance,
        status: status as "paid" | "partial" | "unpaid",
        notes,
        transportDetails:
          showTransport ||
          vehicleNumber ||
          transporterName ||
          lrNumber ||
          toPincode ||
          ewayBillNo ||
          transMode !== "1"
            ? {
                vehicleNumber: vehicleNumber.trim().toUpperCase() || undefined,
                transporterName: transporterName.trim() || undefined,
                transporterId: transporterId.trim().toUpperCase() || undefined,
                lrNumber: lrNumber.trim() || undefined,
                transMode,
                distanceKm: Number(distanceKm || 100),
                toPincode: toPincode.trim() || undefined,
                fromPincode: org?.pincode || undefined,
                dispatchDate: effectiveDispatchDate,
                ewayBillNo: ewayBillNo.trim() || undefined,
                vehicleType: "R" as const,
              }
            : undefined,
        created_at: initialDocument?.created_at || nowIso,
      };

      const saved = initialDocument
        ? await documentsService.updateDocument(
            orgId,
            initialDocument.id,
            docPayload,
            user?.id,
            { previousDocument: initialDocument, catalogProducts: products }
          )
        : await documentsService.saveDocument(docPayload, user?.id);

      if (
        !initialDocument &&
        docType === "sales_invoice" &&
        sendToNetwork &&
        (matchedOrg || partyPhone || partyGstin)
      ) {
        await networkInvoicingService.sendNetworkInvoice({
          senderOrg: org,
          senderUserId: user?.id,
          senderUserName: (user?.user_metadata?.full_name as string) || user?.email,
          document: saved,
          recipientOrg: matchedOrg,
        });
        toast.success(
          matchedOrg
            ? `Saved #${docNumber} & sent live to ${matchedOrg.name} on B2B Network!`
            : `Saved #${docNumber} & queued on B2B Network.`
        );
      } else {
        toast.success(
          initialDocument
            ? `Updated ${docNumber} successfully.`
            : `Saved ${docNumber} successfully.`
        );
      }

      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save document");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing
              ? `Edit GST Document #${initialDocument?.documentNumber}`
              : "Create GST Document"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>Document Type</Label>
              <Select
                value={docType}
                onValueChange={(v) => setDocType(v as DocumentType)}
                disabled={isEditing}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="sales_invoice">Sales Invoice</SelectItem>
                  <SelectItem value="quotation">Quotation / Estimate</SelectItem>
                  <SelectItem value="proforma_invoice">Proforma Invoice</SelectItem>
                  <SelectItem value="delivery_challan">Delivery Challan</SelectItem>
                  <SelectItem value="sales_return">Sales Return / Credit Note</SelectItem>
                  <SelectItem value="purchase_invoice">Purchase Invoice</SelectItem>
                  <SelectItem value="purchase_return">Purchase Return / Debit Note</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>GST Pricing Mode</Label>
              <Select value={taxMode} onValueChange={(v) => setTaxMode(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="exclusive">Exclusive (Without Tax)</SelectItem>
                  <SelectItem value="inclusive">Inclusive (With Tax)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Saved Party (Optional)</Label>
              <Select value={partyId} onValueChange={handleSelectParty}>
                <SelectTrigger><SelectValue placeholder="Select party..." /></SelectTrigger>
                <SelectContent>
                  {parties.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} {p.gstin ? `(${p.gstin})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Party Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 rounded-xl border border-border bg-muted/20">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Party / Business Name *</Label>
              <Input value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="Enter party or business name" />
            </div>
            <div className="space-y-1.5">
              <Label>Phone (10-digit for Network)</Label>
              <Input value={partyPhone} onChange={(e) => setPartyPhone(e.target.value)} placeholder="Enter 10-digit mobile number" />
            </div>
            <div className="space-y-1.5">
              <Label>Buyer GSTIN</Label>
              <Input value={partyGstin} onChange={(e) => setPartyGstin(e.target.value.toUpperCase())} placeholder="Enter 15-digit GSTIN" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Billing / Shipping Address</Label>
              <Input value={partyAddress} onChange={(e) => setPartyAddress(e.target.value)} placeholder="Enter billing address" />
            </div>
            <div className="space-y-1.5">
              <Label>Email (for Invoice PDF)</Label>
              <Input value={partyEmail} onChange={(e) => setPartyEmail(e.target.value)} placeholder="Enter buyer email" />
            </div>
            <div className="space-y-1.5">
              <Label>Place of Supply</Label>
              <Input value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)} placeholder="State code and name" />
            </div>
          </div>

          {!isPurchaseDoc && stepRateEnabled && (
            <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-primary" />
                  <div>
                    <p className="font-bold text-xs">
                      Per-User Step-Rate Pricing
                      {customerStepRate > 0 ? ` — ${formatINR(customerStepRate)}/step` : " (Not set)"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Ladder unit rate auto-computes as <span className="font-mono">Steps × ₹/Step</span>.
                      {totalLadderUnits > 0 && ` Total Ladders: ${totalLadderUnits} (${activeVolumeTier.badge})`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] whitespace-nowrap">₹/Step:</Label>
                    <Input
                      type="number"
                      min={0}
                      className="h-8 w-24 font-mono font-bold text-xs"
                      value={customerStepRate || ""}
                      placeholder="0"
                      onChange={(e) => handleStepRateOverride(Number(e.target.value || 0))}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] whitespace-nowrap">Volume Tiers</Label>
                    <Switch checked={applyVolumeTiers} onCheckedChange={handleToggleVolumeTiers} />
                  </div>
                </div>
              </div>
              {customerStepRate > 0 && (
                <div className="flex flex-wrap gap-3 text-[11px] font-mono text-muted-foreground pt-1 border-t border-amber-500/20">
                  <span>4-Step: {formatINR(4 * customerStepRate)}</span>
                  <span>5-Step: {formatINR(5 * customerStepRate)}</span>
                  <span>6-Step: {formatINR(6 * customerStepRate)}</span>
                  <span>7-Step: {formatINR(7 * customerStepRate)}</span>
                </div>
              )}
            </div>
          )}

          {!isPurchaseDoc && litreRateEnabled && (
            <div className="p-3.5 rounded-xl border border-sky-500/30 bg-sky-500/5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Droplets className="w-4 h-4 text-primary" />
                  <div>
                    <p className="font-bold text-xs">
                      Tank Per-Litre Pricing
                      {customerLitreRate > 0 ? ` — ${formatINR(customerLitreRate)}/L` : " (Not set)"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Tank unit rate auto-computes as <span className="font-mono">Litres × ₹/Litre</span>.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Label className="text-[11px] whitespace-nowrap">₹/Litre:</Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    className="h-8 w-24 font-mono font-bold text-xs"
                    value={customerLitreRate || ""}
                    placeholder="0"
                    onChange={(e) => handleLitreRateOverride(Number(e.target.value || 0))}
                  />
                </div>
              </div>
              {customerLitreRate > 0 && (
                <div className="flex flex-wrap gap-3 text-[11px] font-mono text-muted-foreground pt-1 border-t border-sky-500/20">
                  <span>500L: {formatINR(500 * customerLitreRate)}</span>
                  <span>750L: {formatINR(750 * customerLitreRate)}</span>
                  <span>1000L: {formatINR(1000 * customerLitreRate)}</span>
                  <span>2000L: {formatINR(2000 * customerLitreRate)}</span>
                </div>
              )}
            </div>
          )}

          {docType === "sales_invoice" && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-primary/30 bg-primary/5">
              <div className="flex items-center gap-2.5">
                <Radio className="w-4 h-4 text-primary" />
                <div>
                  <p className="font-bold text-xs">
                    {matchedOrg
                      ? `B2B Network Match Found: ${matchedOrg.name}`
                      : "B2B Network Auto-Inward Dispatch"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {matchedOrg
                      ? "Buyer receives instant chime & 1-click Auto-Inward into their Purchases."
                      : "Enter buyer GSTIN or phone to route live to their Biller account."}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {matchedOrg && <Badge>Connected Partner</Badge>}
                <Switch checked={sendToNetwork} onCheckedChange={setSendToNetwork} />
              </div>
            </div>
          )}

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="uppercase tracking-wider">Line Items</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { productName: "", hsn: "", quantity: 1, unit: "PCS", rate: 0, taxRate: 18, discountPercent: 0 },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5" />
                Add Line
              </Button>
            </div>

            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end p-3 rounded-xl border border-border bg-card">
                <div className="col-span-2 sm:col-span-4 space-y-1">
                  <Label>Item / Ladder SKU</Label>
                  {products.length > 0 && (
                    <Select onValueChange={(v) => handleSelectProduct(idx, v)}>
                      <SelectTrigger className="h-8 text-xs mb-1"><SelectValue placeholder="Pick catalog item..." /></SelectTrigger>
                      <SelectContent>
                        {products.map((p) => (
                          <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Input
                    value={line.productName}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, productName: e.target.value } : l))
                      )
                    }
                    placeholder="Product name"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2 space-y-1">
                  <Label>HSN</Label>
                  <Input
                    value={line.hsn}
                    placeholder="HSN code"
                    onChange={(e) =>
                      setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, hsn: e.target.value } : l)))
                    }
                  />
                </div>
                <div className="col-span-1 sm:col-span-1 space-y-1">
                  <Label>Qty</Label>
                  <Input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) => {
                      const nextQty = Math.max(1, Number(e.target.value || 1));
                      setLines((prev) => {
                        const updated = prev.map((l, i) =>
                          i === idx ? { ...l, quantity: nextQty } : l
                        );
                        if (!isPurchaseDoc && ((stepRateEnabled && customerStepRate > 0) || (litreRateEnabled && customerLitreRate > 0)) && applyVolumeTiers) {
                          return recalculateLinesForCustomerStepRate({
                            lines: updated,
                            products,
                            customerStepRate,
                            customerLitreRate,
                            applyVolumeTiers: true,
                            isPurchase: false,
                            isHimgiriStore: litreRateEnabled,
                            isStepRateEnabled: stepRateEnabled,
                            isLitreRateEnabled: litreRateEnabled,
                          }).lines;
                        }
                        return updated;
                      });
                    }}
                  />
                </div>
                <div className="col-span-1 sm:col-span-2 space-y-1">
                  <Label>
                    Rate (₹)
                      {line.pricingMode === "party_price" ? (
                      <span className="ml-1 text-[10px] font-normal text-primary">
                        (Party Price)
                      </span>
                    ) : line.pricingMode === "step_rate" && line.steps && line.stepRate ? (
                      <span className="ml-1 text-[10px] font-normal text-primary">
                        ({line.steps}×₹{line.stepRate})
                      </span>
                    ) : line.pricingMode === "litre_rate" && line.litres && line.litreRate ? (
                      <span className="ml-1 text-[10px] font-normal text-primary">
                        ({line.litres}L×₹{line.litreRate})
                      </span>
                    ) : null}
                  </Label>
                  <Input
                    type="number"
                    value={line.rate}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                rate: Number(e.target.value),
                                pricingMode: "manual",
                                stepRate: null,
                                litreRate: null,
                              }
                            : l
                        )
                      )
                    }
                  />
                  {line.discountPercent > 0 && (
                    <p className="text-[10px] text-emerald-600 font-semibold">
                      Tier Discount: {line.discountPercent}% OFF
                    </p>
                  )}
                </div>
                <div className="col-span-1 sm:col-span-1 space-y-1">
                  <Label>GST %</Label>
                  <Input
                    type="number"
                    value={line.taxRate}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, taxRate: Number(e.target.value) } : l))
                      )
                    }
                  />
                </div>
                <div className="col-span-1 sm:col-span-1 text-left sm:text-right font-mono font-bold py-2">
                  {formatINR(calc.recalculatedItems[idx]?.lineTotal || 0)}
                </div>
                <div className="col-span-1 sm:col-span-1 flex justify-end">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Payment & Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Payment Mode</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Credit">Credit (Udhar)</SelectItem>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="Bank Transfer">NEFT / RTGS</SelectItem>
                      <SelectItem value="Cash">Cash</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {paymentMethod === "Credit" && (
                  <div className="space-y-1">
                    <Label>Advance Paid (₹)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(Number(e.target.value))}
                    />
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <Label>Notes / Freight Terms</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes or freight terms" />
              </div>

              <div className="rounded-xl border border-border bg-muted/20">
                <button
                  type="button"
                  onClick={() => setShowTransport((prev) => !prev)}
                  className="w-full flex items-center justify-between px-3 py-2 text-left font-semibold"
                >
                  <span className="flex items-center gap-2">
                    <Truck className="w-3.5 h-3.5 text-primary" />
                    <span>Transport &amp; e-Way Bill (Part-B)</span>
                    {calc.totals.grandTotal >= 50000 && (
                      <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-600">
                        ≥ ₹50k EWB
                      </Badge>
                    )}
                  </span>
                  {showTransport ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showTransport && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 pt-1 border-t border-border">
                    <div className="space-y-1">
                      <Label>
                        Vehicle No.{" "}
                        {!usesRoadVehicleNo(transMode) && (
                          <span className="text-muted-foreground font-normal">(Optional)</span>
                        )}
                      </Label>
                      <Input
                        value={vehicleNumber}
                        onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                        placeholder={usesRoadVehicleNo(transMode) ? "e.g. UP16AB1234" : "Optional"}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Transport Mode</Label>
                      <Select value={transMode} onValueChange={(v) => setTransMode(v as EwayTransMode)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {EWAY_TRANS_MODES.map((m) => (
                            <SelectItem key={m.value} value={m.value}>
                              {m.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Buyer Pincode</Label>
                      <Input
                        value={toPincode}
                        onChange={(e) => setToPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="6-digit PIN"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Distance (km)</Label>
                      <Input
                        type="number"
                        min={1}
                        value={distanceKm}
                        onChange={(e) => setDistanceKm(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Transporter Name</Label>
                      <Input
                        value={transporterName}
                        onChange={(e) => setTransporterName(e.target.value)}
                        placeholder="Optional"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>
                        {getTransModeMeta(transMode).docLabel}
                        {isTransDocMandatory(transMode) && <span className="text-destructive"> *</span>}
                      </Label>
                      <Input
                        value={lrNumber}
                        onChange={(e) => setLrNumber(e.target.value)}
                        placeholder={getTransModeMeta(transMode).docPlaceholder}
                      />
                      {isTransDocMandatory(transMode) && (
                        <p className="text-[10px] text-amber-600">
                          Mandatory under Rule 138(2A) for Metro Rail.
                        </p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label>
                        Transport Doc Date
                        {isTransDocMandatory(transMode) && <span className="text-destructive"> *</span>}
                      </Label>
                      <Input
                        type="date"
                        value={dispatchDate}
                        onChange={(e) => setDispatchDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>e-Way Bill No. (12/14-digit)</Label>
                      <Input
                        value={ewayBillNo}
                        maxLength={EWB_NUMBER_MAX_LENGTH}
                        onChange={(e) => setEwayBillNo(sanitizeEwbNumberInput(e.target.value))}
                        placeholder="12 or 14-digit EBN"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <Label>Transporter GSTIN / ID</Label>
                      <Input
                        value={transporterId}
                        onChange={(e) => setTransporterId(e.target.value.toUpperCase())}
                        placeholder="15-digit Transporter ID (optional)"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span>Taxable Value</span>
                <span>{formatINR(calc.totals.taxableTotal)}</span>
              </div>
              {isInterState ? (
                <div className="flex justify-between">
                  <span>IGST</span>
                  <span>{formatINR(calc.totals.igstTotal)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span>CGST</span>
                    <span>{formatINR(calc.totals.cgstTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>SGST</span>
                    <span>{formatINR(calc.totals.sgstTotal)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-base font-black text-primary border-t border-border pt-2">
                <span>Grand Total</span>
                <span>{formatINR(calc.totals.grandTotal)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEditing ? "Update Document" : "Save GST Document"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
