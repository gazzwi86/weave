/**
 * MERGE — replaying a branch delta into main, behind the SHACL gate (.SPEC.md §6, §7).
 *
 * A MERGE TAKES THE ACCEPTED CHANGES AND NOTHING ELSE (2026-07-31). It used to replay
 * the whole branch delta: every quad any change had staged, whatever a reviewer had said
 * about it. That made review decorative — a rejected claim reached main anyway, because
 * its quads were in the branch and the branch was what merged. The delta is now built
 * from `proposal_change.payload.triples` filtered to `status = 'accepted'`
 * (`acceptedDelta`), which is why staging records that delta on the row at all.
 *
 * WHAT HAPPENS TO THE REST is stated by the caller, not guessed here (`MergeDisposition`):
 * seqs named in `reject` are rejected in place, and every other non-accepted change is
 * CARRIED — rows and quads — to an auto-created open proposal "«name» — follow-up". Both
 * happen inside the merge transaction: a merge that dropped pending work on the floor,
 * or that left it attached to a proposal now closed, is a merge that loses review.
 * Nothing is deleted, which is why the default (no `reject` at all) is safe.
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
 * `loadDeltaView(x, delta, MAIN_GRAPH)` materialises `(main ∪ adds) \ dels` under main's
 * own IRI, which IS post-merge main; the shapes then run against it unmodified.
 * Validating the branch delta alone would pass every shape by having no targets, and
 * validating main alone would pass by not containing the change. It is `loadDeltaView`
 * and not `loadBranchView` for the same reason the replay is filtered: the branch holds
 * the rejected and pending quads too, and validating those would refuse a merge over a
 * violation it is not making.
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
import { addQuads, removeQuads, type Triple } from "../db/quads";
import { DERIVED_GRAPH } from "../reason/store";
import type { StagedTriple } from "../schemas/proposals";
import {
  invalidate,
  validateGraph,
  type ValidationReport,
  type ValidationResult,
} from "../shacl";
import { loadDeltaView } from "../sparql/branch";
import { projectWrite } from "../sparql/sync";

import { createNotification, type NewNotification } from "./notifications";
import { createProposal, writeDelta } from "./proposals";
import { recordActivity } from "./provenance";
import { MAIN_GRAPH, toTriple } from "./triples";

export interface MergeResult {
  /** False means the gate refused; nothing was written. */
  merged: boolean;
  /** The report over post-merge main — the evidence for either outcome. */
  report: ValidationReport;
  /** The results that refused the merge. Empty on a merge that went through. */
  blocking: ValidationResult[];
  added: number;
  removed: number;
  /** The follow-up proposal the non-accepted changes were carried to, if any. */
  followUpId?: string;
  movedToFollowUp: number;
  /** Changes this merge rejected in place (the "reject without feedback" choice). */
  rejected: number;
}

/** What a merge is asked to do with the changes it is NOT taking. */
export interface MergeDisposition {
  /** Seqs to reject outright. Everything else non-accepted goes to the follow-up. */
  reject?: readonly number[];
}

/** One `proposal_change` row, as the merge reads it. */
interface ChangeRow {
  seq: number;
  status: string;
  triples: StagedTriple[] | null;
}

/**
 * THE DELTA A MERGE REPLAYS: the accepted changes' triples, and nothing else.
 *
 * Pure, and exported for its test, because it is the whole of the new rule. A change
 * with no recorded delta (a PAGE edit, a row staged before `payload.triples` existed)
 * contributes nothing — which is correct for the first and honest about the second.
 */
export function acceptedDelta(changes: readonly ChangeRow[]): Delta {
  const triples = changes
    .filter((c) => c.status === "accepted")
    .flatMap((c) => c.triples ?? []);
  return {
    adds: triples.filter((t) => t.op === "add").map(toTriple),
    dels: triples.filter((t) => t.op === "del").map(toTriple),
  };
}

