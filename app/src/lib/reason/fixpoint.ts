/**
 * The fixed-point loop (axioms-and-reasoner.md §7.2). Naive evaluation over an
 * in-memory oxigraph `Store`: every rule re-queries the whole store each
 * iteration, conclusions are added back under the SAME graph IRI, and the
 * loop stops when nothing new fires or a cap trips.
 *
 * THREE THINGS THAT WILL BITE (see the Phase 2 guide's warnings):
 *  1. Rule bodies never name a graph — the runner composes
 *     `SELECT * WHERE { GRAPH <g> { body } }` itself.
 *  2. Never call `serializeResult`: it flattens terms to strings and loses
 *     datatype/lang/kind. Use the raw `Map<string, Term>[]` from `query()`.
 *  3. Derived quads persist back under the SAME graph iri `g` the runner
 *     injected, or chaining silently stops at depth 1.
 *
 * ponytail: naive evaluation, not semi-naive — every rule re-queries the
 * whole store every iteration. Ceiling `|rules| x iterations` full
 * evaluations, fine at ~1k quads. Upgrade path when a run exceeds ~2s: track
 * the per-iteration delta and require each rule body to bind at least one
 * pattern from it (semi-naive evaluation).
 */
import type { Quad, Term } from "oxigraph";
import { literal, namedNode, quad, Store } from "oxigraph";

import { query } from "../sparql/store";

import type { Rule, TemplatePattern, TemplateTerm } from "./rules";

export interface FixpointCaps {
  maxIterations: number;
  maxDerived: number;
}

export const CAPS: FixpointCaps = { maxIterations: 12, maxDerived: 20_000 };

export interface FiredFact {
  axiomIri: string;
  iteration: number;
  quad: Quad;
  premises: ReadonlyMap<string, Term>; // the SELECT binding row, raw Terms
}

/** Mirrors `sparql/branch.ts`'s `tripleKey`: kind + lexical for s, p, o
 *  joined with " ", including the object datatype and language. */
export function quadKey(q: Quad): string {
  const o = q.object;
  const datatype = o.termType === "Literal" ? o.datatype.value : "";
  const lang = o.termType === "Literal" ? o.language : "";
  const parts = [
    q.subject.termType,
    q.subject.value,
    q.predicate.value,
    o.termType,
    o.value,
    datatype,
    lang,
  ];
  return parts.join("\u0000");
}

function termFor(t: TemplateTerm, row: ReadonlyMap<string, Term>): Term {
  if (t.kind === "var") {
    const bound = row.get(t.name);
    if (bound === undefined) {
      throw new Error(
        `unbound template variable '?${t.name}': the monotonicity gate should have caught this`,
      );
    }
    return bound;
  }
  if (t.kind === "iri") return namedNode(t.value);
  if (t.lang !== undefined) return literal(t.value, t.lang);
  if (t.datatype !== undefined) return literal(t.value, namedNode(t.datatype));
  return literal(t.value);
}

/** Substitutes row bindings into parsed template patterns. Throws if a
 *  template var is unbound (the gate guarantees it never is — a real bug,
 *  not a data shape). A pattern whose *instantiated* subject/predicate/
 *  object would be structurally invalid RDF is silently OMITTED instead —
 *  same as SPARQL 1.1 CONSTRUCT (§18.3.2), which drops a triple rather than
 *  failing the whole solution. This matters for real data: a rule like OWL
 *  RL's prp-inv1/prp-symp binds its derived subject from an *object*
 *  position (`?x ?p ?y` construct `?y ?q ?x`), and real data can put a
 *  literal there — one malformed row must not crash an entire run over
 *  otherwise-valid facts. */
export function instantiate(
  patterns: readonly TemplatePattern[],
  row: ReadonlyMap<string, Term>,
  graph: string,
): Quad[] {
  const out: Quad[] = [];
  for (const p of patterns) {
    const s = termFor(p.s, row);
    const pred = termFor(p.p, row);
    const o = termFor(p.o, row);
    if (s.termType !== "NamedNode" && s.termType !== "BlankNode") continue;
    if (pred.termType !== "NamedNode") continue;
    if (
      o.termType === "Variable" ||
      o.termType === "Quad" ||
      o.termType === "DefaultGraph"
    ) {
      continue;
    }
    out.push(quad(s, pred, o, namedNode(graph)));
  }
  return out;
}

