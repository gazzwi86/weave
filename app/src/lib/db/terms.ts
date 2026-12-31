/**
 * Term interning against the shared global dictionary (.SPEC.md §7).
 *
 * `term_unique` is `UNIQUE NULLS NOT DISTINCT (kind, lexical, datatype_id, lang)`.
 * NULLS NOT DISTINCT is what makes the upsert work at all: under Postgres' default
 * NULL handling two rows of ('literal', 'x', NULL, NULL) are *not* considered equal,
 * so ON CONFLICT would never fire for plain literals, IRIs or bnodes — every one of
 * which has NULLs in two of the four key columns — and the dictionary would grow a
 * duplicate row per intern. With NULLS NOT DISTINCT the whole 4-tuple compares by
 * value, so ON CONFLICT covers every term kind. The matching JS-side comparison is
 * `keyOf`, and the SQL-side one is `IS NOT DISTINCT FROM`.
 *
 * Bigint ids come back from `pg` as strings and stay strings here: they are opaque
 * handles that only ever go back into a query as parameters, and Number() would
 * silently lie past 2^53.
 */
import type { Executor } from "./pool";

export const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";

export type Term =
  | { kind: "iri"; value: string }
  | { kind: "bnode"; value: string }
  | { kind: "literal"; value: string; datatype?: string; lang?: string };

/** A term flattened into its four dictionary key columns. */
export interface TermTuple {
  kind: number; // 0 iri | 1 bnode | 2 literal
  lexical: string;
  datatypeId: string | null;
  lang: string | null;
}

interface TermRow {
  id: string;
  kind: number;
  lexical: string;
  datatype_id: string | null;
  lang: string | null;
}

const KIND_CODE = { iri: 0, bnode: 1, literal: 2 } as const;

/** Unit Separator — legal in neither an IRI, a language tag, nor a bigint id. */
const SEP = String.fromCharCode(31);

/**
 * Canonical key for a tuple, matching `term_unique`'s NULLS NOT DISTINCT semantics:
 * NULL is a value here, not an unknown. `IS NOT DISTINCT FROM` is the SQL twin.
 */
export function keyOf(t: TermTuple): string {
  return [t.kind, t.lexical, t.datatypeId ?? "", t.lang ?? ""].join(SEP);
}

function rowKey(r: TermRow): string {
  return keyOf({
    kind: r.kind,
    lexical: r.lexical,
    datatypeId: r.datatype_id,
    lang: r.lang,
  });
}

/**
 * No term has id 0 (BIGSERIAL starts at 1), so a literal whose datatype IRI is not
 * in the dictionary matches nothing — instead of quietly degrading into a lookup for
 * the plain literal of the same lexical form, which is a different term.
 */
const NO_SUCH_TERM = "0";

/**
 * Flattens a term to its dictionary columns. `datatypeIds` maps datatype IRIs to
 * already-resolved term ids.
 *
 * ponytail: `"x"` and `"x"^^xsd:string` canonicalise to the SAME row (datatype
 * NULL), per RDF 1.1 §3.3 where a simple literal *is* an xsd:string. Without this
 * the dictionary keeps two rows for one term and stops deduplicating — the same
 * failure the NULLS NOT DISTINCT comment in the migration is guarding against.
 * Ceiling: an explicit `^^xsd:string` does not survive a round trip. Upgrade path if
 * a serialiser ever needs it back: store the datatype and canonicalise at compare
 * time instead.
 */
export function termTuple(
  term: Term,
  datatypeIds: ReadonlyMap<string, string>,
): TermTuple {
  if (term.kind !== "literal") {
    return {
      kind: KIND_CODE[term.kind],
      lexical: term.value,
      datatypeId: null,
      lang: null,
    };
  }
  // RDF 1.1: a language-tagged literal is rdf:langString; never lang AND datatype.
  if (term.lang !== undefined) {
    return { kind: 2, lexical: term.value, datatypeId: null, lang: term.lang };
  }
  const plain = term.datatype === undefined || term.datatype === XSD_STRING;
  const datatypeId = plain ? null : (datatypeIds.get(term.datatype ?? "") ?? null);
  return { kind: 2, lexical: term.value, datatypeId, lang: null };
}

/** The custom datatype IRIs that must be resolved before the literals using them. */
export function datatypeIris(terms: readonly Term[]): string[] {
  const custom = terms.flatMap((t) =>
    t.kind === "literal" &&
    t.lang === undefined &&
    t.datatype !== undefined &&
    t.datatype !== XSD_STRING
      ? [t.datatype]
      : [],
  );
  return [...new Set(custom)];
}

/** Splits tuples into the four parallel arrays the SQL below unnests. */
export function tupleColumns(
  tuples: readonly TermTuple[],
): [number[], string[], (string | null)[], (string | null)[]] {
  return [
    tuples.map((t) => t.kind),
    tuples.map((t) => t.lexical),
    tuples.map((t) => t.datatypeId),
    tuples.map((t) => t.lang),
  ];
}

const UNNEST_TUPLES = `unnest($1::smallint[], $2::text[], $3::bigint[], $4::text[])`;

