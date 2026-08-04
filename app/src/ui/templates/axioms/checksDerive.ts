import type { Rule } from "@/lib/schemas/governance";

/**
 * checksDerive — pure derivations for the Checks tab (Phase 3b task 1,
 * .claude/plans/axioms-and-reasoner.md §19.6). Reshapes the ChecksPanel
 * table with the applicability badge Phase 1 added (`shacl/applicability.ts`)
 * and grouping by source document.
 *
 * DEVIATES from the guide's literal two-argument
 * `deriveCheckRows(report: ValidationReportLike, axioms: readonly AxiomSummary[])`.
 * `Rule` (schemas/governance.ts) is already the join of both: `governanceSlice`
 * (lib/store/governance.ts) merges the shape summary (`shapeRows`) with its
 * `ValidationReport` (`targets`/`fails`/now `applicable`) before the contract
 * ever reaches the UI. Splitting that back into two parallel arrays here would
 * re-derive the same join `governanceSlice` already did — the same
 * do-work-twice reasoning `applicability.ts` itself used for its own deviation
 * from the Phase 1 guide. One argument, `Rule[]`, is what the route actually
 * has in hand.
 *
 * `axiomIri` is `rule.id` — the bare shape id (e.g. "CardDataShape"), not the
 * absolute `https://.../policy/…` form `shacl/render.ts`'s `shapeIri()`
 * produces server-side. That absolute IRI never crosses the `GovernanceResponse`
 * contract (`Rule.id` has always been the bare id — see governance.ts's own
 * `shapeId()`/`shapeIri()` split); the UI's `?axiom=` deep link, React keys and
 * `useAxiomsDrawers` seeds have only ever used the bare id, and that is what
 * still uniquely identifies a row here. "axiomIri" names the field per the
 * epic plan's §19.6 vocabulary, not a literal IRI value.
 */

/** One Checks-tab row over a shape's current `ValidationReport`. */
export interface CheckRow {
  axiomIri: string;
  label: string;
  severity: "violation" | "warning";
  targets: number;
  failures: number;
  applicable: boolean | null;
  /** From `applicabilityBadge` — null when the shape needs no caveat. */
  badge: string | null;
  /** Source policy document, for grouping. `null` for a hand-authored shape. */
  document: string | null;
}

/**
 * The verdict strings are fixed verbatim (axioms-and-reasoner.md §8.4) —
 * do not paraphrase them.
 */
export function applicabilityBadge(
  applicable: boolean | null,
  targets: number,
): string | null {
  if (targets === 0) return "no targets yet";
  if (applicable === false)
    return "checks nothing: the shape and the model do not share a vocabulary";
  if (applicable === null) return "applicability unknown";
  return null;
}

/** One row per shape, keyed by its axiom id for the `?axiom=` deep link. */
export function deriveCheckRows(rules: readonly Rule[]): CheckRow[] {
  return rules.map((rule) => {
    const applicable = rule.applicable ?? null;
    return {
      axiomIri: rule.id,
      label: rule.message,
      severity: rule.severity,
      targets: rule.targets,
      failures: rule.fails.length,
      applicable,
      badge: applicabilityBadge(applicable, rule.targets),
      document: rule.source ?? null,
    };
  });
}

export interface CheckDocumentGroup {
  document: string;
  rows: readonly CheckRow[];
  targets: number;
  failures: number;
}

const UNSOURCED = "Hand-authored";

/** Checks grouped by source document, alphabetical, with summed target/failure
 *  counts per group — the Checks tab's section headers. */
export function groupChecks(rows: readonly CheckRow[]): CheckDocumentGroup[] {
  const byDoc = new Map<string, CheckRow[]>();
  for (const row of rows) {
    const key = row.document ?? UNSOURCED;
    const group = byDoc.get(key);
    if (group) group.push(row);
    else byDoc.set(key, [row]);
  }
  return [...byDoc.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([document, groupRows]) => ({
      document,
      rows: groupRows,
      targets: groupRows.reduce((sum, r) => sum + r.targets, 0),
      failures: groupRows.reduce((sum, r) => sum + r.failures, 0),
    }));
}
