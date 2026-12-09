import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { useOrganization } from "@/hooks/useOrganization";
import { documentsService } from "@/services/documentsService";
import {
  buildDraftFromDocument,
  calculateEwayBillValidity,
  downloadEwayRecordsJson,
  estimatePincodeDistance,
  ewayBillService,
} from "@/services/ewayBillService";
import {
  EWAY_TRANS_MODES,
  EWB_NUMBER_MAX_LENGTH,
  getTransModeMeta,
  isTransDocMandatory,
  resolveEwayBillStatus,
  sanitizeEwbNumberInput,
  usesRoadVehicleNo,
  validateOptionalEwbNumber,
  validateTransportForMode,
} from "@/utils/ewayBillValidation";
import { STORE_METADATA } from "@/config/brand";
import type { BusinessDocument } from "@/types/documents";
import type {
  EwayBillRecord,
  EwayDocType,
  EwaySubSupplyType,
  EwayTransMode,
  EwayVehicleType,
} from "@/types/ewayBill";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { Compass, Download, Loader2, Truck } from "lucide-react";

interface EwayBillEditorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDocument?: BusinessDocument | null;
  onSaved?: (record: EwayBillRecord) => void;
}

export function EwayBillEditorModal({
  open,
  onOpenChange,
  initialDocument,
  onSaved,
}: EwayBillEditorModalProps) {
  const { org, orgId } = useOrganization();
  const [docs, setDocs] = useState<BusinessDocument[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const [portalEbn, setPortalEbn] = useState("");
  const [docType, setDocType] = useState<EwayDocType>("INV");
  const [subSupplyType, setSubSupplyType] = useState<EwaySubSupplyType>("1");
  const [docNo, setDocNo] = useState("");
  const [docDate, setDocDate] = useState(new Date().toISOString().split("T")[0]);

  const [fromGstin, setFromGstin] = useState("");
  const [fromTrdName, setFromTrdName] = useState("");
  const [fromAddr1, setFromAddr1] = useState("");
  const [fromPlace, setFromPlace] = useState("");
  const [fromPincode, setFromPincode] = useState("201306");
  const [fromStateCode, setFromStateCode] = useState("09");

  const [toGstin, setToGstin] = useState("URP");
  const [toTrdName, setToTrdName] = useState("");
  const [toAddr1, setToAddr1] = useState("");
  const [toPlace, setToPlace] = useState("");
  const [toPincode, setToPincode] = useState("");
  const [toStateCode, setToStateCode] = useState("09");

  const [taxableValue, setTaxableValue] = useState(0);
  const [cgstValue, setCgstValue] = useState(0);
  const [sgstValue, setSgstValue] = useState(0);
  const [igstValue, setIgstValue] = useState(0);
  const [grandTotal, setGrandTotal] = useState(0);
  const [items, setItems] = useState<EwayBillRecord["itemList"]>([]);

  const [transMode, setTransMode] = useState<EwayTransMode>("1");
  const [vehicleType, setVehicleType] = useState<EwayVehicleType>("R");
  const [vehicleNo, setVehicleNo] = useState("");
  const [transDistance, setTransDistance] = useState(100);
  const [transporterName, setTransporterName] = useState("");
  const [transporterId, setTransporterId] = useState("");
  const [lrNo, setLrNo] = useState("");
  const [transDocDate, setTransDocDate] = useState(new Date().toISOString().split("T")[0]);

  const applyDocument = (doc: BusinessDocument) => {
    const draft = buildDraftFromDocument(doc, org);
    setSelectedDocId(doc.id);
    setPortalEbn(draft.isPortalVerified ? draft.ewayBillNo : "");
    setDocType(draft.docType);
    setSubSupplyType(draft.subSupplyType);
    setDocNo(draft.docNo);
    setDocDate(draft.docDate);
    setFromGstin(draft.fromGstin);
    setFromTrdName(draft.fromTrdName);
    setFromAddr1(draft.fromAddr1);
    setFromPlace(draft.fromPlace);
    setFromPincode(draft.fromPincode);
    setFromStateCode(draft.fromStateCode);
    setToGstin(draft.toGstin);
    setToTrdName(draft.toTrdName);
    setToAddr1(draft.toAddr1);
    setToPlace(draft.toPlace);
    setToPincode(draft.toPincode);
    setToStateCode(draft.toStateCode);
    setTaxableValue(draft.totalValue);
    setCgstValue(draft.cgstValue);
    setSgstValue(draft.sgstValue);
    setIgstValue(draft.igstValue);
    setGrandTotal(draft.totInvValue);
    setItems(draft.itemList);
    setTransMode(draft.transMode);
    setVehicleType(draft.vehicleType);
    setVehicleNo(draft.vehicleNo || "");
    setTransDistance(draft.transDistance);
    setTransporterName(draft.transporterName || "");
    setTransporterId(draft.transporterId || "");
    setLrNo(draft.transDocNo || "");
    setTransDocDate(draft.transDocDate || draft.docDate);
  };

  useEffect(() => {
    if (!open || !orgId) return;

    setFromGstin((org?.gstin || STORE_METADATA.gstNumber).toUpperCase());
    setFromTrdName(org?.legal_name || org?.name || STORE_METADATA.legalName);
    setFromAddr1(org?.address || STORE_METADATA.address);
    setFromPlace(org?.city || STORE_METADATA.addressDetails.city);
    setFromPincode(org?.pincode || STORE_METADATA.addressDetails.pincode);
    setFromStateCode(org?.state_code || STORE_METADATA.stateCode);

    documentsService
      .listDocuments(orgId, ["sales_invoice", "delivery_challan", "sales_return", "credit_note"])
      .then((list) => {
        const eligible = list.filter((d) => d.status !== "cancelled");
        setDocs(eligible);
      })
      .catch(() => {});

    if (initialDocument) {
      applyDocument(initialDocument);
    } else {
      setSelectedDocId("");
      setPortalEbn("");
      setDocNo("");
      setToTrdName("");
      setToGstin("URP");
      setToAddr1("");
      setToPlace("");
      setToPincode("");
      setTaxableValue(0);
      setCgstValue(0);
      setSgstValue(0);
      setIgstValue(0);
      setGrandTotal(0);
      setItems([]);
      setVehicleNo("");
      setTransDistance(100);
      setTransporterName("");
      setTransporterId("");
      setLrNo("");
      setTransDocDate(new Date().toISOString().split("T")[0]);
    }
  }, [open, orgId, initialDocument]);

  const validity = useMemo(
    () => calculateEwayBillValidity(transDistance, vehicleType),
    [transDistance, vehicleType]
  );

  const handleEstimateDistance = () => {
    const km = estimatePincodeDistance(fromPincode, toPincode);
    setTransDistance(km);
    toast.success(`Estimated route distance: ${km} km`);
  };

  const handleSave = async (downloadJsonAfter: boolean) => {
    if (!orgId) return;
    if (!docNo.trim() || !toTrdName.trim()) {
      toast.error("Please select an invoice or enter Document # and Recipient Name.");
      return;
    }

    const ebnErr = validateOptionalEwbNumber(portalEbn);
    if (ebnErr) {
      toast.error(ebnErr);
      return;
    }

    const effectiveTransDocDate = transDocDate.trim() || docDate;
    const modeErr = validateTransportForMode({
      transMode,
      transDocNo: lrNo,
      transDocDate: effectiveTransDocDate,
    });
    if (modeErr) {
      toast.error(modeErr);
      return;
    }

    setSaving(true);
    try {
      const cleanEbn = portalEbn.trim();
      const cleanVehicle = vehicleNo.replace(/\s+/g, "").toUpperCase();
      const cleanLrNo = lrNo.trim();
      const totalTax = cgstValue + sgstValue + igstValue;
      const computedGrand = grandTotal > 0 ? grandTotal : taxableValue + totalTax;

      const record: EwayBillRecord = {
        id: `ewb_${Date.now()}`,
        organizationId: orgId,
        ewayBillNo: cleanEbn || `DRAFT-${docNo.replace(/[^A-Za-z0-9]/g, "")}`,
        isPortalVerified: Boolean(cleanEbn),
        ewayBillDate: new Date().toISOString(),
        validUpto: validity.expiryDate.toISOString(),
        status: resolveEwayBillStatus({
          transMode,
          vehicleNo: cleanVehicle,
          transDocNo: cleanLrNo,
        }),
        invoiceId: selectedDocId || undefined,
        docType,
        docNo: docNo.trim(),
        docDate,
        supplyType: "O",
        subSupplyType,
        fromGstin: fromGstin.trim().toUpperCase(),
        fromTrdName: fromTrdName.trim(),
        fromAddr1: fromAddr1.trim(),
        fromPlace: fromPlace.trim(),
        fromPincode: fromPincode.trim() || "201306",
        fromStateCode: fromStateCode.trim() || "09",
        toGstin: toGstin.trim().toUpperCase() || "URP",
        toTrdName: toTrdName.trim(),
        toAddr1: toAddr1.trim() || toPlace.trim() || "Destination",
        toPlace: toPlace.trim() || "Destination",
        toPincode: toPincode.trim() || fromPincode.trim() || "201306",
        toStateCode: toStateCode.trim() || fromStateCode.trim() || "09",
        totalValue: Number(taxableValue || 0),
        cgstValue: Number(cgstValue || 0),
        sgstValue: Number(sgstValue || 0),
        igstValue: Number(igstValue || 0),
        cessValue: 0,
        totInvValue: Number(computedGrand || 0),
        itemList:
          items.length > 0
            ? items
            : [
                {
                  productName: "Himgiri Ladders Consignment",
                  hsnCode: STORE_METADATA.hsnDefaults.aluminium,
                  quantity: 1,
                  qtyUnit: "PCS",
                  taxableAmount: Number(taxableValue || computedGrand || 0),
                  cgstRate: igstValue > 0 ? 0 : 9,
                  cgstAmount: cgstValue,
                  sgstRate: igstValue > 0 ? 0 : 9,
                  sgstAmount: sgstValue,
                  igstRate: igstValue > 0 ? 18 : 0,
                  igstAmount: igstValue,
                },
              ],
        transMode,
        transDistance: Math.max(1, Number(transDistance || 100)),
        transporterId: transporterId.trim().toUpperCase() || undefined,
        transporterName: transporterName.trim() || undefined,
        transDocNo: cleanLrNo || undefined,
        transDocDate: effectiveTransDocDate,
        vehicleNo: cleanVehicle || undefined,
        vehicleType,
        created_at: new Date().toISOString(),
      };

      const saved = await ewayBillService.saveEwayBill(record);
      if (downloadJsonAfter) {
        downloadEwayRecordsJson([saved]);
        toast.success(
          "Saved e-Way Bill & downloaded NIC JSON. Upload at ewaybillgst.gov.in → Generate Bulk."
        );
      } else {
        toast.success("e-Way Bill saved in Himgiri Biller.");
      }
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save e-Way Bill");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary" />
            Create / Link GST e-Way Bill
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {docs.length > 0 && (
            <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 space-y-1.5">
              <Label>Auto-Fill from Existing Invoice / Challan</Label>
              <Select
                value={selectedDocId}
                onValueChange={(id) => {
                  const found = docs.find((d) => d.id === id);
                  if (found) applyDocument(found);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Pick a Sales Invoice or Delivery Challan..." />
                </SelectTrigger>
                <SelectContent>
                  {docs.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.documentNumber} • {d.partyName} ({formatINR(d.grandTotal)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Document & Optional EBN */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <Label>Doc Type</Label>
              <Select value={docType} onValueChange={(v) => setDocType(v as EwayDocType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="INV">Tax Invoice (INV)</SelectItem>
                  <SelectItem value="CHL">Delivery Challan (CHL)</SelectItem>
                  <SelectItem value="CNT">Credit Note / Return (CNT)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Document No. *</Label>
              <Input value={docNo} onChange={(e) => setDocNo(e.target.value)} placeholder="INV-2026-001" />
            </div>
            <div className="space-y-1">
              <Label>Document Date</Label>
              <Input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Portal EBN (12/14-digit)</Label>
              <Input
                value={portalEbn}
                maxLength={EWB_NUMBER_MAX_LENGTH}
                onChange={(e) => setPortalEbn(sanitizeEwbNumberInput(e.target.value))}
                placeholder="12 or 14-digit EBN"
                className="font-mono"
              />
            </div>
          </div>

          {/* Buyer / Consignee */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl border border-border bg-muted/20">
            <div className="space-y-1">
              <Label>Recipient / Buyer Name *</Label>
              <Input value={toTrdName} onChange={(e) => setToTrdName(e.target.value)} placeholder="Buyer business name" />
            </div>
            <div className="space-y-1">
              <Label>Buyer GSTIN (or URP)</Label>
              <Input value={toGstin} onChange={(e) => setToGstin(e.target.value.toUpperCase())} placeholder="URP" />
            </div>
            <div className="space-y-1">
              <Label>Buyer Pincode *</Label>
              <Input
                value={toPincode}
                onChange={(e) => setToPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit PIN"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Delivery Address</Label>
              <Input value={toAddr1} onChange={(e) => setToAddr1(e.target.value)} placeholder="Street / Industrial area" />
            </div>
            <div className="space-y-1">
              <Label>Destination City / State Code</Label>
              <div className="flex gap-2">
                <Input value={toPlace} onChange={(e) => setToPlace(e.target.value)} placeholder="City" />
                <Input
                  className="w-16 font-mono text-center"
                  value={toStateCode}
                  onChange={(e) => setToStateCode(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  placeholder="09"
                />
              </div>
            </div>
          </div>

          {/* Financials */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <Label>Taxable Value (₹)</Label>
              <Input
                type="number"
                value={taxableValue}
                onChange={(e) => {
                  const val = Number(e.target.value || 0);
                  setTaxableValue(val);
                  setGrandTotal(val + cgstValue + sgstValue + igstValue);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label>CGST + SGST (₹)</Label>
              <Input
                type="number"
                value={cgstValue + sgstValue}
                onChange={(e) => {
                  const half = Number(e.target.value || 0) / 2;
                  setCgstValue(half);
                  setSgstValue(half);
                  setGrandTotal(taxableValue + half * 2 + igstValue);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label>IGST (₹)</Label>
              <Input
                type="number"
                value={igstValue}
                onChange={(e) => {
                  const val = Number(e.target.value || 0);
                  setIgstValue(val);
                  setGrandTotal(taxableValue + cgstValue + sgstValue + val);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label>Total Invoice Value (₹)</Label>
              <Input
                type="number"
                value={grandTotal}
                onChange={(e) => setGrandTotal(Number(e.target.value || 0))}
              />
            </div>
          </div>

          {/* Part-B Transport */}
          <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">Part-B Transport Details</span>
              <Badge variant="outline" className="text-[10px]">
                Valid {validity.validDays} day(s) • Until{" "}
                {validity.expiryDate.toLocaleDateString("en-IN")}
              </Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label>Vehicle Number {!usesRoadVehicleNo(transMode) && <span className="text-muted-foreground font-normal">(Optional)</span>}</Label>
                <Input
                  value={vehicleNo}
                  onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
                  placeholder={usesRoadVehicleNo(transMode) ? "UP16AB1234" : "Optional for non-road"}
                />
              </div>
              <div className="space-y-1">
                <Label>Mode</Label>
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
              <div className="space-y-1 col-span-2 sm:col-span-1">
                <Label>Distance (km)</Label>
                <div className="flex gap-1.5">
                  <Input
                    type="number"
                    min={1}
                    value={transDistance}
                    onChange={(e) => setTransDistance(Number(e.target.value || 1))}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    title="Estimate from pincodes"
                    onClick={handleEstimateDistance}
                  >
                    <Compass className="w-4 h-4 text-primary" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Transporter Name</Label>
                <Input value={transporterName} onChange={(e) => setTransporterName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Transporter ID / GSTIN</Label>
                <Input
                  value={transporterId}
                  onChange={(e) => setTransporterId(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1">
                <Label>
                  {getTransModeMeta(transMode).docLabel}
                  {isTransDocMandatory(transMode) && <span className="text-destructive"> *</span>}
                </Label>
                <Input
                  value={lrNo}
                  onChange={(e) => setLrNo(e.target.value)}
                  placeholder={getTransModeMeta(transMode).docPlaceholder}
                  required={isTransDocMandatory(transMode)}
                />
                {isTransDocMandatory(transMode) && (
                  <p className="text-[10px] text-amber-600">
                    Mandatory under Rule 138(2A) when Metro Rail is selected.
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
                  value={transDocDate}
                  onChange={(e) => setTransDocDate(e.target.value)}
                  required={isTransDocMandatory(transMode)}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => handleSave(false)}>
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Record
            </Button>
            <Button disabled={saving} onClick={() => handleSave(true)}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Save &amp; Download NIC JSON
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