/** Instantiates and dedupes one rule's rows against `seen`, appending newly
 *  fired facts to `fired`. Returns true once `total` (by reference via the
 *  returned count) exceeds `maxDerived`, so the caller can bail early. */
function fireRows(
  rule: Rule,
  rows: readonly Map<string, Term>[],
  graph: string,
  seen: Set<string>,
  iteration: number,
  fired: FiredFact[],
  total: number,
  maxDerived: number,
): number {
  fireLoop: for (const row of rows) {
    for (const q of instantiate(rule.patterns, row, graph)) {
      const key = quadKey(q);
      if (seen.has(key)) continue;
      seen.add(key);
      fired.push({ axiomIri: rule.iri, iteration, quad: q, premises: row });
      total++;
      if (total > maxDerived) break fireLoop;
    }
  }
  return total;
}

/** ONE iteration, pure over its inputs. Composes per rule
 *  `SELECT * WHERE { GRAPH <graph> { body } }` and runs it with `query()`.
 *  Skips conclusions already in `seen`; mutates `seen` for the ones it
 *  fires. Stops early and reports capped once `derivedSoFar + fired.length`
 *  exceeds `maxDerived`. */
export function step(
  store: Store,
  graph: string,
  rules: readonly Rule[],
  seen: Set<string>,
  iteration: number,
  derivedSoFar: number,
  maxDerived: number,
): { fired: FiredFact[]; capped: boolean } {
  const fired: FiredFact[] = [];
  let total = derivedSoFar;
  for (const rule of rules) {
    const sparql = `${rule.parts.prologue} SELECT * WHERE { GRAPH <${graph}> { ${rule.parts.body} } }`;
    const rows = query(sparql, store);
    if (!Array.isArray(rows) || rows.length === 0) continue;
    total = fireRows(
      rule,
      rows as Map<string, Term>[],
      graph,
      seen,
      iteration,
      fired,
      total,
      maxDerived,
    );
    if (total > maxDerived) return { fired, capped: true };
  }
  return { fired, capped: false };
}

export interface FixpointResult {
  status: "done" | "capped";
  iterations: number;
  fired: FiredFact[];
}

/** Seeds `seen` from the store's existing quads under `graph`, then loops
 *  `step()`; after each iteration adds every fired quad back to the store
 *  UNDER `graph` — this is what makes multi-hop chaining work. Returns
 *  `capped` with NO partial-apply intent when either cap trips: the caller
 *  must not persist a capped run's facts as if the run completed. */
export function runFixpoint(
  store: Store,
  graph: string,
  rules: readonly Rule[],
  caps: FixpointCaps = CAPS,
): FixpointResult {
  if (!/^urn:weave:/.test(graph)) {
    throw new Error(
      `runFixpoint graph must be a server-minted urn:weave: iri, got '${graph}'`,
    );
  }
  const seen = new Set<string>();
  for (const q of store.match(null, null, null, namedNode(graph))) seen.add(quadKey(q));

  const allFired: FiredFact[] = [];
  let derivedSoFar = 0;
  for (let iteration = 1; iteration <= caps.maxIterations; iteration++) {
    const { fired, capped } = step(
      store,
      graph,
      rules,
      seen,
      iteration,
      derivedSoFar,
      caps.maxDerived,
    );
    if (capped) {
      return { status: "capped", iterations: iteration, fired: allFired };
    }
    if (fired.length === 0) {
      return { status: "done", iterations: iteration - 1, fired: allFired };
    }
    for (const f of fired) store.add(f.quad);
    allFired.push(...fired);
    derivedSoFar += fired.length;
  }
  // Exhausted maxIterations without reaching a fixpoint: treat as capped —
  // the same "no partial apply intent" contract as the maxDerived cap.
  return { status: "capped", iterations: caps.maxIterations, fired: allFired };
}
