/**
 * MERGE — replaying a branch delta into main, behind the SHACL gate (.SPEC.md §6, §7).
 *
 * Four rules, all of them from the spec and none of them negotiable:
 *
 *  1. ONE TRANSACTION. The tombstones are removed from main and the adds applied in the
 *     same transaction that marks the proposal merged. A half-merged branch is a
 *     published graph nobody proposed.
 *  2. THE BRANCH SURVIVES. Nothing here deletes a branch graph — §7 and 0001's comment
 *     block are explicit that the branch is the record of what was proposed and stays
 *     queryable after the merge. `read(branch)` keeps answering; it just stops differing
 *     from main.
 *  3. THE GATE IS `sh:Violation`, NOT `sh:conforms`. §6 makes `sh:severity` the split
 *     between gate and warning, and `sh:conforms` is false for a report holding ANY
 *     result at any severity — gating on it would block a merge over a Warning the
 *     product deliberately allows. So: violations block, warnings do not.
 *  4. NOTHING AUTO-MERGES (§4, absolute). The only caller is a POST a human makes; there
 *     is no threshold, no confidence score and no path that reaches it from an agent.
 *     It does NOT take the actor's name — `replay()` attributes the activity to the
 *     proposal's AUTHOR, which is not necessarily whoever pressed merge. §4 calls a
 *     merge a person's own act, so the ledger is lying by one degree whenever those two
 *     differ. Threading the session actor here is a store-signature change and a
 *     product decision (`setMemberRole` records no actor either) — not a comment fix.
 *
 * WHAT IS VALIDATED IS THE STATE MERGE WOULD PRODUCE, not the branch and not main.
 * `loadBranchView(x, branch, MAIN_GRAPH)` materialises `(main ∪ adds) \ dels` under
 * main's own IRI, which IS post-merge main; the shapes then run against it unmodified.
 * Validating the branch delta alone would pass every shape by having no targets, and
 * validating main alone would pass by not containing the change.
 *
 * The gate calls `validateGraph` DIRECTLY, never `getReport`: that cache is keyed by
 * graph IRI, so asking it about `urn:weave:graph:main` returns the PRE-merge report and
 * the gate would wave through exactly the violation it exists to catch. A successful
 * merge invalidates the cache afterwards, which is the same reasoning read backwards.
 *
 * THE GATE IS SCOPED TO WHAT THE MERGE TOUCHES, and that is a deliberate decision, not
 * a weakening. Main ships with real violations and that is the product's whole argument
 * (council item 17: a governance demo whose data conforms to its own shapes proves
 * nothing). An unscoped "any Violation in the post-merge report blocks" gate is
 * therefore unimplementable against this graph — it blocks every merge forever, on
 * findings the proposal did not cause and its author cannot fix. So the rule is: THIS
 * MERGE MUST INTRODUCE NO VIOLATION ON ANYTHING IT TOUCHES. The report is still the
 * report over post-merge main, at full severity; only the attribution is scoped, to the
 * subjects and IRI objects of the branch's own delta. A proposal cannot smuggle a
 * violation in, and cannot be held hostage by one it did not write.
 *
 * THE ROUTE IS `POST /api/v1/proposals/{id}/merge` (added 2026-07-26, after the human
 * contract decision this comment used to be waiting on). It is the ONLY caller, it
 * returns a refusal as a 200 rather than an error, and it argues both — read it before
 * changing `MergeResult`, because that interface is now public contract.
 */
import { getPool, withTransaction, type Executor } from "../db/pool";
import { addQuads, matchQuads, removeQuads, type Triple } from "../db/quads";
import {
  invalidate,
  validateGraph,
  type ValidationReport,
  type ValidationResult,
} from "../shacl";
import { loadBranchView, delGraph } from "../sparql/branch";
import { projectWrite } from "../sparql/sync";

import { recordActivity } from "./provenance";
import { iri, MAIN_GRAPH } from "./triples";

export interface MergeResult {
  /** False means the gate refused; nothing was written. */
  merged: boolean;
  /** The report over post-merge main — the evidence for either outcome. */
  report: ValidationReport;
  /** The results that refused the merge. Empty on a merge that went through. */
  blocking: ValidationResult[];
  added: number;
  removed: number;
}

/**
 * The gate: post-merge Violations on nodes this branch touches. Warnings and Info never
 * block — §6 makes `sh:severity` the gate/warning split, so a Warning is reported and
 * the merge proceeds.
 */
