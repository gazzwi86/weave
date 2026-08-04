/**
 * The `axiom.propose` pre-scoring gate (axioms-and-reasoner.md §9, §19.8 task 4).
 *
 * Mirrors `ingest/extract.ts`'s `scoreCandidate`: nothing drafted here is ever
 * applied to the graph directly, and a candidate this module cannot trust never
 * reaches a steward as pending. The difference from `ingest.extract` is WHAT
 * "cannot trust" means for an axiom: a fact candidate is untrustworthy when it
 * names an undefined kind/connector or an unverifiable quote; an AXIOM candidate
 * is untrustworthy for those same reasons AND when it does not compile — a
 * SHACL shape the engine cannot parse, or a derivation rule that is not
 * monotone. Compiled by the REAL engine (`lib/shacl` over oxigraph,
 * `lib/reason/monotonic.ts`), never mocked: "cannot execute" must mean the
 * same thing here as it does at review time.
 *
 * `derives nothing on the current graph` is a FLAG, not a reject: a
 * forward-looking rule (a policy for data that does not exist yet) can be
 * correct, but the steward must be told, not have the candidate hidden.
 */
import { namedNode, parse, quad, Store } from "oxigraph";
import { z } from "zod";

import { captureAnchor } from "@/lib/annotation/anchor";
import type { Executor } from "@/lib/db/pool";
import { assertMonotonic, MonotonicityError } from "@/lib/reason/monotonic";
import { RuleParseError } from "@/lib/reason/rules";
import { skolemise, SkolemError } from "@/lib/rdf/skolem";
import { ShaclError, parseShapes, type CompiledShape } from "@/lib/shacl";
import { query } from "@/lib/sparql/store";
import { loadGraph } from "@/lib/sparql/branch";
import { MAIN_GRAPH, RDF } from "@/lib/store/triples";

const SH = "http://www.w3.org/ns/shacl#";

/** A candidate never actually staged as a graph write; the RDF the drafted
 *  body would compile to lives only in memory during the compile gate. */
const CANDIDATE_GRAPH = "urn:weave:axiom:candidate";

export const AxiomCandidateSchema = z.object({
  kind: z.enum(["check", "derivation", "vocabulary"]),
  label: z.string().min(1),
  body: z.string().min(1),
  quote: z.string().min(1),
  confidence: z.number().min(0).max(1),
  unknown_type: z.string().optional(),
});
export type AxiomCandidate = z.infer<typeof AxiomCandidateSchema>;

export const AxiomProposalSchema = z.object({
  axioms: z.array(AxiomCandidateSchema),
});

export type AxiomOutcomeStatus = "pending" | "rejected";

export interface AxiomOutcome {
  status: AxiomOutcomeStatus;
  candidate: AxiomCandidate;
  /** Why it was rejected, or why a pending candidate is flagged — null for an
   *  ordinary pending candidate with nothing to tell the steward. */
  reviewNote: string | null;
  /** True only for the "derives/matches/catches nothing yet" case: pending,
   *  but the steward should know before spending review budget on it. */
  flagged: boolean;
}

function reject(candidate: AxiomCandidate, reviewNote: string): AxiomOutcome {
  return { status: "rejected", candidate, reviewNote, flagged: false };
}

function flag(candidate: AxiomCandidate, reviewNote: string): AxiomOutcome {
  return { status: "pending", candidate, reviewNote, flagged: true };
}

function pending(candidate: AxiomCandidate): AxiomOutcome {
  return { status: "pending", candidate, reviewNote: null, flagged: false };
}

/**
 * SHACL Turtle → `CompiledShape[]`, via the SAME parse-skolemise-parseShapes
 * path `renderShapeToQuads`/`parseShapes` use for a real seeded shape
 * (shacl/render.ts, shacl/parse.ts) — a candidate this cannot compile is not
 * a shape the validator could ever run.
 */
