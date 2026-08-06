/**
 * Version history — "show me what the model said in March", answered from data.
 *
 * A version is no longer a tag over a mutable graph. `model_version.change_log_version`
 * (migrations/0031) records where in the append-only `change_log` the version was cut,
 * and everything here reads history back from that watermark. There is no snapshot
 * graph and no authored diff table: the log is the history, because `addQuads`/
 * `removeQuads` (db/quads.ts) write the quad and its log row in one statement and
 * nothing writes to `quad` around them. 0031's header argues replay against copy.
 *
 * Both reads run BACKWARDS from the materialised present, so the work is proportional
 * to what has changed since the version rather than to the size of the model.
 *
 * Derived facts are out of scope by construction: every query here is scoped to the
 * graph the version points at, and the reasoner writes to `urn:weave:graph:derived`.
 * A past state's inference is re-derived from that past state, never stored.
 */
import type { Executor } from "../db/pool";
import type { Triple } from "../db/quads";
import { toTerm, type Term } from "../db/terms";
import { B, RDF, RDFS, W } from "../iri";
import type { ModelVersion } from "../schemas/graph";
import type { TripleDiff } from "../schemas/proposals";

/**
 * The state of a version's graph, reconstructed from the present.
 *
 * For each quad touched after the watermark, its EARLIEST post-watermark event says
 * what it was before: an add means it did not exist yet, a delete means it did. Quads
 * with no post-watermark event are unchanged and pass through. That is the whole rule,
 * and `DISTINCT ON (s, p, o) ... ORDER BY version` is the whole implementation — a
 * quad added and removed ten times still resolves on its first event.
 */
const QUADS_AT_SQL = `
  WITH w AS (
    SELECT change_log_version AS v, graph_id AS g FROM model_version WHERE id = $1
  ),
  after AS (
    SELECT DISTINCT ON (c.s, c.p, c.o) c.s, c.p, c.o, c.op
    FROM change_log c JOIN w ON c.g = w.g AND c.version > w.v
    ORDER BY c.s, c.p, c.o, c.version
  ),
  hist AS (
    SELECT q.s, q.p, q.o FROM quad q JOIN w ON q.g = w.g
    WHERE NOT EXISTS (
      SELECT 1 FROM after a WHERE a.op = 0 AND a.s = q.s AND a.p = q.p AND a.o = q.o
    )
    UNION
    SELECT a.s, a.p, a.o FROM after a WHERE a.op = 1
  )
  SELECT st.kind AS s_kind, st.lexical AS s_lexical,
         pt.kind AS p_kind, pt.lexical AS p_lexical,
         ot.kind AS o_kind, ot.lexical AS o_lexical,
         dt.lexical AS o_datatype, ot.lang AS o_lang
  FROM hist h
  JOIN term st ON st.id = h.s
  JOIN term pt ON pt.id = h.p
  JOIN term ot ON ot.id = h.o
  LEFT JOIN term dt ON dt.id = ot.datatype_id
  ORDER BY st.lexical, pt.lexical, ot.lexical`;

interface TripleRow {
  s_kind: number;
  s_lexical: string;
  p_kind: number;
  p_lexical: string;
  o_kind: number;
  o_lexical: string;
  o_datatype: string | null;
  o_lang: string | null;
}

const rowToTriple = (r: TripleRow): Triple => ({
  s: toTerm(r.s_kind, r.s_lexical, null, null),
  p: toTerm(r.p_kind, r.p_lexical, null, null),
  o: toTerm(r.o_kind, r.o_lexical, r.o_datatype, r.o_lang),
});

/** Raised for a version id no `model_version` row carries — an unknown version reads
 *  as an empty graph otherwise, which is the one answer a history read must never give. */
export class UnknownVersionError extends Error {
  constructor(versionId: string) {
    super(`No published version "${versionId}"`);
    this.name = "UnknownVersionError";
  }
}

/** Every triple of a published version's graph, as it stood when that version was cut. */
export async function quadsAtVersion(x: Executor, versionId: string): Promise<Triple[]> {
  const known = await x.query(`SELECT 1 FROM model_version WHERE id = $1`, [versionId]);
  if (known.rows.length === 0) throw new UnknownVersionError(versionId);
  const { rows } = await x.query<TripleRow>(QUADS_AT_SQL, [versionId]);
  return rows.map(rowToTriple);
}

/**
 * Every net change to the main graph, bucketed by the version that published it.
 *
 * A change_log row belongs to the OLDEST version whose watermark is at or above it;
 * rows above every watermark are the unpublished changeset and bucket as `draft`. Net,
 * not raw: a triple added and deleted inside one version's range changed nothing, and
 * showing both lines would be noise dressed as history. The first and last op in the
 * range answer it — first op `delete` means it existed before, last op `add` means it
 * exists after — and a row survives only when those two disagree.
 *
 * Rows at or below the OLDEST watermark belong to no version, which is the honest
 * reading and not an off-by-one: the oldest version has nothing to be a diff against,
 * and the alternative charges it with every quad that predates recorded history — the
 * whole seeded model landing on v12 as if v12 had introduced it. It also makes the
 * seeded versions' shared watermark harmless: whichever of them wins the tie inherits
 * an empty range either way.
 */