const SELECT_TERMS = `
  SELECT t.id, t.kind, t.lexical, t.datatype_id, t.lang
  FROM ${UNNEST_TUPLES} AS i(kind, lexical, datatype_id, lang)
  JOIN term t
    ON t.kind = i.kind
   AND t.lexical = i.lexical
   AND t.datatype_id IS NOT DISTINCT FROM i.datatype_id
   AND t.lang IS NOT DISTINCT FROM i.lang`;

const INSERT_TERMS = `
  INSERT INTO term (kind, lexical, datatype_id, lang)
  SELECT kind, lexical, datatype_id, lang
  FROM ${UNNEST_TUPLES} AS i(kind, lexical, datatype_id, lang)
  ON CONFLICT ON CONSTRAINT term_unique DO NOTHING
  RETURNING id, kind, lexical, datatype_id, lang`;

async function runTermQuery(
  x: Executor,
  sql: string,
  tuples: readonly TermTuple[],
): Promise<Map<string, string>> {
  const { rows } = await x.query<TermRow>(sql, tupleColumns(tuples));
  return new Map(rows.map((r) => [rowKey(r), r.id]));
}

function idOrThrow(ids: ReadonlyMap<string, string>, t: TermTuple): string {
  const id = ids.get(keyOf(t));
  if (id === undefined) throw new Error(`term not interned: ${t.lexical}`);
  return id;
}

/** Code-unit order, so every process sorts keys identically (no locale). */
function byKey(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Get-or-create, concurrency-safe. `INSERT ... ON CONFLICT DO NOTHING` can return
 * nothing for a row a concurrent transaction committed *while* this statement ran:
 * our snapshot predates that commit, so the conflicting row is invisible to us. The
 * final lookup is a SEPARATE statement precisely so READ COMMITTED gives it a fresh
 * snapshot in which that row does exist. A CTE could not fix this — it would share
 * the snapshot.
 *
 * DO NOTHING rather than `DO UPDATE ... RETURNING id`: DO UPDATE takes a row lock
 * held until commit, and every quad write interns the same graph IRI, so concurrent
 * writers would all serialise on one hot dictionary row.
 */
async function resolveTuples(x: Executor, tuples: TermTuple[]): Promise<string[]> {
  const unique = [...new Map(tuples.map((t) => [keyOf(t), t])).values()];
  const ids = await runTermQuery(x, SELECT_TERMS, unique);
  // Sorted by key so every concurrent writer inserts new terms in the same order:
  // two transactions inserting overlapping keys in opposite orders each wait on
  // the other's uncommitted unique key, which Postgres reports as a deadlock.
  let missing = unique
    .filter((t) => !ids.has(keyOf(t)))
    .sort((a, b) => byKey(keyOf(a), keyOf(b)));
  if (missing.length > 0) {
    for (const [k, v] of await runTermQuery(x, INSERT_TERMS, missing)) ids.set(k, v);
    missing = missing.filter((t) => !ids.has(keyOf(t)));
    if (missing.length > 0) {
      for (const [k, v] of await runTermQuery(x, SELECT_TERMS, missing)) ids.set(k, v);
    }
  }
  return tuples.map((t) => idOrThrow(ids, t));
}

type Resolver = (x: Executor, terms: readonly Term[]) => Promise<(string | null)[]>;

/** Resolves datatype IRIs first, then flattens every term to its tuple. */
async function tuplesFor(
  x: Executor,
  terms: readonly Term[],
  resolve: Resolver,
): Promise<TermTuple[]> {
  const iris = datatypeIris(terms);
  const ids = iris.length === 0 ? [] : await resolve(x, iris.map(asIri));
  const byIri = new Map<string, string>(
    iris.map((iri, i) => [iri, ids[i] ?? NO_SUCH_TERM]),
  );
  return terms.map((t) => termTuple(t, byIri));
}

function asIri(value: string): Term {
  return { kind: "iri", value };
}

/** Get-or-create ids for `terms`, in input order. One round trip in the warm case. */
export async function internTerms(
  x: Executor,
  terms: readonly Term[],
): Promise<string[]> {
  if (terms.length === 0) return [];
  return resolveTuples(x, await tuplesFor(x, terms, internTerms));
}

export async function internTerm(x: Executor, term: Term): Promise<string> {
  const [id] = await internTerms(x, [term]);
  return id;
}

/** Read-only counterpart: `null` where the term is not in the dictionary. */
export async function lookupTermIds(
  x: Executor,
  terms: readonly Term[],
): Promise<(string | null)[]> {
  if (terms.length === 0) return [];
  const tuples = await tuplesFor(x, terms, lookupTermIds);
  const found = await runTermQuery(x, SELECT_TERMS, tuples);
  return tuples.map((t) => found.get(keyOf(t)) ?? null);
}

/** Rebuilds a `Term` from the dictionary columns of a joined row. */
export function toTerm(
  kind: number,
  lexical: string,
  datatype: string | null,
  lang: string | null,
): Term {
  if (kind === 0) return { kind: "iri", value: lexical };
  if (kind === 1) return { kind: "bnode", value: lexical };
  if (lang !== null) return { kind: "literal", value: lexical, lang };
  if (datatype !== null) return { kind: "literal", value: lexical, datatype };
  return { kind: "literal", value: lexical };
}
