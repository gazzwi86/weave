/**
 * Pure derivation for the Agent permissions matrix (Settings → Models & AI,
 * plan §19.4 Phase 2b). No fetch, no React — a reducer over
 * `OperationPolicyRow`s plus the diff that turns an edited row into a staged
 * `NewChange`, so `AgentPermissionsCard` stays thin and this stays unit-testable
 * with no DOM.
 *
 * Bulk edit is the point (plan §19.4): `matrixReducer`'s `setSelectedField`
 * writes one field across every checked row in one action, not a per-row form.
 */
import { W } from "@/lib/iri";
import type { OperationPolicyRow } from "@/lib/schemas/operation-policy";
import type { NewChange, StagedTerm, StagedTriple } from "@/lib/schemas/proposals";

const XSD_BOOL = "http://www.w3.org/2001/XMLSchema#boolean";
const XSD_DURATION = "http://www.w3.org/2001/XMLSchema#duration";

export const OP_PREDICATES = {
  agentExecutable: `${W}agentExecutable`,
  humanOnly: `${W}humanOnly`,
  reason: `${W}humanOnlyReason`,
  escalatesTo: `${W}escalatesTo`,
  escalationWindow: `${W}escalationWindow`,
} as const;

/** One row's editable fields — the same five predicates, minus `iri`/`label`. */
export interface PolicyDraft {
  agentExecutable: boolean | null;
  humanOnly: boolean | null;
  reason: string | null;
  escalatesTo: string | null;
  escalationWindow: string | null;
}

type Field = keyof PolicyDraft;
const FIELDS: readonly Field[] = [
  "agentExecutable",
  "humanOnly",
  "reason",
  "escalatesTo",
  "escalationWindow",
];

export const draftFromRow = (row: OperationPolicyRow): PolicyDraft => ({
  agentExecutable: row.agentExecutable,
  humanOnly: row.humanOnly,
  reason: row.reason,
  escalatesTo: row.escalatesTo,
  escalationWindow: row.escalationWindow,
});

export const isDirty = (row: OperationPolicyRow, draft: PolicyDraft): boolean =>
  FIELDS.some((field) => row[field] !== draft[field]);

function termFor(field: Field, value: boolean | string): StagedTerm {
  if (field === "escalatesTo") return { type: "iri", value: String(value) };
  if (field === "agentExecutable" || field === "humanOnly") {
    return { type: "literal", value: String(value), datatype: XSD_BOOL };
  }
  if (field === "escalationWindow") {
    return { type: "literal", value: String(value), datatype: XSD_DURATION };
  }
  return { type: "literal", value: String(value) };
}

/**
 * One row's edit as a del+add pair per changed field — `null` for an untouched
 * row (nothing to stage). A cell that stays unset (`null` before and after)
 * never enters `triples`: this never invents a fact the seed didn't state.
 */
export function diffToChange(
  row: OperationPolicyRow,
  draft: PolicyDraft,
): NewChange | null {
  const triples: StagedTriple[] = [];
  for (const field of FIELDS) {
    const before = row[field];
    const after = draft[field];
    if (before === after) continue;
    const p = OP_PREDICATES[field];
    if (before !== null)
      triples.push({ op: "del", s: row.iri, p, o: termFor(field, before) });
    if (after !== null)
      triples.push({ op: "add", s: row.iri, p, o: termFor(field, after) });
  }
  if (triples.length === 0) return null;
  return {
    entity: row.label,
    kind: "Task",
    tag: "MOD",
    note: `Updated operation policy for “${row.label}”.`,
    triples,
  };
}

// ── bulk-edit matrix state ──────────────────────────────────────────────────

export interface MatrixState {
  /** iri → the row's editable draft, seeded from the fetched rows. */
  drafts: Record<string, PolicyDraft>;
  /** iri of every checked row — what "Set selected" applies to. */
  selected: ReadonlySet<string>;
}

export type MatrixAction =
  | { type: "load"; rows: OperationPolicyRow[] }
  | { type: "toggleSelected"; iri: string }
  | { type: "setSelectedField"; field: "agentExecutable" | "humanOnly"; value: boolean };

export const EMPTY_MATRIX: MatrixState = { drafts: {}, selected: new Set() };

export function matrixReducer(state: MatrixState, action: MatrixAction): MatrixState {
  switch (action.type) {
    case "load": {
      const drafts: Record<string, PolicyDraft> = {};
      for (const row of action.rows) drafts[row.iri] = draftFromRow(row);
      return { drafts, selected: new Set() };
    }
    case "toggleSelected": {
      const selected = new Set(state.selected);
      if (selected.has(action.iri)) selected.delete(action.iri);
      else selected.add(action.iri);
      return { ...state, selected };
    }
    case "setSelectedField": {
      const drafts = { ...state.drafts };
      for (const iri of state.selected) {
        drafts[iri] = { ...drafts[iri], [action.field]: action.value };
      }
      return { ...state, drafts };
    }
    default:
      return state;
  }
}
