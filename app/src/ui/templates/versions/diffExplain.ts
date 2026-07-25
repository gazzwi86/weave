/**
 * Canned "Explain this change" AI output (wave-7 item 3) — plain-English
 * readings of the triple diffs, in the proposals-list register. Keyed by diff
 * key (whole diff) and subject IRI (per-entity group). The raw triples stay
 * on screen; this is a layer on top, not a replacement.
 */
export const DIFF_EXPLAIN: Readonly<Record<string, string>> = {
  draft:
    "The draft adds the winter mushroom toastie with its allergen links, and Order handling gained a second owner — the merge kept Front of House and dropped Shift lead. Menu items now points at allergen matrix v3 instead of v2 (the link is required from now on), and the superseded menu photos were retired.",
  v14: "Loyalty arrived in v14: the Accrue loyalty points task landed against the loyalty initiative, and the card_pan field was added as restricted data. End-of-day reconciliation was re-scoped to include the loyalty ledger check, and the PCI-DSS constraint tightened — it now also dictates the card_pan field directly and dropped its annual-only review cycle.",
  v13: "v13 mapped the technology stratum: Square POS arrived serving order placement and managing sales transactions, and the AWS Sydney node landed under the web ordering component.",
  v12: "v12 attached the company constraints: food safety 3.2.2A now bears on the Kitchen domain and food prep, and the AWS-only cloud rule bears on the Sydney node.",
};

export const GROUP_EXPLAIN: Readonly<Record<string, string>> = {
  "bellbird:subprocess/order-handling":
    "Order handling gained a second owner on the proposal — the merge kept Front of House and dropped Shelley’s Shift-lead pick — and it now starts from the Order placed event.",
  "bellbird:constraint/pci-dss-compliance":
    "The PCI-DSS constraint tightened: it now also dictates the card_pan field directly, and its annual-only review cycle was removed.",
};

/** Fallback per-group sentence when no canned reading exists — counts are derived from the group itself. */
export function fallbackGroupExplain(
  subject: string,
  adds: number,
  dels: number,
): string {
  const added = `${String(adds)} fact${adds === 1 ? "" : "s"} added`;
  const removed = dels > 0 ? ` and ${String(dels)} removed` : "";
  return `In plain English: ${added}${removed} on ${subject} — the raw triples below are the exact statements.`;
}
