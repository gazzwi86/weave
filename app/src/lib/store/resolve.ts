/**
 * The entity-resolution seam (axioms-and-reasoner.md §19.8 task 3).
 *
 * `lookupByLabel`/`lookupDefined`/`resolveEntity` used to exist as two
 * character-identical copies: `ingest/extract.ts` and `interviews/engine.ts`
 * (the latter's own comment said "mirrors src/lib/ingest/extract.ts"). One
 * seam now, both callers import it. `insights/suggest.ts`'s `resolveChange`
 * is a DIFFERENT shape (in-memory evidence pack, no SQL) and stays where it
 * is — not a third copy of this.
 */
import type { Executor } from "../db/pool";

import { B, MAIN_GRAPH, RDFS, slug } from "./triples";

/** A subject by its `rdfs:label`, case-insensitive, in the main graph. */
export async function lookupByLabel(x: Executor, label: string): Promise<string | null> {
  const { rows } = await x.query<{ iri: string }>(
    `SELECT st.lexical AS iri
     FROM quad q
     JOIN term gt ON gt.id = q.g AND gt.lexical = $1
     JOIN term pt ON pt.id = q.p AND pt.lexical = $2
     JOIN term ot ON ot.id = q.o AND lower(ot.lexical) = lower($3)
     JOIN term st ON st.id = q.s
     LIMIT 1`,
    [MAIN_GRAPH, `${RDFS}label`, label],
  );
  return rows[0]?.iri ?? null;
}

/** A labelled subject that ALSO carries `markerPredicate` — "is this a kind/connector". */
export async function lookupDefined(
  x: Executor,
  label: string,
  markerPredicate: string,
): Promise<string | null> {
  const { rows } = await x.query<{ iri: string }>(
    `SELECT st.lexical AS iri
     FROM quad q
     JOIN term gt ON gt.id = q.g AND gt.lexical = $1
     JOIN term pt ON pt.id = q.p AND pt.lexical = $2
     JOIN term ot ON ot.id = q.o AND lower(ot.lexical) = lower($3)
     JOIN term st ON st.id = q.s
     JOIN quad marker ON marker.s = q.s AND marker.g = q.g
     JOIN term markerP ON markerP.id = marker.p AND markerP.lexical = $4
     LIMIT 1`,
    [MAIN_GRAPH, `${RDFS}label`, label, markerPredicate],
  );
  return rows[0]?.iri ?? null;
}

/** Existing entity by label, or the stable IRI a new one gets — proposals.ts's own scheme. */
export async function resolveEntity(
  x: Executor,
  label: string,
  kind: string,
): Promise<string> {
  const found = await lookupByLabel(x, label);
  return found ?? `${B}${slug(kind)}/${slug(label)}`;
}
