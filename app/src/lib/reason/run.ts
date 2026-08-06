/**
 * Orchestrates one derivation run: load the enabled rules, materialise the
 * target graph, run the fixed-point loop, persist what it found. This is the
 * ONLY place `lib/reason/` touches Postgres beyond `store.ts`'s own reads/
 * writes — `job.ts` and the API route (task 11) both call `executeRun`.
 *
 * `urn:weave:graph:main` is never written here. A main-graph run's derived
 * facts land in `derived_fact` (the audit trail) and in `DERIVED_GRAPH`
 * (`urn:weave:graph:derived`, so a later run can chain off them and SPARQL
 * reads can union them in) — never in main itself (sparql.md: "nothing
 * writes to urn:weave:graph:main outside the proposal/merge path"). A
 * branch run persists `derived_fact` rows only, as a preview: nothing about
 * a branch that never merges may leak into the graph every read sees.
 */
import type { Term as DbTerm } from "../db/terms";
import { addQuads } from "../db/quads";
import { getPool, withTransaction } from "../db/pool";
import { enqueue } from "../jobs/boss";
import { runFailureReason } from "../jobs/reason";
import { loadBranchView, loadGraph } from "../sparql/branch";
import { recordActivity } from "../store/provenance";
import { MAIN_GRAPH } from "../store/triples";

import type { FiredFact } from "./fixpoint";
import { runFixpoint } from "./fixpoint";
import { OWL_RL_RULES } from "./owlrl";
import {
  DERIVED_GRAPH,
  factKey,
  finishRun,
  insertFacts,
  insertRun,
  listExceptions,
  loadRules,
  type DerivationRunStatus,
} from "./store";

const REASON_AGENT = "Weave agent";

/** What a finished run is called, and what it says about itself. A run that
 *  skipped a rule is degraded, never done: the difference is the whole point of
 *  the monotonicity gate, and it has to reach the person who reads the run. */
export function runOutcome(skipped: readonly { iri: string; reason: string }[]): {
  status: Exclude<DerivationRunStatus, "running">;
  detail: string | null;
} {
  if (skipped.length === 0) return { status: "done", detail: null };
  const list = skipped.map((s) => `${s.iri} (${s.reason})`).join("; ");
  return { status: "degraded", detail: `skipped rule(s): ${list}` };
}

/** Drops every fact a person has already excluded. Pure, and the part of a run
 *  worth testing on its own: an exception that stops matching silently
 *  re-proposes a fact somebody rejected. */
export function withoutExceptions(
  fired: readonly FiredFact[],
  exceptions: ReadonlySet<string>,
): FiredFact[] {
  return fired.filter((f) => {
    const q = f.quad;
    const o = q.object;
    return !exceptions.has(
      factKey(
        f.axiomIri,
        q.subject.value,
        q.predicate.value,
        q.object.value,
        o.termType,
        o.termType === "Literal" ? o.datatype.value : "",
        o.termType === "Literal" ? o.language : "",
      ),
    );
  });
}

/** Pure, and exported so it can be tested without a database: unit tests run with
 *  DATABASE_URL unset (vitest.config.ts), so anything only reachable through
 *  `executeRun` is uncovered by construction. */
export function toDbTriple(f: FiredFact): { s: DbTerm; p: DbTerm; o: DbTerm } {
  const q = f.quad;
  const s: DbTerm =
    q.subject.termType === "BlankNode"
      ? { kind: "bnode", value: q.subject.value }
      : { kind: "iri", value: q.subject.value };
  const p: DbTerm = { kind: "iri", value: q.predicate.value };
  const o = q.object;
  let oTerm: DbTerm;
  if (o.termType === "Literal") {
    const datatype =
      o.datatype.value === "http://www.w3.org/2001/XMLSchema#string"
        ? undefined
        : o.datatype.value;
    oTerm = {
      kind: "literal",
      value: o.value,
      datatype,
      lang: o.language === "" ? undefined : o.language,
    };
  } else if (o.termType === "BlankNode") {
    oTerm = { kind: "bnode", value: o.value };
  } else {
    oTerm = { kind: "iri", value: o.value };
  }
  return { s, p, o: oTerm };
}

/** Enqueues a derivation run and returns its id immediately — the run
 *  itself happens off the request thread (`job.ts`), same shape as
 *  `insights`/`drift`. */
export async function startDerivationRun(
  graph: string,
  requestedBy: string,
): Promise<string> {
  const runId = await insertRun(getPool(), graph, requestedBy);
  await enqueue("reason.run", { runId, graph, requestedBy });
  return runId;
}

/**
 * Runs one derivation to completion and persists the result. Five steps:
 * load the stored rules (a rule that fails to compile is SKIPPED, not
 * fatal — it degrades the run rather than blocking every other rule);
 * materialise the graph (union view for a branch, literal read for main);
 * run the fixed-point loop over `OWL_RL_RULES` plus the stored rules;
 * drop any conclusion an `axiom_exception` names; write everything in one
 * transaction (facts, the derived-graph quads for a main run only, the
 * run's finished status, and one PROV-O activity row).
 *
 * A capped run persists nothing — "capped" carries no partial-apply intent
 * (fixpoint.ts's own contract): a run a person cannot trust the completeness
 * of should not leave facts on the graph that only reads like ground truth.
 */
export async function executeRun(
  runId: string,
  graph: string,
  requestedBy: string,
): Promise<void> {
  try {
    const { rules, skipped } = await loadRules(getPool());
    const allRules = [...OWL_RL_RULES, ...rules];
    const store =
      graph === MAIN_GRAPH
        ? await loadGraph(getPool(), graph)
        : await loadBranchView(getPool(), graph);
    const result = runFixpoint(store, graph, allRules);
    // Snapshotted onto each `derived_fact` row (T5): the body a fact's rule
    // had AT THE MOMENT it fired, builtins included (`compileRule` hashes
    // their fixed SPARQL text the same way a stored axiom's is hashed).
    const bodyHashByAxiom = new Map(allRules.map((r) => [r.iri, r.bodyHash]));

    if (result.status === "capped") {
      const detail = `capped after ${String(result.iterations)} iteration(s): fixed point not reached within CAPS`;
      await finishRun(getPool(), runId, "capped", result.iterations, 0, detail);
      return;
    }

    const exceptions = await listExceptions(getPool());
    const kept = withoutExceptions(result.fired, exceptions);

    const { status, detail } = runOutcome(skipped);

    await withTransaction(async (tx) => {
      await insertFacts(tx, runId, kept, bodyHashByAxiom);
      if (graph === MAIN_GRAPH && kept.length > 0) {
        await addQuads(tx, DERIVED_GRAPH, kept.map(toDbTriple));
      }
      await finishRun(tx, runId, status, result.iterations, kept.length, detail);
      await recordActivity(tx, {
        actorId: REASON_AGENT,
        activity: "reasoning",
        target: null,
        label: `Derivation run · ${graph}`,
        used: [graph],
        generated: [`${String(kept.length)} derived fact(s)`],
        onBehalfOf: requestedBy,
      });
    });
  } catch (e) {
    // Same hole as insights/job.ts and drift/job.ts: anything that throws
    // before the write above orphans the run at 'running' forever.
    await finishRun(getPool(), runId, "failed", 0, 0, runFailureReason(e));
    throw e;
  }
}