export function blockingViolations(
  report: ValidationReport,
  touched: ReadonlySet<string>,
): ValidationResult[] {
  return report.results.filter(
    (r) => r.resultSeverity === "Violation" && touched.has(r.focusNode),
  );
}

/** Every IRI the delta names in a subject or object position. */
export function touchedNodes(delta: readonly Triple[]): Set<string> {
  const nodes = new Set<string>();
  for (const t of delta) {
    nodes.add(t.s.value);
    if (t.o.kind === "iri") nodes.add(t.o.value);
  }
  return nodes;
}

const BRANCH_SQL = `
  SELECT t.lexical AS branch, p.status, p.author_id, p.title, p.intent
  FROM proposal p JOIN term t ON t.id = p.graph_id
  WHERE p.id = $1`;

// `merged_label` is not decoration: 0001's CHECK ties it to the status, so a merge that
// set only the timestamp would be rejected by the database.
const MARK_MERGED_SQL = `
  UPDATE proposal
  SET status = 'merged', merged_at = now(),
      merged_label = to_char(now() AT TIME ZONE 'UTC', 'FMMon FMDD')
  WHERE id = $1 AND status <> 'merged'`;

interface BranchRow {
  branch: string;
  status: string;
  author_id: string;
  title: string;
  intent: string;
}

// A branch delta is small by construction; 5000 is a ceiling that says so out loud
// rather than a page size to iterate. ponytail: raise it or page when a proposal
// legitimately stages more than that — it never has.
const ALL = { limit: 5000, offset: 0 };

async function quadsIn(x: Executor, graph: string): Promise<Triple[]> {
  const { rows } = await matchQuads(x, { g: iri(graph) }, ALL);
  return rows.map(({ s, p, o }) => ({ s, p, o }));
}

interface Delta {
  adds: Triple[];
  dels: Triple[];
}

async function replay(
  x: Executor,
  id: string,
  row: BranchRow,
  delta: Delta,
  report: ValidationReport,
): Promise<MergeResult> {
  const removed = await removeQuads(x, MAIN_GRAPH, delta.dels);
  const added = await addQuads(x, MAIN_GRAPH, delta.adds);
  await x.query(MARK_MERGED_SQL, [id]);
  await recordActivity(x, {
    actorId: row.author_id,
    activity: "merge",
    label: `Merged “${row.title}” into main`,
    used: [row.branch],
    generated: [MAIN_GRAPH],
    // No prov:actedOnBehalfOf: a merge is a person's own act, never delegated (§4).
    plan: row.intent,
  });
  return { merged: true, report, blocking: [], added, removed };
}

/** The merge itself, inside whatever transaction the caller owns. */
async function runMerge(tx: Executor, id: string): Promise<MergeResult | null> {
  const { rows } = await tx.query<BranchRow>(BRANCH_SQL, [id]);
  const row = rows.at(0);
  if (row === undefined) return null;
  if (row.status === "merged") throw new Error(`proposal '${id}' is already merged`);
  const delta: Delta = {
    adds: await quadsIn(tx, row.branch),
    dels: await quadsIn(tx, delGraph(row.branch)),
  };
  const view = await loadBranchView(tx, row.branch, MAIN_GRAPH);
  const report = await validateGraph(tx, view, MAIN_GRAPH);
  const blocking = blockingViolations(
    report,
    touchedNodes([...delta.adds, ...delta.dels]),
  );
  if (blocking.length > 0)
    return { merged: false, report, blocking, added: 0, removed: 0 };
  return replay(tx, id, row, delta, report);
}

/** Post-commit only: refresh the derived store and the report cache main just changed. */
async function refresh(merged: boolean): Promise<void> {
  if (!merged) return;
  await projectWrite();
  invalidate(MAIN_GRAPH);
}

/**
 * Merges a proposal, or refuses. Returns `null` when there is no such proposal.
 *
 * Given an `x` this runs in the caller's transaction and neither commits nor projects;
 * without one it opens its own, then refreshes the read cache. A blocked merge writes
 * nothing either way — the gate runs before the first write, so there is nothing to
 * undo.
 */
export async function mergeProposal(
  id: string,
  x?: Executor,
): Promise<MergeResult | null> {
  if (x !== undefined) return runMerge(x, id);
  const result = await withTransaction((tx) => runMerge(tx, id), getPool());
  await refresh(result?.merged ?? false);
  return result;
}
