/**
 * Glossary slice. Terms are SKOS concepts in the graph, not a table: the seeder
 * writes `skos:Concept` + prefLabel/definition/altLabel/broader/narrower/related
 * and `weave:describes` links to entities, and this reads them back.
 *
 * Coverage gaps are the entities NO concept describes — a NOT EXISTS over the same
 * quads, so the number can never disagree with the terms rendered beside it (§4).
 */
import { addQuads, type Triple } from "../db/quads";
import { getPool, withTransaction, type Executor } from "../db/pool";
import { projectWrite } from "../sparql/sync";
import type { GlossaryResponse, Term } from "../schemas/terms";
import { GRAPH_PIVOT, MAIN_GRAPH, iri, lit, slug, B, RDF, SKOS, W } from "./triples";

const TERMS = `
  tlink AS (
    SELECT e.s, e.p, jsonb_agg(t.v->>'${SKOS}prefLabel' ORDER BY t.v->>'${SKOS}prefLabel') AS names
    FROM q e JOIN subj t ON t.s = e.o
    WHERE e.p IN ('${SKOS}narrower', '${SKOS}related')
    GROUP BY e.s, e.p
  ),
  tent AS (
    SELECT e.s, jsonb_agg(n.id ORDER BY n.id) AS ids
    FROM q e JOIN nodes n ON n.iri = e.o
    WHERE e.p = '${W}describes'
    GROUP BY e.s
  ),
  terms AS (
    SELECT c.v->>'${SKOS}prefLabel' AS name,
           jsonb_build_object(
             'term', c.v->>'${SKOS}prefLabel',
             'definition', c.v->>'${SKOS}definition',
             'aka', COALESCE(c.vs->'${SKOS}altLabel', '[]'::jsonb),
             'broader', COALESCE(b.v->>'${SKOS}prefLabel', ''),
             'narrower', COALESCE(nar.names, '[]'::jsonb),
             'related', COALESCE(rel.names, '[]'::jsonb),
             'entities', COALESCE(ent.ids, '[]'::jsonb),
             'status', c.v->>'${W}status'
           ) AS term
    FROM subj c
    LEFT JOIN subj b ON b.s = c.v->>'${SKOS}broader'
    LEFT JOIN tlink nar ON nar.s = c.s AND nar.p = '${SKOS}narrower'
    LEFT JOIN tlink rel ON rel.s = c.s AND rel.p = '${SKOS}related'
    LEFT JOIN tent ent ON ent.s = c.s
    WHERE c.v->>'${RDF}type' = '${SKOS}Concept'
  )`;

const GLOSSARY_SQL = `
  WITH ${GRAPH_PIVOT}, ${TERMS}
  SELECT jsonb_build_object(
    'terms', COALESCE((SELECT jsonb_agg(term ORDER BY lower(name)) FROM terms), '[]'::jsonb),
    'gaps', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'kind', n.kind) ORDER BY n.id)
      FROM nodes n
      WHERE NOT EXISTS (SELECT 1 FROM q e WHERE e.p = '${W}describes' AND e.o = n.iri)
    ), '[]'::jsonb)
  ) AS slice`;

/** Glossary page: every term plus the entities no term covers. */
export async function glossarySlice(x: Executor = getPool()): Promise<GlossaryResponse> {
  const { rows } = await x.query<{ slice: GlossaryResponse }>(GLOSSARY_SQL, [MAIN_GRAPH]);
  return rows[0].slice;
}

const EXISTS_SQL = `
  SELECT 1
  FROM quad qd
  JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
  JOIN term pt ON pt.id = qd.p AND pt.lexical = '${SKOS}prefLabel'
  JOIN term ot ON ot.id = qd.o AND lower(ot.lexical) = lower($2)
  LIMIT 1`;

// A term links to entities by node id, and a node's IRI is only knowable from the
// graph — so the ids are resolved here rather than assembled from a naming rule that
// would silently write links to entities that do not exist.
const NODE_IRIS_SQL = `
  SELECT st.lexical AS iri
  FROM quad qd
  JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
  JOIN term pt ON pt.id = qd.p AND pt.lexical = '${W}nodeId'
  JOIN term ot ON ot.id = qd.o AND ot.lexical = ANY ($2::text[])
  JOIN term st ON st.id = qd.s`;

/** The triples one glossary term is made of — the inverse of `seed.mjs`'s. */
export function termTriples(term: Term): Triple[] {
  const s = iri(`${B}term/${slug(term.term)}`);
  const concept = (name: string): ReturnType<typeof iri> =>
    iri(`${B}term/${slug(name)}`);
  const triples: Triple[] = [
    { s, p: iri(`${RDF}type`), o: iri(`${SKOS}Concept`) },
    { s, p: iri(`${SKOS}prefLabel`), o: lit(term.term) },
    { s, p: iri(`${SKOS}definition`), o: lit(term.definition) },
    { s, p: iri(`${W}status`), o: lit(term.status) },
    ...term.aka.map((a) => ({ s, p: iri(`${SKOS}altLabel`), o: lit(a) })),
    ...term.narrower.map((n) => ({ s, p: iri(`${SKOS}narrower`), o: concept(n) })),
    ...term.related.map((r) => ({ s, p: iri(`${SKOS}related`), o: concept(r) })),
  ];
  if (term.broader !== "") {
    triples.push({ s, p: iri(`${SKOS}broader`), o: concept(term.broader) });
  }
  return triples;
}

/**
 * Drafts a term. Returns `null` when one already exists under that label — the
 * route turns that into the 409 the contract promises.
 *
 * The uniqueness check and the write share one transaction, so two concurrent
 * drafts of the same word cannot both pass the check; the loser sees the conflict.
 */
export async function createTerm(term: Term): Promise<Term | null> {
  const created = await withTransaction(async (tx) => {
    const clash = await tx.query(EXISTS_SQL, [MAIN_GRAPH, term.term]);
    if (clash.rowCount !== null && clash.rowCount > 0) return null;
    const linked = await tx.query<{ iri: string }>(NODE_IRIS_SQL, [
      MAIN_GRAPH,
      term.entities,
    ]);
    const s = iri(`${B}term/${slug(term.term)}`);
    const describes = linked.rows.map((r) => ({
      s,
      p: iri(`${W}describes`),
      o: iri(r.iri),
    }));
    await addQuads(tx, MAIN_GRAPH, [...termTriples(term), ...describes]);
    return term;
  });
  // After the COMMIT, never inside it: the projection replays what is committed, and
  // a tick inside the transaction would publish quads a rollback could still take back.
  if (created !== null) await projectWrite();
  return created;
}
