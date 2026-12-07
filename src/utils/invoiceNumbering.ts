export interface NextInvoiceNumberOptions {
  prefix?: string;
  minSequence?: number;
  defaultNumber?: string;
}

/**
 * Computes the next sequential invoice/voucher number from already-saved document numbers
 * (ordered newest-first) without mutating any server counter ahead of saving.
 */
export function computeNextInvoiceNumber(
  savedNumbers: string[],
  options?: NextInvoiceNumberOptions
): string {
  const normalized = savedNumbers
    .map((n) => (n || "").trim())
    .filter(Boolean);

  const usedSet = new Set(normalized);
  const hasCustomPrefix = options?.prefix !== undefined;
  const customPrefix = options?.prefix ?? "";
  const minSeq = Math.max(1, Number(options?.minSequence) || 1);

  if (normalized.length === 0) {
    return hasCustomPrefix
      ? `${customPrefix}${minSeq}`
      : options?.defaultNumber ?? "1";
  }

  let referenceNumber = normalized[0];
  if (hasCustomPrefix) {
    const matching = normalized.find((n) => n.startsWith(customPrefix));
    if (!matching) {
      let candidate = `${customPrefix}${minSeq}`;
      let seq = minSeq;
      while (usedSet.has(candidate)) {
        seq += 1;
        candidate = `${customPrefix}${seq}`;
      }
      return candidate;
    }
    referenceNumber = matching;
  }

  const match = referenceNumber.match(/^(.*?)(\d+)$/);
  if (match) {
    const rawPrefix = match[1];
    const numStr = match[2];
    const padWidth = numStr.length > 1 && numStr.startsWith("0") ? numStr.length : 0;
    const baseNum = parseInt(numStr, 10);
    let nextVal = Math.max(baseNum + 1, hasCustomPrefix ? minSeq : 1);

    const formatCandidate = (val: number) =>
      `${rawPrefix}${padWidth > 0 ? String(val).padStart(padWidth, "0") : String(val)}`;

    let candidate = formatCandidate(nextVal);
    while (usedSet.has(candidate)) {
      nextVal += 1;
      candidate = formatCandidate(nextVal);
    }
    return candidate;
  }

  // Fallback if the last saved document number has no trailing digits
  let seq = normalized.length + 1;
  let candidate = `${hasCustomPrefix ? customPrefix : ""}${seq}`;
  while (usedSet.has(candidate)) {
    seq += 1;
    candidate = `${hasCustomPrefix ? customPrefix : ""}${seq}`;
  }
  return candidate;
}
