/**
 * MERGE — replaying a branch delta into main, behind the SHACL gate (.SPEC.md §6, §7).
 *
 * Four rules, all of them from the spec and none of them negotiable:
 *
 *  1. ONE TRANSACTION. The tombstones are removed from main and the adds applied in the
 *     same transaction that marks the proposal merged. A half-merged branch is a
 *     published graph nobody proposed.
 *  2. THE BRANCH SURVIVES. Nothing here deletes a branch graph — §7 and the baseline's comment
 *     block are explicit that the branch is the record of what was proposed and stays
 *     queryable after the merge. `read(branch)` keeps answering; it just stops differing
 *     from main.
 *  3. THE GATE IS `sh:Violation`, NOT `sh:conforms`. §6 makes `sh:severity` the split
 *     between gate and warning, and `sh:conforms` is false for a report holding ANY
 *     result at any severity — gating on it would block a merge over a Warning the
 *     product deliberately allows. So: violations block, warnings do not.
 *  4. NOTHING AUTO-MERGES (§4, absolute). The only caller is a POST a human makes; there
 *     is no threshold, no confidence score and no path that reaches it from an agent.
 *     `actor` is REQUIRED and is whoever pressed merge — the acting session's user, not
 *     the proposal's author. §4 calls a merge a person's own act; attributing it to the
 *     author (which this did until 2026-07-26) named the wrong person in the ledger
 *     every time the two differed, and an audit trail that names the wrong actor is
 *     worse than none. The route reads it off the session; nothing defaults it.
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
 * THE RULE THE GATE IMPLEMENTS, in one sentence: A MERGE IS REFUSED BY THE VIOLATIONS
 * IT INTRODUCES ON THE NODES IT TOUCHES — never by ones that were already there.
 *
 * Two independent reasons neither half of that can be dropped:
 *   * SCOPED TO TOUCHED. Main ships with real violations and that is the product's whole
 *     argument (council item 17: a governance demo whose data conforms to its own shapes
 *     proves nothing). An unscoped "any Violation in the post-merge report blocks" gate
 *     is unimplementable against this graph — it blocks every merge forever.
 *   * DIFFED AGAINST PRE-MERGE. Scoping alone is not enough, and this is the bug fixed
 *     on 2026-07-26: the five components main ships WITHOUT an owner already fail
 *     `ComponentOwnerShape`, so a comment-only MOD on one of them touched that node,
 *     found the pre-existing Violation attributed to it, and was refused for a finding
 *     the author did not write and cannot fix from inside their proposal.
 *
 * So the gate validates TWICE: main as it stands, and the state merge would produce. It
 * blocks on the DIFFERENCE. Both reports are filtered by the same touched set before
 * being compared, so the two sides are always like for like.
 *
 * WHAT "THE SAME VIOLATION" MEANS, because the diff is only as good as that identity:
 *
 *     focusNode + sourceShape + sourceConstraintComponent + resultPath + inversePath
 *
 * — WHICH CONSTRAINT FAILS ON WHICH NODE VIA WHICH PATH. `resultMessage` and `value`
 * are deliberately NOT in it: they are what the failure looked like, not what it was,
 * and keying on them would make a pre-existing violation whose offending value shifted
 * for an unrelated reason read as brand new — this bug, reintroduced by the back door.
 *
 * IT IS A MULTISET DIFF, NOT A SET ONE: pre-merge counts are a BUDGET, and the Nth
 * result under a key blocks once the pre-merge report held fewer than N. A merge that
 * makes an existing violation WORSE is therefore still refused — two more failing nodes
 * under one shape are two new focus nodes and so two new keys, and two failures on ONE
 * node under one shape spend a budget of one and block the second.
 *
 * A proposal cannot smuggle a violation in, and cannot be held hostage by one it did
 * not write.
 *
 * ponytail: two full validations per merge attempt, over a graph of ~1k quads — the
 * pre-merge one is thrown away on every merge that passes. Ceiling is main's size; the
 * upgrade path is to take the pre-merge report from the `getReport` cache (which already
 * holds exactly this report for `MAIN_GRAPH`) once it is safe to trust inside an open
 * transaction — today it is not: staging in this same transaction has not committed and
 * the cache cannot see it.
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
 * Identity of a violation across two reports: which constraint fails on which node via
 * which path. See the header for why the message and the value are excluded.
 */
function violationKey(r: ValidationResult): string {
  return [
    r.focusNode,
    r.sourceShape,
    r.sourceConstraintComponent,
    r.resultPath,
    String(r.inversePath),
  ].join("\u0000");
}

