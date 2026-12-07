import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { lookupPincode } from "@/utils/pincodeLookup";

export interface InvoiceShippingDetails {
  name: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
}

interface ChangeShippingAddressModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: InvoiceShippingDetails;
  billingFallback: InvoiceShippingDetails;
  onSave: (next: InvoiceShippingDetails) => void;
}

export function ChangeShippingAddressModal({
  open,
  onOpenChange,
  value,
  billingFallback,
  onSave,
}: ChangeShippingAddressModalProps) {
  const [name, setName] = useState(value.name);
  const [phone, setPhone] = useState(value.phone);
  const [address, setAddress] = useState(value.address);
  const [city, setCity] = useState(value.city);
  const [stateName, setStateName] = useState(value.state);
  const [pincode, setPincode] = useState(value.pincode);

  useEffect(() => {
    if (open) {
      setName(value.name);
      setPhone(value.phone);
      setAddress(value.address);
      setCity(value.city);
      setStateName(value.state);
      setPincode(value.pincode);
    }
  }, [open, value]);

  const handlePincodeChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, "").slice(0, 6);
    setPincode(clean);
    if (clean.length === 6) {
      const res = await lookupPincode(clean);
      if (res) {
        if (res.city) setCity(res.city);
        if (res.state) setStateName(res.state);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      name: name.trim() || billingFallback.name,
      phone: phone.trim(),
      address: address.trim(),
      city: city.trim(),
      state: stateName.trim(),
      pincode: pincode.trim(),
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border/70">
          <DialogTitle className="text-base font-semibold">Change Shipping Address</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <div className="px-6 py-4 space-y-4">
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  setName(billingFallback.name);
                  setPhone(billingFallback.phone);
                  setAddress(billingFallback.address);
                  setCity(billingFallback.city);
                  setStateName(billingFallback.state);
                  setPincode(billingFallback.pincode);
                }}
              >
                Copy Billing Details
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ship-name" className="text-xs text-muted-foreground">
                  Recipient / Business Name
                </Label>
                <Input
                  id="ship-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter shipping name"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ship-phone" className="text-xs text-muted-foreground">
                  Phone Number
                </Label>
                <Input
                  id="ship-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Enter phone number"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ship-address" className="text-xs text-muted-foreground">
                Shipping Street Address
              </Label>
              <Textarea
                id="ship-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Enter full shipping address"
                rows={2}
                className="text-xs resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ship-pincode" className="text-xs text-muted-foreground">
                  PIN Code
                </Label>
                <Input
                  id="ship-pincode"
                  value={pincode}
                  onChange={(e) => void handlePincodeChange(e.target.value)}
                  placeholder="6-digit PIN"
                  maxLength={6}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ship-city" className="text-xs text-muted-foreground">
                  City
                </Label>
                <Input
                  id="ship-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ship-state" className="text-xs text-muted-foreground">
                  State
                </Label>
                <Input
                  id="ship-state"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  placeholder="State"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="px-6 py-3.5 border-t border-border/70 flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save Address
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
