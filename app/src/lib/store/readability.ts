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
 * "Square POS provides its functionality to Order placed". Falls back to
 * "\{s\} —\{p\}→ \{o\}" with local names when the predicate carries no template —
 * readable enough to review, and honest that the vocabulary lacks the template.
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
  if (template === undefined) {
    const verb = labels.get(claim.p) ?? localName(claim.p);
    return `${a} —${verb}→ ${b}`;
  }
  return template.replace("{A}", a).replace("{B}", b);
}
