/**
 * Glossary slice. Terms are SKOS concepts in the graph, not a table: the seeder
 * writes `skos:Concept` + prefLabel/definition/altLabel/broader/narrower/related
 * and `weave:describes` links to entities, and this reads them back.
 *
 * Coverage gaps are the entities NO concept describes — a NOT EXISTS over the same
 * quads, so the number can never disagree with the terms rendered beside it (§4).
 */
import { addQuads, removeQuads, type Triple } from "../db/quads";
import { getPool, withTransaction, type Executor } from "../db/pool";
import { projectWrite } from "../sparql/sync";
import type { GlossaryResponse, Term } from "../schemas/terms";
import { GRAPH_PIVOT, MAIN_GRAPH, iri, lit, slug, B, RDF, SKOS, W } from "./triples";

/** Editable term fields — everything PATCH may change. `term`/`status` are immutable
 * here: renaming would move the term's IRI, and status only ever changes via confirm. */
export type TermPatch = Pick<
  Term,
  "definition" | "aka" | "broader" | "narrower" | "related" | "entities"
>;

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
  const concept = (name: string): ReturnType<typeof iri> => iri(`${B}term/${slug(name)}`);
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

const TERM_BY_NAME_SQL = `
  WITH ${GRAPH_PIVOT}, ${TERMS}
  SELECT term FROM terms WHERE name = $2`;

/** One term by its `skos:prefLabel`, or `null` — the same shape `glossarySlice` rows. */
export async function findTerm(
  name: string,
  x: Executor = getPool(),
): Promise<Term | null> {
  const { rows } = await x.query<{ term: Term }>(TERM_BY_NAME_SQL, [MAIN_GRAPH, name]);
  return rows[0]?.term ?? null;
}

/** The `weave:describes` triples one term's entity links resolve to. */
async function describesTriples(
  tx: Executor,
  name: string,
  entities: readonly string[],
): Promise<Triple[]> {
  const linked = await tx.query<{ iri: string }>(NODE_IRIS_SQL, [MAIN_GRAPH, entities]);
  const s = iri(`${B}term/${slug(name)}`);
  return linked.rows.map((r) => ({ s, p: iri(`${W}describes`), o: iri(r.iri) }));
}

/** A term's entity ids resolved to IRIs — same `NODE_IRIS_SQL` `termTriples`'s
 * write path already runs, read-side for `glossary_lookup` (mcp/tools.ts). */
export async function entityIrisFor(
  entities: readonly string[],
  x: Executor = getPool(),
): Promise<string[]> {
  if (entities.length === 0) return [];
  const { rows } = await x.query<{ iri: string }>(NODE_IRIS_SQL, [MAIN_GRAPH, entities]);
  return rows.map((r) => r.iri);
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

/**
 * Updates a term's editable fields. `null` when no term named `name` exists — the
 * route turns that into the 404 the contract promises.
 *
 * Full replace, not a diff: the old `termTriples` + `describes` set is removed and the
 * merged term's set is added back, inside one transaction — so a crash mid-update never
 * leaves half the old fact set and half the new one.
 */
export async function updateTerm(name: string, patch: TermPatch): Promise<Term | null> {
  const updated = await withTransaction(async (tx) => {
    const current = await findTerm(name, tx);
    if (current === null) return null;
    const merged: Term = { ...current, ...patch };
    const [oldDescribes, newDescribes] = await Promise.all([
      describesTriples(tx, name, current.entities),
      describesTriples(tx, name, merged.entities),
    ]);
    await removeQuads(tx, MAIN_GRAPH, [...termTriples(current), ...oldDescribes]);
    await addQuads(tx, MAIN_GRAPH, [...termTriples(merged), ...newDescribes]);
    return merged;
  });
  if (updated !== null) await projectWrite();
  return updated;
}

/**
 * Confirms a term: the human sign-off flipping `status` unconfirmed → published, and
 * nothing else — `TermPatch` deliberately excludes `status` (see its doc comment), so
 * this is the one place that writes it. `null` when no term named `name` exists — the
 * route turns that into the 404 the contract promises.
 *
 * Full replace like `updateTerm`, not a targeted triple swap: the `weave:status`
 * triple is one of `termTriples`'s set, so removing/re-adding the whole set keeps this
 * function trivial rather than teaching it to diff one field out of many.
 */
export async function confirmTerm(name: string): Promise<Term | null> {
  const confirmed = await withTransaction(async (tx) => {
    const current = await findTerm(name, tx);
    if (current === null) return null;
    const merged: Term = { ...current, status: "published" };
    await removeQuads(tx, MAIN_GRAPH, termTriples(current));
    await addQuads(tx, MAIN_GRAPH, termTriples(merged));
    return merged;
  });
  if (confirmed !== null) await projectWrite();
  return confirmed;
}

/**
 * Deletes a term: its own SKOS triples plus its `weave:describes` links. `false` when
 * no term named `name` exists.
 *
 * ponytail: leaves any OTHER term's `skos:broader/narrower/related` pointing at this
 * name dangling (a chip with nothing behind it) rather than cascading the edit into
 * every term that names it. Upgrade path if that shows up as confusing: sweep `terms`
 * for a matching relation value in the same transaction.
 */
export async function deleteTerm(name: string): Promise<boolean> {
  const deleted = await withTransaction(async (tx) => {
    const current = await findTerm(name, tx);
    if (current === null) return false;
    const describes = await describesTriples(tx, name, current.entities);
    await removeQuads(tx, MAIN_GRAPH, [...termTriples(current), ...describes]);
    return true;
  });
  if (deleted) await projectWrite();
  return deleted;
}
