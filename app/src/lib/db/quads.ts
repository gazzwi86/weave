/**
 * Quad read/write. Writes are graph-scoped (a named graph IS a branch, .SPEC.md §7).
 *
 * There is no "insert a quad" function. `addQuads`/`removeQuads` write the quad and
 * append to `change_log` in ONE statement, because a quad committed without its
 * change_log row is invisible to the oxigraph projection forever — the watermark
 * only ever replays `version >` the last version that store applied. One statement means
 * they cannot be separated, cannot be reordered, and cannot straddle a transaction
 * boundary; there is no caller discipline to forget.
 */
import { queryPage, type Page, type PageResult } from "./page.ts";
import type { Executor } from "./pool";
import { internTerm, internTerms, lookupTermIds, toTerm, type Term } from "./terms.ts";

export interface Triple {
  s: Term;
  p: Term;
  o: Term;
}

export interface Quad extends Triple {
  g: Term;
}

/** Wildcard where a position is omitted. */
export interface QuadPattern {
  g?: Term;
  s?: Term;
  p?: Term;
  o?: Term;
}

export function graphTerm(iri: string): Term {
  return { kind: "iri", value: iri };
}

/** Interleaves interned triple ids into the four parallel arrays the SQL unnests. */
export function quadColumns(
  graphId: string,
  tripleIds: readonly string[],
): [string[], string[], string[], string[]] {
  const g: string[] = [];
  const s: string[] = [];
  const p: string[] = [];
  const o: string[] = [];
  for (let i = 0; i + 2 < tripleIds.length; i += 3) {
    g.push(graphId);
    s.push(tripleIds[i]);
    p.push(tripleIds[i + 1]);
    o.push(tripleIds[i + 2]);
  }
  return [g, s, p, o];
}

const UNNEST_QUADS = `unnest($1::bigint[], $2::bigint[], $3::bigint[], $4::bigint[])`;

// One statement: the quad change and its change_log row commit together or not at
// all. Re-adding an existing quad inserts nothing and therefore logs nothing, which
// is correct — the projection has already seen it.
const ADD_QUADS = `
  WITH ins AS (
    INSERT INTO quad (g, s, p, o)
    SELECT g, s, p, o FROM ${UNNEST_QUADS} AS t(g, s, p, o)
    ON CONFLICT DO NOTHING
    RETURNING g, s, p, o
  )
  INSERT INTO change_log (op, g, s, p, o) SELECT 0, g, s, p, o FROM ins`;

// USING + unnest rather than a row-wise IN (...) so the delete drives off the
// (g, s, p, o) primary key.
const REMOVE_QUADS = `
  WITH del AS (
    DELETE FROM quad q
    USING ${UNNEST_QUADS} AS t(g, s, p, o)
    WHERE q.g = t.g AND q.s = t.s AND q.p = t.p AND q.o = t.o
    RETURNING q.g, q.s, q.p, q.o
  )
  INSERT INTO change_log (op, g, s, p, o) SELECT 1, g, s, p, o FROM del`;

async function applyQuads(
  x: Executor,
  sql: string,
  graph: string,
  triples: readonly Triple[],
): Promise<number> {
  if (triples.length === 0) return 0;
  const graphId = await internTerm(x, graphTerm(graph));
  // ponytail: a remove interns terms it may never have seen, so deleting a
  // nonexistent quad can leave orphan dictionary rows. Harmless (the dictionary is
  // append-only by design and shared across branches) and it keeps one code path.
  // Upgrade path if dictionary growth ever matters: lookupTermIds + bail on null.
  const tripleIds = await internTerms(
    x,
    triples.flatMap((t) => [t.s, t.p, t.o]),
  );
  const result = await x.query(sql, quadColumns(graphId, tripleIds));
  return result.rowCount ?? 0;
}

/** Adds quads to `graph` and appends one `change_log` row per quad actually added. */
export function addQuads(
  x: Executor,
  graph: string,
  triples: readonly Triple[],
): Promise<number> {
  return applyQuads(x, ADD_QUADS, graph, triples);
}

/** Deletes quads from `graph` and appends one `change_log` row per quad removed. */
export function removeQuads(
  x: Executor,
  graph: string,
  triples: readonly Triple[],
): Promise<number> {
  return applyQuads(x, REMOVE_QUADS, graph, triples);
}

// Column names come from this frozen list, never from caller input.
const QUAD_COLUMNS = ["g", "s", "p", "o"] as const;

/**
 * Builds the WHERE for a pattern. Bound positions become `q.<col> = $n`; wildcards
 * are omitted entirely rather than written as `($n IS NULL OR q.g = $n)`, which
 * would defeat the (g, s, p, o) PK and the quad_gpos / quad_o indexes.
 *
 * A `null` id means "bound to a term that is not in the dictionary" — nothing can
 * match, and the caller short-circuits.
 */
export function quadWhere(ids: readonly (string | null | undefined)[]): {
  sql: string;
  params: string[];
} {
  const params: string[] = [];
  const clauses = QUAD_COLUMNS.flatMap((col, i) => {
    const id = ids[i];
    if (id === null || id === undefined) return [];
    params.push(id);
    return [`q.${col} = $${String(params.length)}`];
  });
  return { sql: clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`, params };
}

interface QuadRow {
  g_kind: number;
  g_lexical: string;
  s_kind: number;
  s_lexical: string;
  p_kind: number;
  p_lexical: string;
  o_kind: number;
  o_lexical: string;
  o_datatype: string | null;
  o_lang: string | null;
}

// Only the object position can be a literal, so exactly one datatype join is needed.
// ORDER BY is the full PK: a partial order lets rows move between pages.
const matchSql = (where: string): string => `
  SELECT gt.kind AS g_kind, gt.lexical AS g_lexical,
         st.kind AS s_kind, st.lexical AS s_lexical,
         pt.kind AS p_kind, pt.lexical AS p_lexical,
         ot.kind AS o_kind, ot.lexical AS o_lexical,
         dt.lexical AS o_datatype, ot.lang AS o_lang
  FROM quad q
  JOIN term gt ON gt.id = q.g
  JOIN term st ON st.id = q.s
  JOIN term pt ON pt.id = q.p
  JOIN term ot ON ot.id = q.o
  LEFT JOIN term dt ON dt.id = ot.datatype_id
  ${where}
  ORDER BY q.g, q.s, q.p, q.o`;

export function rowToQuad(r: QuadRow): Quad {
  return {
    g: toTerm(r.g_kind, r.g_lexical, null, null),
    s: toTerm(r.s_kind, r.s_lexical, null, null),
    p: toTerm(r.p_kind, r.p_lexical, null, null),
    o: toTerm(r.o_kind, r.o_lexical, r.o_datatype, r.o_lang),
  };
}

/**
 * Pattern match with any of g/s/p/o bound or wildcard, returning resolved terms and
 * the total from the same scan.
 */
export async function matchQuads(
  x: Executor,
  pattern: QuadPattern,
  page: Page,
): Promise<PageResult<Quad>> {
  const bound = QUAD_COLUMNS.map((c) => pattern[c]);
  const ids = await lookupTermIds(
    x,
    bound.filter((t) => t !== undefined),
  );
  // Re-spread the looked-up ids back over the four positions.
  let next = 0;
  const byPosition = bound.map((t) => (t === undefined ? undefined : ids[next++]));
  if (byPosition.includes(null)) return { rows: [], total: 0 };
  const { sql, params } = quadWhere(byPosition);
  const result = await queryPage<QuadRow>(x, matchSql(sql), params, page);
  return { rows: result.rows.map(rowToQuad), total: result.total };
}
