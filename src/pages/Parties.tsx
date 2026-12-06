import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useOrganization } from "@/hooks/useOrganization";
import { partiesService, type PartyRecord, type PartyType } from "@/services/partiesService";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatINR } from "@/lib/utils";
import { toast } from "sonner";
import { BookOpen, Layers, Pencil, RefreshCw, UserPlus } from "lucide-react";

export default function Parties() {
  const { orgId, isPrimarySeller } = useOrganization();
  const [tab, setTab] = useState<PartyType>("customer");
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [syncingRates, setSyncingRates] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [openingBalance, setOpeningBalance] = useState("");
  const [stepRateInput, setStepRateInput] = useState("");

  const [rateEditParty, setRateEditParty] = useState<PartyRecord | null>(null);
  const [editStepRate, setEditStepRate] = useState("");
  const [savingRate, setSavingRate] = useState(false);

  const load = () => {
    if (!orgId) return;
    partiesService.listCustomers(orgId).then(setCustomers).catch(() => {});
    partiesService.listSuppliers(orgId).then(setSuppliers).catch(() => {});
  };

  useEffect(() => {
    load();
  }, [orgId]);

  const list = tab === "customer" ? customers : suppliers;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !name.trim()) return;
    if (tab === "customer") {
      await partiesService.createCustomer(orgId, {
        name,
        phone,
        gstin,
        address,
        opening_balance: Number(openingBalance || 0),
        step_rate: Number(stepRateInput || 0),
        step_rate_source: "manual",
      });
    } else {
      await partiesService.createSupplier(orgId, {
        name,
        phone,
        gstin,
        address,
        opening_balance: Number(openingBalance || 0),
      });
    }
    toast.success(`${tab === "customer" ? "Customer" : "Supplier"} saved`);
    setOpen(false);
    setName("");
    setPhone("");
    setGstin("");
    setAddress("");
    setOpeningBalance("");
    setStepRateInput("");
    load();
  };

  const handleSyncMartRates = async () => {
    setSyncingRates(true);
    try {
      const res = await partiesService.syncPartnerRatesFromMart(false);
      toast.success(
        `Synced ${res.syncedCount} Mart partner rates (${res.createdCount} new, ${res.updatedCount} updated)`
      );
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sync Mart partner rates");
    } finally {
      setSyncingRates(false);
    }
  };

  const openEditRateModal = (party: PartyRecord) => {
    setRateEditParty(party);
    setEditStepRate(party.step_rate && party.step_rate > 0 ? String(party.step_rate) : "");
  };

  const handleSaveEditedRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !rateEditParty) return;
    setSavingRate(true);
    try {
      await partiesService.updateCustomer(orgId, rateEditParty.id, {
        step_rate: Number(editStepRate || 0),
        step_rate_source: "manual",
      });
      toast.success(`Updated step rate for ${rateEditParty.name}`);
      setRateEditParty(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update step rate");
    } finally {
      setSavingRate(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black">Parties, Partner Step Rates &amp; Udhar Khata</h1>
          <p className="text-xs text-muted-foreground">
            Manage B2B buyers, per-user ₹/step pricing, suppliers, GSTINs, and Khata statements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isPrimarySeller && tab === "customer" && (
            <Button
              size="sm"
              variant="outline"
              disabled={syncingRates}
              onClick={handleSyncMartRates}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingRates ? "animate-spin" : ""}`} />
              {syncingRates ? "Syncing Rates..." : "Sync Mart Partner Rates"}
            </Button>
          )}
          <Button size="sm" onClick={() => setOpen(true)}>
            <UserPlus className="w-3.5 h-3.5" />
            Add {tab === "customer" ? "Customer" : "Supplier"}
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as PartyType)}>
        <TabsList>
          <TabsTrigger value="customer">Customers ({customers.length})</TabsTrigger>
          <TabsTrigger value="supplier">Suppliers ({suppliers.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm capitalize">{tab} Directory</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {list.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">No parties added yet.</p>
          ) : (
            list.map((p) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-sm truncate">{p.name}</p>
                    {p.party_type === "customer" && Number(p.step_rate || 0) > 0 && (
                      <Badge variant="secondary" className="font-mono text-[10px] gap-1">
                        <Layers className="w-3 h-3 text-primary" />
                        {formatINR(Number(p.step_rate))}/step
                        {p.step_rate_source === "mart_sync" ? " • Mart" : " • Custom"}
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground truncate">
                    {p.phone || "No phone"} • GSTIN: {p.gstin || "Unregistered"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {p.party_type === "customer" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs"
                      onClick={() => openEditRateModal(p)}
                    >
                      <Pencil className="w-3.5 h-3.5 text-primary" />
                      {Number(p.step_rate || 0) > 0 ? "Edit Step Rate" : "Set Step Rate"}
                    </Button>
                  )}
                  <Button asChild size="sm" variant="outline" className="w-full sm:w-auto shrink-0">
                    <Link to={`/parties/${p.party_type}/${p.id}`}>
                      <BookOpen className="w-3.5 h-3.5 text-primary" />
                      Khata Ledger
                    </Link>
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add {tab === "customer" ? "Customer" : "Supplier"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="space-y-1">
              <Label>Business / Party Name *</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Phone</Label>
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>GSTIN</Label>
                <Input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Address</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Opening Balance (₹)</Label>
                <Input type="number" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} placeholder="0.00" />
              </div>
              {tab === "customer" && (
                <div className="space-y-1">
                  <Label>Per-Step Ladder Rate (₹/step)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    value={stepRateInput}
                    onChange={(e) => setStepRateInput(e.target.value)}
                    placeholder="e.g. 480"
                  />
                </div>
              )}
            </div>
            <Button type="submit" className="w-full">Save Party</Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(rateEditParty)} onOpenChange={(v) => !v && setRateEditParty(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Per-Step Rate — {rateEditParty?.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEditedRate} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <Label>Negotiated Price Per Step (₹)</Label>
              <Input
                type="number"
                min="0"
                step="1"
                value={editStepRate}
                onChange={(e) => setEditStepRate(e.target.value)}
                placeholder="e.g. 500"
              />
              <p className="text-[11px] text-muted-foreground">
                Used automatically on Sales Invoices &amp; Quotations (Ladder Steps × ₹/Step).
              </p>
            </div>
            {Number(editStepRate || 0) > 0 && (
              <div className="p-3 rounded-xl bg-muted/40 border border-border grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div>4-Step: {formatINR(4 * Number(editStepRate))}</div>
                <div>5-Step: {formatINR(5 * Number(editStepRate))}</div>
                <div>6-Step: {formatINR(6 * Number(editStepRate))}</div>
                <div>7-Step: {formatINR(7 * Number(editStepRate))}</div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setRateEditParty(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingRate}>
                {savingRate ? "Saving..." : "Save Step Rate"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
