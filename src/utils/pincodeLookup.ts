export interface PincodeLookupResult {
  pincode: string;
  state: string;
  city: string;
  source: "india_post_api" | "prefix_fallback";
}

function inferStateFromPincodePrefix(pin: string): string {
  if (pin.length < 2) return "";
  const two = Number(pin.slice(0, 2));
  if (two === 11) return "Delhi";
  if (two >= 12 && two <= 13) return "Haryana";
  if (two >= 14 && two <= 16) return "Punjab";
  if (two === 17) return "Himachal Pradesh";
  if (two >= 18 && two <= 19) return "Jammu and Kashmir";
  if (two >= 20 && two <= 28) {
    if (pin.startsWith("244") || pin.startsWith("246") || pin.startsWith("248") || pin.startsWith("249") || pin.startsWith("262") || pin.startsWith("263")) {
      return "Uttarakhand";
    }
    return "Uttar Pradesh";
  }
  if (two >= 30 && two <= 34) return "Rajasthan";
  if (two >= 36 && two <= 39) return "Gujarat";
  if (two >= 40 && two <= 44) return "Maharashtra";
  if (two >= 45 && two <= 48) return "Madhya Pradesh";
  if (two === 49) return "Chhattisgarh";
  if (two >= 50 && two <= 50) return "Telangana";
  if (two >= 51 && two <= 53) return "Andhra Pradesh";
  if (two >= 56 && two <= 59) return "Karnataka";
  if (two >= 60 && two <= 64) return "Tamil Nadu";
  if (two >= 67 && two <= 69) return "Kerala";
  if (two >= 70 && two <= 74) return "West Bengal";
  if (two >= 75 && two <= 77) return "Odisha";
  if (two === 78) return "Assam";
  if (two >= 80 && two <= 85) {
    if (two >= 81 && two <= 83) return "Jharkhand";
    return "Bihar";
  }
  return "";
}

/**
 * Resolves Indian 6-digit PIN code to State and City (District) via India Post API,
 * falling back to PIN prefix state inference if offline or unreachable.
 */
export async function lookupPincode(pincodeInput: string): Promise<PincodeLookupResult | null> {
  const clean = pincodeInput.replace(/\D/g, "").slice(0, 6);
  if (clean.length !== 6) return null;

  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${clean}`);
    if (res.ok) {
      const json = (await res.json()) as Array<{
        Status?: string;
        PostOffice?: Array<{ District?: string; State?: string; Division?: string }>;
      }>;
      const first = Array.isArray(json) ? json[0] : undefined;
      const office = first?.Status === "Success" ? first.PostOffice?.[0] : undefined;
      if (office?.State || office?.District) {
        return {
          pincode: clean,
          state: office.State || inferStateFromPincodePrefix(clean),
          city: office.District || office.Division || "",
          source: "india_post_api",
        };
      }
    }
  } catch {
    // Offline or network blocked; fall back to prefix inference
  }

  const fallbackState = inferStateFromPincodePrefix(clean);
  if (!fallbackState) return null;
  return {
    pincode: clean,
    state: fallbackState,
    city: "",
    source: "prefix_fallback",
  };
}
