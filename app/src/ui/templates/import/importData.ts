import type { MutationType } from "@ui/molecules/mutation-card/MutationCard";

/**
 * Canned Import-queue content, lifted verbatim from refit-mock.html's `MUTS` /
 * `VANTA_MUTS` / file rows.
 *
 * ponytail: the BFF has no import slice yet — when `/api/v1/import` lands,
 * this fixture moves into `src/data` and the container fetches it instead.
 */
export interface StagedMutation {
  type: MutationType;
  title: string;
  confidence: number;
  /** Connector that staged it (renders the "via X" chip). */
  via?: string;
  /** Where in the source the evidence lives, e.g. `Sheet “Suppliers” · row 2`. */
  source: string;
  /** The evidence passage; `<mark>…</mark>` marks the highlighted region. */
  snippet: string;
}

export const IMPORT_FILE = "supplier-price-list.xlsx";

export const IMPORT_QUEUE: readonly StagedMutation[] = [
  {
    type: "ADD entity",
    title: "Add Component: Bidfood supplier portal",
    confidence: 92,
    source: "Sheet “Suppliers” · row 2",
    snippet:
      "Supplier          Portal\n<mark>Bidfood           portal.bidfood.com.au</mark>\nAccount BB-20441  Rep: Danielle M.",
  },
  {
    type: "ADD entity",
    title: "Add Dataset: Supplier price list",
    confidence: 96,
    source: "Workbook structure",
    snippet:
      "Sheet “<mark>Price list — weekly</mark>”\n<mark>214 rows × 14 columns</mark>, updated every Monday\nMatches no existing dataset in the model.",
  },
  {
    type: "ADD link",
    title: "Link: Supplier price list —Composed-of→ 14 fields",
    confidence: 91,
    source: "Sheet “Price list” · header row",
    snippet:
      "<mark>sku · supplier_sku · description · unit · unit_cost ·\npack_size · gst · lead_days · min_order · category ·\nbrand · origin · allergens · updated_at</mark>",
  },
  {
    type: "UPDATE",
    title: "Update: Par level definition",
    confidence: 61,
    source: "Sheet “Notes” · cell A3",
    snippet:
      "“<mark>par = 1.5x average weekly usage, not fixed counts</mark>”\n— conflicts with the current glossary definition\n(fixed count per storage location).",
  },
  {
    type: "ADD entity",
    title: "Add Field: unit_cost",
    confidence: 94,
    source: "Sheet “Price list” · col E",
    snippet:
      "unit_cost\n<mark>4.85  ·  12.40  ·  3.10  ·  22.00</mark>\ndecimal(8,2) · AUD · never blank",
  },
  {
    type: "ADD entity",
    title: "Add Field: supplier_sku",
    confidence: 93,
    source: "Sheet “Price list” · col B",
    snippet:
      "supplier_sku\n<mark>BF-20441-EGGS12  ·  BF-20441-MILK2L</mark>\npattern BF-\\d{5}-[A-Z0-9]+",
  },
  {
    type: "ADD link",
    title: "Link: Bidfood portal —Manages→ Supplier price list",
    confidence: 90,
    source: "Sheet “Notes” · cell A1",
    snippet:
      "“<mark>Export from the Bidfood portal each Monday</mark>,\ndo not edit by hand.”",
  },
  {
    type: "ADD link",
    title: "Link: MarketMan —Relates-to→ Supplier price list",
    confidence: 90,
    source: "Sheet “Notes” · cell A2",
    snippet:
      "“<mark>Upload into MarketMan for costing</mark> after checking\nthe GST column.”",
  },
  {
    type: "ADD entity",
    title: "Add Actor: Purchasing contact (Bidfood)",
    confidence: 72,
    source: "Sheet “Suppliers” · row 2",
    snippet:
      "Rep: <mark>Danielle M.</mark> — unclear if this is a role\nin our model or an external contact.",
  },
  {
    type: "UPDATE",
    title: "Update: Raise purchase order — add price-check step",
    confidence: 78,
    source: "Sheet “Notes” · cell A4",
    snippet:
      "“<mark>Check price variance &gt; 5% before ordering</mark>” —\nlooks like a missing step in Raise purchase order.",
  },
  {
    type: "ADD link",
    title: "Link: Supplier price list —Relates-to→ Inventory levels",
    confidence: 90,
    source: "Sheet “Price list” · col A",
    snippet:
      "sku values match <mark>Inventory levels.sku</mark>\n(211 of 214 rows join cleanly).",
  },
];

/** Staged by the Vanta connector scan (the one system with pending changes). */
export const VANTA_SCAN: readonly StagedMutation[] = [
  {
    type: "ADD entity",
    title: "Add Driver: SOC 2 access-control policy",
    confidence: 95,
    via: "Vanta connector (MCP)",
    source: "Vanta · control AC-02",
    snippet:
      "Control <mark>AC-02 — Access provisioning</mark>\n“Access to systems holding employee records MUST be\nrole-based and revoked within 24 hours of departure.”",
  },
  {
    type: "ADD link",
    title: "Link: SOC 2 access-control policy —Dictates→ Staff records",
    confidence: 92,
    via: "Vanta connector (MCP)",
    source: "Vanta · policy scope mapping",
    snippet:
      "Mapped scope: <mark>HRIS / employee records</mark>\nWorkday → <mark>Staff records</mark> dataset sits inside AC-02 scope.",
  },
  {
    type: "UPDATE",
    title: "Update: PCI-DSS compliance — description from Vanta controls",
    confidence: 88,
    via: "Vanta connector (MCP)",
    source: "Vanta · control CC6.6",
    snippet:
      "“<mark>Cardholder data is processed exclusively inside Square’s\ncertified environment (SAQ-A)</mark> — quarterly evidence attached.”\nRicher than the model’s current description.",
  },
];

export const SCAN_SYSTEM = "Vanta";