const DIFF_ROWS_SQL = `
  WITH g AS (SELECT id FROM term WHERE kind = 0 AND lexical = $1),
  bucket AS (
    SELECT c.s, c.p, c.o, c.op, c.version,
           (SELECT m.id FROM model_version m
             WHERE m.change_log_version >= c.version
             ORDER BY m.change_log_version, m.id LIMIT 1) AS version_id
    FROM change_log c JOIN g ON c.g = g.id
    WHERE c.version > (SELECT COALESCE(min(change_log_version), 0) FROM model_version)
  ),
  net AS (
    SELECT COALESCE(version_id, 'draft') AS version_id, s, p, o,
           (array_agg(op ORDER BY version))[1] AS first_op,
           (array_agg(op ORDER BY version DESC))[1] AS last_op
    FROM bucket GROUP BY version_id, s, p, o
  )
  SELECT n.version_id, CASE WHEN n.last_op = 0 THEN 'add' ELSE 'del' END AS op,
         st.kind AS s_kind, st.lexical AS s_lexical,
         pt.kind AS p_kind, pt.lexical AS p_lexical,
         ot.kind AS o_kind, ot.lexical AS o_lexical,
         dt.lexical AS o_datatype, ot.lang AS o_lang
  FROM net n
  JOIN term st ON st.id = n.s
  JOIN term pt ON pt.id = n.p
  JOIN term ot ON ot.id = n.o
  LEFT JOIN term dt ON dt.id = ot.datatype_id
  WHERE (n.first_op = 1) <> (n.last_op = 0)
  ORDER BY n.version_id, st.lexical, pt.lexical, ot.lexical`;

export interface DiffRow extends TripleRow {
  version_id: string;
  op: "add" | "del";
}

const NAMESPACES: readonly (readonly [string, string])[] = [
  ["bellbird", B],
  ["weave", W],
  ["rdfs", RDFS],
  ["rdf", RDF],
];

/**
 * Display form of an IRI: the same `bellbird:kind/slug` CURIE the rest of the API
 * speaks (`lib/iri.ts`, `store/triples.ts`), not Turtle.
 *
 * ponytail: deliberately NOT `export/turtle.ts`'s `renderIri`. That one serves the
 * byte-exact export contract, so it refuses a slash in a local part and would render
 * every entity in the model as a full `<...>` IRI. This is a label in a drawer, and
 * the drawer's own `subjectName` splits it on the slash. Ceiling: the strings here are
 * not valid Turtle. Upgrade path if the drawer ever needs to be copy-pasteable RDF:
 * call the exporter's serializer instead and accept the longer lines.
 */
export function curie(iri: string): string {
  for (const [prefix, ns] of NAMESPACES) {
    if (iri.startsWith(ns)) return `${prefix}:${iri.slice(ns.length)}`;
  }
  return `<${iri}>`;
}

/** Display form of any term: CURIE, quoted literal with its lang/datatype, or bnode. */
export function renderNode(t: Term): string {
  if (t.kind === "iri") return curie(t.value);
  if (t.kind === "bnode") return `_:${t.value}`;
  const lex = JSON.stringify(t.value);
  if (t.lang !== undefined) return `${lex}@${t.lang}`;
  if (t.datatype !== undefined) return `${lex}^^${curie(t.datatype)}`;
  return lex;
}

const DRAFT_PROVENANCE = "prov:wasGeneratedBy the unpublished changeset";

/**
 * Provenance line for a version's changes.
 *
 * ponytail: attribution is the VERSION's, not the triple's — `change_log` records what
 * changed and when, not who, and the per-subject sentences the deleted `version_diff`
 * table carried were authored rather than recorded. Ceiling: every group inside one
 * version's diff shows the same line. Upgrade path when per-triple attribution is
 * wanted: join the `provenance` ledger's activities on their generated entities, which
 * is the only place the actor of a write is actually recorded.
 */
function provenanceLine(v: ModelVersion, previous?: string): string {
  const revision = previous === undefined ? "" : `prov:wasRevisionOf ${previous} · `;
  return `${revision}prov:wasAttributedTo ${v.by}`;
}

/**
 * Groups the net changes into the shape the Advanced diff drawer renders.
 *
 * Pure — the SQL above is the only thing that needs a database, so the grouping,
 * labelling and rendering are all testable without one. `versions` is newest-first,
 * the order `proposalsSlice` already returns.
 */
export function buildTripleDiffs(
  rows: readonly DiffRow[],
  versions: readonly ModelVersion[],
): Record<string, TripleDiff> {
  const current = versions.find((v) => v.current)?.id ?? versions.at(0)?.id;
  // `draft` always exists, even at zero changes: the drawer falls back to it for any
  // key it does not hold, so its absence is a crash rather than an empty diff.
  const diffs: Record<string, TripleDiff> = {
    draft: {
      label: `Triple diff — draft vs ${current ?? "nothing published"}`,
      groups: [],
    },
  };
  for (const row of rows) {
    const version = versions.find((v) => v.id === row.version_id);
    const previous =
      version === undefined ? undefined : versions.at(versions.indexOf(version) + 1)?.id;
    const diff = (diffs[row.version_id] ??= {
      label: `Diff ${previous ?? "nothing"} → ${row.version_id}`,
      groups: [],
    });
    const triple = rowToTriple(row);
    const subject = curie(triple.s.value);
    const group = diff.groups.find((g) => g.subject === subject) ?? {
      subject,
      provenance:
        version === undefined ? DRAFT_PROVENANCE : provenanceLine(version, previous),
      triples: [],
    };
    if (!diff.groups.includes(group)) diff.groups.push(group);
    group.triples.push({
      op: row.op,
      text: `${renderNode(triple.p)} ${renderNode(triple.o)}`,
    });
  }
  return diffs;
}

/** The diffs for every version that actually changed something, plus `draft`. */
export async function versionDiffs(
  x: Executor,
  graph: string,
  versions: readonly ModelVersion[],
): Promise<Record<string, TripleDiff>> {
  const { rows } = await x.query<DiffRow>(DIFF_ROWS_SQL, [graph]);
  return buildTripleDiffs(rows, versions);
}
