/**
 * BRANCH-OVER-MAIN UNION SEMANTICS — how a branch is read (.SPEC.md §7).
 *
 * A proposal branch graph holds a DELTA, not a copy: staging writes only the quads the
 * proposal changes. So a branch cannot answer a query on its own — the class
 * definitions (`weave:kindId`, `rdf:type` targets, the connector vocabulary) live in
 * `urn:weave:graph:main`, and a SPARQL or SHACL run against the delta alone reports
 * "nothing there", which is indistinguishable from a graph that does not exist. That is
 * council item 7.
 *
 * THE RULE, and it is the whole file:
 *
 *     `read(branch) = ( main ∪ adds(branch) ) \ dels(branch)`
 *
 * A BRANCH IS TWO GRAPHS. An addition is a quad — it can be written into
 * `urn:weave:branch:{id}`. A deletion is the ABSENCE of a quad, which no quad can
 * express, so the branch's retractions go into a tombstone graph
 * `urn:weave:branch:{id}:del` holding a copy of each main quad the branch removes.
 * Merge is then symmetrical and needs no second mechanism: replay = remove the
 * tombstones from main, add the adds.
 *
 * ADDS WIN. A quad both added on the branch and tombstoned is present: the subtraction
 * applies to main's rows only. Anything else would make the order of two staged changes
 * observable in the result.
 *
 * WHY AN EPHEMERAL STORE RATHER THAN A CLEVER QUERY. The union is materialised into a
 * throwaway oxigraph `Store` under ONE named graph IRI, so every existing read works
 * unchanged: `query(sparql, view)` (sparql/store.ts) and — the load-bearing one —
 * `validateGraph(x, view, graph)` (shacl/validate.ts), which interpolates `GRAPH <g>`
 * into its own SPARQL and therefore cannot see a union expressed as a SPARQL construct.
 * No SHACL code changes; the union is a property of the store it is handed.
 *
 * Rows come from Postgres through the caller's `Executor`, NOT from the global
 * projected store: a merge gate must see uncommitted staging inside its own
 * transaction, and the projection only ever replays what has committed.
 *
 * `urn:weave:graph:derived` (the reasoner's output, `lib/reason/store.ts`) is
 * DELIBERATELY INVISIBLE to every branch view: this module unions only `main`,
 * a branch and its tombstone graph, never `derived`. Unreviewed inference must
 * never create or clear a SHACL violation — a merge could be blocked, or
 * unblocked, by a fact nobody approved. The merge gate stays a function of
 * asserted facts only (axioms-and-reasoner.md §7.5).
 *
 * ponytail: the whole of main is copied per view (~1k quads today, milliseconds).
 * Ceiling is main's size; the upgrade path when it bites is to keep main resident in
 * the global store and apply only the delta to a per-request overlay dataset.
 */
import { Store } from "oxigraph";
import type { Quad } from "oxigraph";

import type { Executor } from "../db/pool";
import type { Triple } from "../db/quads";
import { MAIN_GRAPH } from "../store/triples";

import { QUAD_TERMS, TERM_JOINS } from "./projection";
import { query } from "./store";
import { toOxiQuad, type ProjectedQuadRow } from "./terms";

/** The tombstone graph of a branch: the main quads this branch retracts. */
export function delGraph(branch: string): string {
  return `${branch}:del`;
}

const SELECT_VIEW = `
  SELECT ${QUAD_TERMS}
  FROM quad c ${TERM_JOINS}
  WHERE gt.lexical = ANY ($1::text[])`;

/** Identity of a triple across graphs — every position that can differ. */
function tripleKey(r: ProjectedQuadRow): string {
  return [
    r.s_kind,
    r.s_lexical,
    r.p_lexical,
    r.o_kind,
    r.o_lexical,
    r.o_datatype,
    r.o_lang,
  ].join("\u0000");
}

/**
 * The union rule, pure: main plus the branch's adds, minus the branch's tombstones,
 * all re-graphed onto `as`. Deduplicated, because a branch may re-assert a quad main
 * already has.
 */
export function unionQuads(
  rows: readonly ProjectedQuadRow[],
  branch: string,
  as: string,
): Quad[] {
  const tombstones = new Set(
    rows.filter((r) => r.g_lexical === delGraph(branch)).map(tripleKey),
  );
  const kept = new Map<string, Quad>();
  for (const r of rows) {
    if (r.g_lexical === delGraph(branch)) continue;
    const key = tripleKey(r);
    // Adds win: only main's rows are subject to the branch's retractions.
    if (r.g_lexical !== branch && tombstones.has(key)) continue;
    kept.set(key, toOxiQuad({ ...r, g_kind: 0, g_lexical: as }));
  }
  return [...kept.values()];
}

/**
 * Materialises `read(branch)` into a fresh store, under the graph IRI `as`.
 *
 * `as` defaults to the branch, which is what a branch READ wants. Merge passes
 * `urn:weave:graph:main` instead: the same union under main's IRI IS the post-merge
 * state of main, so the SHACL gate validates the graph merge is about to produce
 * rather than the one it has.
 */
