/**
 * Code binding: `weave:path` on `artefact` (plan §19.8, Phase 5, the
 * code-binding half). A coding agent knows a file path, not an IRI, so
 * `bind_code` is the one hop from "the file I'm editing" into `constraints_for`.
 *
 * Cross-workspace vocabulary, minted under `weave:` (`weave:repoUrl`,
 * `weave:path`, `weave:symbol`) rather than the customer's `bellbird:`
 * namespace — same reasoning as `operationPolicy.ts`'s five predicates: this
 * matters to every workspace, not one customer's per-kind properties.
 *
 * Ruled 2026-08-03 (§18): no `repoUrl` input, no git integration, no symbol
 * parsing. Exact `weave:path` equality first; a suffix match only when exact
 * finds nothing, never a mix of both.
 */
import { getPool, type Executor } from "../db/pool";
import { MAIN_GRAPH, W } from "./triples";

interface BindRow {
  iri: string;
}

const EXACT_SQL = `
  SELECT st.lexical AS iri
  FROM quad q
  JOIN term gt ON gt.id = q.g AND gt.lexical = $1
  JOIN term pt ON pt.id = q.p AND pt.lexical = $2
  JOIN term ot ON ot.id = q.o AND ot.lexical = $3
  JOIN term st ON st.id = q.s
  ORDER BY st.lexical`;

const SUFFIX_SQL = `
  SELECT st.lexical AS iri
  FROM quad q
  JOIN term gt ON gt.id = q.g AND gt.lexical = $1
  JOIN term pt ON pt.id = q.p AND pt.lexical = $2
  JOIN term ot ON ot.id = q.o AND ot.lexical LIKE '%' || $3
  JOIN term st ON st.id = q.s
  ORDER BY st.lexical`;

/**
 * Every entity whose `weave:path` binds a file. Exact match wins outright: a
 * suffix match runs only when exact finds nothing, and then returns every
 * entity whose path ends with `path` — never a mix of both kinds of hit.
 */
export async function bindCode(path: string, x: Executor = getPool()): Promise<string[]> {
  const exact = await x.query<BindRow>(EXACT_SQL, [MAIN_GRAPH, `${W}path`, path]);
  if (exact.rows.length > 0) return exact.rows.map((r) => r.iri);
  const suffix = await x.query<BindRow>(SUFFIX_SQL, [MAIN_GRAPH, `${W}path`, path]);
  return suffix.rows.map((r) => r.iri);
}