function compileCheckShapes(body: string): CompiledShape[] {
  const quads = parse(body, { format: "text/turtle", base_iri: MAIN_GRAPH });
  const root = quads.find(
    (q) => q.predicate.value === `${RDF}type` && q.object.value === `${SH}NodeShape`,
  );
  if (root === undefined) {
    throw new ShaclError("no sh:NodeShape found in the drafted body");
  }
  const skolemised = skolemise(quads, root.subject.value);
  const store = new Store();
  const g = namedNode(CANDIDATE_GRAPH);
  for (const q of skolemised) store.add(quad(q.subject, q.predicate, q.object, g));
  return parseShapes(store);
}

/** Just a parse: an OWL vocabulary axiom has no shape/monotonicity compiler
 *  of its own, so "compiles" means "is well-formed RDF" — the real oxigraph
 *  Turtle parser, not a hand-rolled check. */
function compileVocabulary(body: string): void {
  parse(body, { format: "text/turtle", base_iri: MAIN_GRAPH });
}

/**
 * How many rows the candidate would catch on the CURRENT graph: derivation
 * rows the CONSTRUCT body's WHERE matches; check-shape instances of its
 * target kind; vocabulary axioms have no such preview (always non-zero) —
 * ponytail: revisit with a real `catchesFor`-style count
 * (store/ontology.ts's vocabularyAxioms) if a vocabulary candidate ever
 * needs the same "forward-looking" flag a check/derivation gets.
 */
async function previewDerivations(x: Executor, c: AxiomCandidate): Promise<number> {
  if (c.kind === "derivation") {
    const parts = assertMonotonic(c.body);
    const store = await loadGraph(x, MAIN_GRAPH);
    const sparql = `${parts.prologue} SELECT * WHERE { GRAPH <${MAIN_GRAPH}> { ${parts.body} } }`;
    const rows = query(sparql, store);
    return Array.isArray(rows) ? rows.length : 0;
  }
  if (c.kind === "check") {
    const { targetClass, countTargets } = await import("@/lib/shacl/validate");
    const shapes = compileCheckShapes(c.body);
    if (shapes.length === 0) return 0;
    const [shape] = shapes;
    const store = await loadGraph(x, MAIN_GRAPH);
    const cls = targetClass(store, MAIN_GRAPH, shape.targetKind);
    return countTargets(store, MAIN_GRAPH, cls);
  }
  return 1; // vocabulary: no "derives nothing" concept, see doc comment above.
}

/**
 * Pre-scores ONE drafted axiom against the SHACL/monotonicity compilers —
 * the review-budget rule for axioms, mirroring `ingest/extract.ts`'s
 * `scoreCandidate`. A candidate referencing an undefined type, an
 * unverifiable quote, or a body that does not compile auto-rejects. A body
 * that compiles but catches nothing on the current graph is flagged, not
 * rejected: the steward decides, not the gate.
 */
export async function scoreAxiomCandidate(
  x: Executor,
  sourceText: string,
  c: AxiomCandidate,
): Promise<AxiomOutcome> {
  if (c.unknown_type !== undefined) {
    return reject(
      c,
      `References ${c.unknown_type}, which the ontology does not define — propose the type first.`,
    );
  }
  if (captureAnchor(sourceText, c.quote) === null) {
    return reject(c, "Quote not found verbatim in the source text — likely fabricated.");
  }

  try {
    if (c.kind === "check") compileCheckShapes(c.body);
    else if (c.kind === "derivation") assertMonotonic(c.body);
    else compileVocabulary(c.body);
  } catch (e) {
    if (
      e instanceof ShaclError ||
      e instanceof SkolemError ||
      e instanceof MonotonicityError ||
      e instanceof RuleParseError
    ) {
      return reject(c, `Does not compile: ${e.message}`);
    }
    // A raw oxigraph Turtle/SPARQL parse error, or a query-limits throw from
    // assertMonotonic's own `assertWithinLimits` call — same refusal, same
    // "loud, never guessed at" discipline as the named compiler errors above.
    return reject(c, `Does not compile: ${e instanceof Error ? e.message : String(e)}`);
  }

  let derived: number;
  try {
    derived = await previewDerivations(x, c);
  } catch (e) {
    return reject(
      c,
      `References a kind the ontology does not define: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  if (derived === 0) return flag(c, "Derives nothing on the current graph.");
  return pending(c);
}