const isBlockable = (r: ValidationResult, touched: ReadonlySet<string>): boolean =>
  r.resultSeverity === "Violation" && touched.has(r.focusNode);

/**
 * The gate: Violations the merge would INTRODUCE on the nodes it touches — the
 * post-merge report minus the pre-merge one, as a multiset over `violationKey`.
 *
 * Warnings and Info never block, at either end — §6 makes `sh:severity` the
 * gate/warning split, so a Warning is reported and the merge proceeds.
 */
export function blockingViolations(
  before: ValidationReport,
  after: ValidationReport,
  touched: ReadonlySet<string>,
): ValidationResult[] {
  const budget = new Map<string, number>();
  for (const r of before.results) {
    if (!isBlockable(r, touched)) continue;
    const key = violationKey(r);
    budget.set(key, (budget.get(key) ?? 0) + 1);
  }
  return after.results.filter((r) => {
    if (!isBlockable(r, touched)) return false;
    const key = violationKey(r);
    const spare = budget.get(key) ?? 0;
    if (spare === 0) return true;
    budget.set(key, spare - 1);
    return false;
  });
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

// `merged_label` is not decoration: the baseline's CHECK ties it to the status, so a merge that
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
  actor: string,
): Promise<MergeResult> {
  const removed = await removeQuads(x, MAIN_GRAPH, delta.dels);
  const added = await addQuads(x, MAIN_GRAPH, delta.adds);
  await x.query(MARK_MERGED_SQL, [id]);
  await recordActivity(x, {
    actorId: actor,
    activity: "merge",
    label: `Merged “${row.title}” into main`,
    used: [row.branch],
    generated: [MAIN_GRAPH],
    // No prov:actedOnBehalfOf: a merge is a person's own act, never delegated (§4).
    plan: row.intent,
  });
  return { merged: true, report, blocking: [], added, removed };
}

// The pre-merge side of the diff goes through `loadBranchView` too, naming a branch that
// cannot exist: an empty delta makes the union `main` exactly, and routing both sides
// through `unionQuads` means the two reports can never differ by which loader built the
// store (raw rows vs deduplicated ones) rather than by the merge.
// ponytail: a sentinel IRI, not a separate loader. Ceiling: a proposal whose branch
// graph IS this IRI would leak its own delta into the pre-merge side and the diff would
// silently see no change. `POST /api/v1/proposals` (store/proposals.ts createProposal)
// now mints proposals outside the seed, but the id stays server-generated
// (`randomUUID`), never caller-supplied, so nothing can steer the branch to this exact
// literal — the assertion below is the cheap insurance for the day that stops holding.
const NO_BRANCH = "urn:weave:branch:none";

/** The merge itself, inside whatever transaction the caller owns. */
async function runMerge(
  tx: Executor,
  id: string,
  actor: string,
): Promise<MergeResult | null> {
  const { rows } = await tx.query<BranchRow>(BRANCH_SQL, [id]);
  const row = rows.at(0);
  if (row === undefined) return null;
  if (row.status === "merged") throw new Error(`proposal '${id}' is already merged`);
  if (row.branch === NO_BRANCH)
    throw new Error(`proposal '${id}' has the sentinel branch`);
  const delta: Delta = {
    adds: await quadsIn(tx, row.branch),
    dels: await quadsIn(tx, delGraph(row.branch)),
  };
  const view = await loadBranchView(tx, row.branch, MAIN_GRAPH);
  const report = await validateGraph(tx, view, MAIN_GRAPH);
  const before = await validateGraph(
    tx,
    await loadBranchView(tx, NO_BRANCH, MAIN_GRAPH),
    MAIN_GRAPH,
  );
  const blocking = blockingViolations(
    before,
    report,
    touchedNodes([...delta.adds, ...delta.dels]),
  );
  if (blocking.length > 0)
    return { merged: false, report, blocking, added: 0, removed: 0 };
  return replay(tx, id, row, delta, report, actor);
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
 * `actor` is the person doing the merging — the acting session's user, which the
 * ledger records (rule 4). It is a required argument precisely so no caller can fall
 * back to a plausible-looking default and quietly attribute the act to someone else.
 *
 * Given an `x` this runs in the caller's transaction and neither commits nor projects;
 * without one it opens its own, then refreshes the read cache. A blocked merge writes
 * nothing either way — the gate runs before the first write, so there is nothing to
 * undo.
 */
export async function mergeProposal(
  id: string,
  actor: string,
  x?: Executor,
): Promise<MergeResult | null> {
  if (x !== undefined) return runMerge(x, id, actor);
  const result = await withTransaction((tx) => runMerge(tx, id, actor), getPool());
  await refresh(result?.merged ?? false);
  return result;
}
