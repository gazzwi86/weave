/**
 * The readability layer (P5 decisions, 2026-07-30 — the 5-whys root fix):
 * a typed fact rendered as a plain-language sentence, DETERMINISTICALLY, through
 * the connector's own `weave:sentenceTemplate` and the subjects' labels. No LLM
 * paraphrase sits between the fact and the person confirming it — paraphrase
 * drift is exactly the fabrication channel the review exists to close.
 *
 * Every claim card — interview confirmation, ingest review, drift finding —
 * renders through here.
 */
import { getPool, type Executor } from "../db/pool";

import { MAIN_GRAPH } from "./triples";

const RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const TEMPLATE = "https://weave.io/ontology/sentenceTemplate";

const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const OWL = "http://www.w3.org/2002/07/owl#";
const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const SKOS_NS = "http://www.w3.org/2004/02/skos/core#";

/**
 * Deterministic sentences for the predicates the reasoner derives with
 * (axioms-and-reasoner.md §19.7 task 1). Consulted between the connector's
 * own `weave:sentenceTemplate` and the arrow fallback — never an LLM.
 *
 * `subClassOf`, `disjointWith`, `inverseOf`, `equivalentClass` are kept
 * BYTE-IDENTICAL to `VOCAB_SENTENCES` in `ui/templates/axioms/vocabularyDerive.ts`
 * (task instruction: "two spellings of one fact is the drift this table
 * exists to prevent, and the test asserts the overlap") — this outranks the
 * plan's own illustrative wording for those four entries, which drops the
 * trailing period and the "a" in disjointWith. Flagged in the phase report.
 */
export const PREDICATE_SENTENCES: Readonly<Partial<Record<string, string>>> = {
  [`${RDFS}subClassOf`]: "Every {A} is a {B}.",
  [`${RDF_NS}type`]: "{A} is a {B}",
  [`${RDFS}subPropertyOf`]: "Whenever {A} links two things, {B} links them too",
  [`${RDFS}domain`]: "Anything that has {A} is a {B}",
  [`${RDFS}range`]: "Anything reached by {A} is a {B}",
  [`${OWL}equivalentClass`]: "{A} and {B} name the same class.",
  [`${OWL}equivalentProperty`]: "{A} and {B} name the same property",
  [`${OWL}disjointWith`]: "Nothing is both {A} and {B}.",
  [`${OWL}propertyDisjointWith`]: "No two things are linked by both {A} and {B}",
  [`${OWL}inverseOf`]: "{A} is the inverse of {B}.",
  [`${OWL}sameAs`]: "{A} and {B} are the same thing",
  [`${SKOS_NS}broader`]: "{A} falls under {B}",
};

const LOOKUP_SQL = `
  SELECT st.lexical AS s, pt.lexical AS p, ot.lexical AS o
  FROM quad q
  JOIN term gt ON gt.id = q.g AND gt.lexical = '${MAIN_GRAPH}'
  JOIN term st ON st.id = q.s
  JOIN term pt ON pt.id = q.p AND pt.lexical IN ('${RDFS_LABEL}', '${TEMPLATE}')
  JOIN term ot ON ot.id = q.o
  WHERE st.lexical = ANY($1)`;

const localName = (iriOrText: string): string => {
  const cut = Math.max(iriOrText.lastIndexOf("/"), iriOrText.lastIndexOf("#"));
  return cut === -1 ? iriOrText : iriOrText.slice(cut + 1);
};

export interface ClaimTriple {
  s: string;
  p: string;
  /** Object IRI or literal text. */
  o: string;
}

/**
 * "Square POS provides its functionality to Order placed". A predicate must
 * carry a sentence template (the connector's own `weave:sentenceTemplate`,
 * or a builtin entry in `PREDICATE_SENTENCES`) before anything using it can
 * be confirmed — the panel's whole claim is plain English, and notation
 * (`A —verb→ B`) is exactly the fabrication channel it exists to close
 * (council remediation T10, finding 1). There is no arrow escape hatch.
 *
 * Old data can still carry a predicate nobody ever templated. That case
 * falls back to subject-verb-object word order using labels (or local
 * names) — "Square POS Serving Order placed" is a plain, if graceless,
 * English sentence a person can read; it is never rendered as notation.
 */
export async function renderClaimSentence(
  claim: ClaimTriple,
  x: Executor = getPool(),
): Promise<string> {
  const { rows } = await x.query<{ s: string; p: string; o: string }>(LOOKUP_SQL, [
    [claim.s, claim.p, claim.o],
  ]);
  const labels = new Map<string, string>();
  let template: string | undefined;
  for (const row of rows) {
    if (row.p === TEMPLATE && row.s === claim.p) template = row.o;
    if (row.p === RDFS_LABEL) labels.set(row.s, row.o);
  }
  const a = labels.get(claim.s) ?? localName(claim.s);
  const b = labels.get(claim.o) ?? localName(claim.o);
  const resolved = template ?? PREDICATE_SENTENCES[claim.p];
  if (resolved === undefined) {
    const verb = labels.get(claim.p) ?? localName(claim.p);
    return `${a} ${verb} ${b}`;
  }
  return resolved.replace("{A}", a).replace("{B}", b);
}