export async function loadBranchView(
  x: Executor,
  branch: string,
  as: string = branch,
): Promise<Store> {
  const { rows } = await x.query<ProjectedQuadRow>(SELECT_VIEW, [
    [MAIN_GRAPH, branch, delGraph(branch)],
  ]);
  const store = new Store();
  for (const q of unionQuads(rows, branch, as)) store.add(q);
  return store;
}

/**
 * The graph IRI the in-memory delta below is tagged with before `unionQuads` sees it.
 * It is never written and never read from Postgres — the rows carrying it are built in
 * this process, in `loadDeltaView`, and thrown away with the store.
 */
const DELTA_GRAPH = "urn:weave:delta";

/** The dictionary's own kind column: 0 iri, 1 bnode, 2 literal (db/terms.ts). */
const termKind = (kind: "iri" | "bnode" | "literal"): number =>
  ({ iri: 0, bnode: 1, literal: 2 })[kind];

const asRow = (t: Triple, graph: string): ProjectedQuadRow => ({
  g_kind: 0,
  g_lexical: graph,
  s_kind: termKind(t.s.kind),
  s_lexical: t.s.value,
  p_lexical: t.p.value,
  o_kind: termKind(t.o.kind),
  o_lexical: t.o.value,
  o_datatype: (t.o.kind === "literal" ? t.o.datatype : undefined) ?? null,
  o_lang: (t.o.kind === "literal" ? t.o.lang : undefined) ?? null,
});

/**
 * `read(main ∪ adds \ dels)` for a delta held in MEMORY rather than in a branch graph.
 *
 * MERGE NEEDS THIS AND `loadBranchView` CANNOT GIVE IT (2026-07-31). A merge replays only
 * the ACCEPTED changes, which is a subset of the branch — so the graph the SHACL gate
 * must validate is main plus that subset, and the branch graph (which holds the rejected
 * and pending quads too) is the wrong input. Validating the whole branch would refuse a
 * merge over a violation only a change the merge is leaving behind introduces, and pass
 * one whose accepted half is unclean on its own.
 *
 * Same union rule, same store, same `as` argument as `loadBranchView`; the only
 * difference is where the delta comes from. An empty delta makes this `main` exactly,
 * which is the pre-merge side of the gate's diff.
 */
export async function loadDeltaView(
  x: Executor,
  delta: { adds: readonly Triple[]; dels: readonly Triple[] },
  as: string,
): Promise<Store> {
  const { rows } = await x.query<ProjectedQuadRow>(SELECT_VIEW, [[MAIN_GRAPH]]);
  const staged = [
    ...delta.adds.map((t) => asRow(t, DELTA_GRAPH)),
    ...delta.dels.map((t) => asRow(t, delGraph(DELTA_GRAPH))),
  ];
  const store = new Store();
  for (const q of unionQuads([...rows, ...staged], DELTA_GRAPH, as)) store.add(q);
  return store;
}

/**
 * ONE named graph, read literally — no union. For the graphs that are not branches:
 * `urn:weave:graph:prov`, a policy graph, or main on its own.
 */
export async function loadGraph(x: Executor, graph: string): Promise<Store> {
  const { rows } = await x.query<ProjectedQuadRow>(SELECT_VIEW, [[graph]]);
  const store = new Store();
  for (const r of rows) store.add(toOxiQuad(r));
  return store;
}

/** Every `urn:weave:policy:*` graph carries its own document's document-name
 *  encoding (see `render.ts`/`backfill-shapes.mjs`'s `encodeURIComponent`
 *  comment) — nothing here needs to decode it, this is a prefix match over
 *  graph IRIs exactly as Postgres stored them. */
const SELECT_POLICY_GRAPHS = `SELECT DISTINCT lexical FROM term WHERE lexical LIKE 'urn:weave:policy:%'`;

const SELECT_GRAPH_VIEW = `
  SELECT ${QUAD_TERMS}
  FROM quad c ${TERM_JOINS}
  WHERE gt.lexical = $1`;

/**
 * The union of every `urn:weave:policy:*` named graph, materialised under ONE
 * graph IRI (`as`) — `parseShapes` (shacl/parse.ts) reads a single store, not
 * one per document, and a shape's own targeting/severity/message triples all
 * live together on its shape IRI regardless of which document graph holds it.
 */
export async function loadPolicyStore(
  x: Executor,
  as = "urn:weave:policy",
): Promise<Store> {
  const { rows: graphs } = await x.query<{ lexical: string }>(SELECT_POLICY_GRAPHS);
  const store = new Store();
  for (const g of graphs) {
    const { rows } = await x.query<ProjectedQuadRow>(SELECT_GRAPH_VIEW, [g.lexical]);
    for (const r of rows) store.add(toOxiQuad({ ...r, g_kind: 0, g_lexical: as }));
  }
  return store;
}

/** Read-only SPARQL against `read(branch)`. The branch IRI is the graph to name. */
export async function queryBranch(
  x: Executor,
  branch: string,
  sparql: string,
): Promise<ReturnType<typeof query>> {
  return query(sparql, await loadBranchView(x, branch));
}