/**
 * Splits the changes the merge is not taking: rejected in place (the caller named the
 * seq) versus carried to the follow-up proposal (everything else non-accepted).
 * Pure, exported for its test.
 */
export function disposition(
  changes: readonly ChangeRow[],
  reject: readonly number[] = [],
): { reject: number[]; carry: number[] } {
  const named = new Set(reject);
  const left = changes.filter((c) => c.status !== "accepted");
  return {
    reject: left.filter((c) => named.has(c.seq)).map((c) => c.seq),
    carry: left.filter((c) => !named.has(c.seq)).map((c) => c.seq),
  };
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

interface Delta {
  adds: Triple[];
  dels: Triple[];
}

const CHANGES_SQL = `
  SELECT seq, status, payload->'triples' AS triples
  FROM proposal_change WHERE proposal_id = $1 ORDER BY seq`;

// "Reject without feedback" is about what the REVIEWER types, not about what the ledger
// keeps: `proposal_change_rejection_has_note` (migrations/0011) makes a reasonless
// rejection unrepresentable, and it is right to. So the merge writes the reason it
// actually has — that this change was left behind by a merge, and by whom. A reviewer
// with something to say still says it through the row's own Reject button.
const REJECT_SQL = `
  UPDATE proposal_change SET status = 'rejected', review_note = $3
  WHERE proposal_id = $1 AND seq = ANY ($2::int[]) AND status <> 'accepted'`;

// Re-seqs from 0 on the way across: (proposal_id, seq) is UNIQUE, and carrying the old
// seqs would leave the follow-up's changes numbered by the holes the merge left behind.
const CARRY_SQL = `
  UPDATE proposal_change c SET proposal_id = $2, seq = r.rn - 1
  FROM (SELECT seq, row_number() OVER (ORDER BY seq) AS rn
        FROM proposal_change WHERE proposal_id = $1 AND seq = ANY ($3::int[])) r
  WHERE c.proposal_id = $1 AND c.seq = r.seq`;

/**
 * Carries the non-accepted changes to a NEW open proposal, branch and all.
 *
 * The rows move (they are the same changes, still unreviewed — copying them would make
 * the review count wrong on both sides), and their recorded deltas are replayed onto the
 * follow-up's own branch graph so it is a proposal like any other: readable through
 * `loadBranchView`, mergeable through this same gate. The original branch keeps its
 * quads — rule 2, the branch is the record of what was proposed.
 *
 * ponytail: no PROV-O activity for the creation itself; the merge activity names it.
 * Upgrade path when "who split this proposal" is a question anyone asks: one more
 * `recordActivity` with `activity: "edit"` and the follow-up as `generated`.
 */
async function carryToFollowUp(
  x: Executor,
  id: string,
  row: BranchRow,
  changes: readonly ChangeRow[],
  carry: readonly number[],
): Promise<string> {
  const followUp = await createProposal(
    `${row.title} — follow-up`,
    `Changes left behind when “${row.title}” merged — still to review.`,
    row.author_id,
    x,
  );
  const branch = await x.query<BranchRow>(BRANCH_SQL, [followUp.id]);
  const carried = new Set(carry);
  for (const change of changes) {
    if (carried.has(change.seq) && change.triples !== null)
      await writeDelta(x, branch.rows[0].branch, change.triples);
  }
  await x.query(CARRY_SQL, [id, followUp.id, [...carry]]);
  return followUp.id;
}

/**
 * The proposal author's "your proposal merged" notification (Notifications write
 * side, 2026-07-31). Names the follow-up when the merge left changes behind — that
 * is the one fact `left the rest to review somewhere else` the author needs to go
 * find it.
 */
export function mergeNotification(
  title: string,
  followUpTitle?: string,
): NewNotification {
  return {
    category: "approval",
    title: `“${title}” merged into main`,
    body:
      followUpTitle === undefined
        ? `Merged into main.`
        : `Merged into main. Changes left behind moved to “${followUpTitle}”.`,
    context: "Versions",
    when: "Just now",
    link: { section: "constitution", sub: "versions" },
  };
}

async function replay(
  x: Executor,
  id: string,
  row: BranchRow,
  delta: Delta,
  report: ValidationReport,
  actor: string,
  left: { reject: number[]; carry: number[]; changes: readonly ChangeRow[] },
): Promise<MergeResult> {
  const removed = await removeQuads(x, MAIN_GRAPH, delta.dels);
  const added = await addQuads(x, MAIN_GRAPH, delta.adds);
  // A merged fact is no longer only-derived — it is asserted on main, so the
  // reasoner's own preview graph must stop shadowing it (§7.5: derived_graph
  // is invisible to branch/merge reads by design; this is its one write).
  await removeQuads(x, DERIVED_GRAPH, delta.adds);
  if (left.reject.length > 0)
    await x.query(REJECT_SQL, [
      id,
      left.reject,
      `Rejected without feedback by ${actor} when “${row.title}” merged.`,
    ]);
  const followUpId =
    left.carry.length === 0
      ? undefined
      : await carryToFollowUp(x, id, row, left.changes, left.carry);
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
  if (actor !== row.author_id) {
    await createNotification(
      row.author_id,
      "proposal-reviews",
      mergeNotification(
        row.title,
        followUpId === undefined ? undefined : `${row.title} — follow-up`,
      ),
      x,
    );
  }
  return {
    merged: true,
    report,
    blocking: [],
    added,
    removed,
    followUpId,
    movedToFollowUp: left.carry.length,
    rejected: left.reject.length,
  };
}

/** The merge itself, inside whatever transaction the caller owns. */
async function runMerge(
  tx: Executor,
  id: string,
  actor: string,
  how: MergeDisposition,
): Promise<MergeResult | null> {
  const { rows } = await tx.query<BranchRow>(BRANCH_SQL, [id]);
  const row = rows.at(0);
  if (row === undefined) return null;
  if (row.status === "merged") throw new Error(`proposal '${id}' is already merged`);
  const changes = (await tx.query<ChangeRow>(CHANGES_SQL, [id])).rows;
  const delta = acceptedDelta(changes);
  const left = { ...disposition(changes, how.reject), changes };
  // Both sides of the diff go through `loadDeltaView`, so the two reports can never
  // differ by which loader built the store (raw rows vs deduplicated ones) rather than
  // by the merge. An empty delta makes the pre-merge side `main` exactly.
  const report = await validateGraph(
    tx,
    await loadDeltaView(tx, delta, MAIN_GRAPH),
    MAIN_GRAPH,
  );
  const before = await validateGraph(
    tx,
    await loadDeltaView(tx, { adds: [], dels: [] }, MAIN_GRAPH),
    MAIN_GRAPH,
  );
  const blocking = blockingViolations(
    before,
    report,
    touchedNodes([...delta.adds, ...delta.dels]),
  );
  if (blocking.length > 0)
    return {
      merged: false,
      report,
      blocking,
      added: 0,
      removed: 0,
      movedToFollowUp: 0,
      rejected: 0,
    };
  return replay(tx, id, row, delta, report, actor, left);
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
 * `how` says what becomes of the changes the merge is NOT taking: `reject` names the
 * seqs to reject in place, everything else non-accepted is carried to a follow-up
 * proposal. Defaulted to `{}` — carry everything — because that is the outcome that
 * loses nothing.
 *
 * Given an `x` this runs in the caller's transaction and neither commits nor projects;
 * without one it opens its own, then refreshes the read cache. A blocked merge writes
 * nothing either way — the gate runs before the first write, so there is nothing to
 * undo, and the follow-up proposal is not minted either.
 */
export async function mergeProposal(
  id: string,
  actor: string,
  how: MergeDisposition = {},
  x?: Executor,
): Promise<MergeResult | null> {
  if (x !== undefined) return runMerge(x, id, actor, how);
  const result = await withTransaction((tx) => runMerge(tx, id, actor, how), getPool());
  await refresh(result?.merged ?? false);
  return result;
}
