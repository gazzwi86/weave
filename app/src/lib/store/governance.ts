/**
 * Governance slice — documents, governing statements and SHACL shape DEFINITIONS,
 * all stored facts (0003).
 *
 * A shape's `fails` and `targets` are not stored and never will be: they are
 * validation RESULTS, computed on demand and cached ~1h per named graph (Gate 3,
 * .TASKS.md item 5). This module takes them from `ShaclResults` below and does not
 * compute them — `app/src/lib/shacl/` owns that and is built separately.
 */
import { getPool, withTransaction, type Executor } from "../db/pool";
import { compileShape, invalidate, ShaclError } from "../shacl";
import type {
  GovernanceResponse,
  NewRule,
  NewStatement,
  Rule,
  Statement,
  StatementPatch,
} from "../schemas/governance";
import { MAIN_GRAPH, W } from "./triples";

/** One shape's current validation report, keyed by shape id. */
export type ShaclResults = ReadonlyMap<string, Pick<Rule, "targets" | "fails">>;

/**
 * How this slice asks for validation: results for one named graph, from the ~1h
 * cache in `lib/shacl`, computed there if the cache is cold.
 */
export type ShaclValidator = (graph: string, x: Executor) => Promise<ShaclResults>;

// A result names its focus node by IRI; the rules tab links to the entity by node id,
// which only the graph knows. One lookup for the whole report, not one per result.
const NODE_IDS_SQL = `
  SELECT st.lexical AS iri, ot.lexical AS id
  FROM quad qd
  JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
  JOIN term pt ON pt.id = qd.p AND pt.lexical = '${W}nodeId'
  JOIN term st ON st.id = qd.s
  JOIN term ot ON ot.id = qd.o`;

/**
 * The real validator: `lib/shacl`'s on-demand report (~1h cache per named graph),
 * reshaped into the `fails` the contract renders.
 *
 * ponytail: a validator that throws is reported as "not validated yet" — 0 targets,
 * no fails — because SHACL runs against oxigraph, which is a DERIVED cache that a
 * cold or failed projection can legitimately leave empty, and a governance page that
 * 500s because a cache is warming is worse than one that shows nothing yet. Ceiling:
 * a genuinely broken shape set is indistinguishable from a cold cache here, in the
 * response. It IS distinguishable in the logs. Upgrade path is .TASKS.md item 5's own
 * contract change — the response grows the computed-at/expires-at/re-check state the
 * decision calls for, and "unavailable" becomes a state it can name.
 */
/**
 * Focus-node IRI → graph node id, for the whole graph in one query.
 *
 * Exported because the entities slice needs the same join: a SHACL result names
 * its focus by absolute IRI (`https://ont.bellbird.coffee/component/deputy`) while
 * a node row carries the prefixed form (`bellbird:component/deputy`), so matching
 * the two by string silently returns nothing. That mismatch shipped once already —
 * unit tests mocked the Executor, which made both sides agree by construction, and
 * only the live-stack contract test caught it.
 */
export async function nodeIdsByIri(
  x: Executor,
  graph: string,
): Promise<ReadonlyMap<string, string>> {
  const ids = await x.query<{ iri: string; id: string }>(NODE_IDS_SQL, [graph]);
  return new Map(ids.rows.map((r) => [r.iri, r.id]));
}

async function shaclResults(x: Executor, graph: string): Promise<ShaclResults> {
  const [{ getReport }, { getStore }, nodeId] = await Promise.all([
    import("../shacl"),
    import("../sparql/store"),
    nodeIdsByIri(x, graph),
  ]);
  const { report } = await getReport(x, getStore(), graph);
  const results = new Map<string, { targets: number; fails: Rule["fails"] }>(
    report.shapes.map((s) => [s.id, { targets: s.targets, fails: [] }]),
  );
  for (const r of report.results) {
    results.get(r.sourceShape)?.fails.push({
      node: nodeId.get(r.focusNode) ?? r.focusNode,
      focus: r.focusNode,
      path: r.resultPath,
      value: r.value ?? "",
      message: r.resultMessage,
    });
  }
  return results;
}

const validated: ShaclValidator = async (graph, x) => {
  try {
    return await shaclResults(x, graph);
  } catch (error) {
    console.warn("[shacl] validation unavailable, rules report no results:", error);
    return new Map();
  }
};

const GOVERNANCE_SQL = `
  SELECT jsonb_build_object(
    'documents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'category', category) ORDER BY name)
      FROM gov_document), '[]'::jsonb),
    'statements', COALESCE((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'name', s.name, 'document', s.document, 'section', s.section,
               'quote', s.quote, 'rfc', s.rfc, 'modelledAs', s.modelled_as,
               'dictates', (SELECT jsonb_agg(d.node_id ORDER BY d.node_id)
                            FROM gov_statement_dictates d WHERE d.statement_name = s.name)
             )) || jsonb_build_object('shape', s.shape_id) ORDER BY s.name)
      FROM gov_statement s), '[]'::jsonb),
    'rules', COALESCE((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'id', id, 'targetKind', target_kind, 'targetLabel', target_label,
               'path', path, 'severity', severity, 'constraint', constraint_,
               'message', message, 'source', source, 'note', note
             )) ORDER BY id)
      FROM shacl_shape), '[]'::jsonb)
  ) AS slice`;

interface StoredGovernance {
  documents: GovernanceResponse["documents"];
  statements: GovernanceResponse["statements"];
  rules: Omit<Rule, "targets" | "fails">[];
}

/**
 * Governance page. `stats` is counted over the rules returned in the same response,
 * so the headline numbers cannot disagree with the table under them (§4).
 */
export async function governanceSlice(
  x: Executor = getPool(),
  validate: ShaclValidator = validated,
): Promise<GovernanceResponse> {
  const { rows } = await x.query<{ slice: StoredGovernance }>(GOVERNANCE_SQL);
  const results = await validate(MAIN_GRAPH, x);
  const rules: Rule[] = rows[0].slice.rules.map((r) => ({
    ...r,
    targets: results.get(r.id)?.targets ?? 0,
    fails: results.get(r.id)?.fails ?? [],
  }));
  return {
    ...rows[0].slice,
    rules,
    stats: { shapes: rules.length, ...shaclCounts(rules) },
  };
}

/** Canonical SHACL numbers — always derived from the rules, never stored. */
export function shaclCounts(rules: readonly Rule[]): {
  violations: number;
  warnings: number;
} {
  const count = (sev: Rule["severity"]): number =>
    rules.reduce((n, r) => n + (r.severity === sev ? r.fails.length : 0), 0);
  return { violations: count("violation"), warnings: count("warning") };
}

/**
 * `constraint_`, in the exact grammar `compileShape` (lib/shacl/shapes.ts) parses.
 *
 * ponytail: the rule drawer offers seven constraint types for the live preview, but
 * the engine executes only `sh:minCount` and `sh:hasValue` (shapes.ts's own header) —
 * so only "required" compiles to something real today. Anything else throws the same
 * `ShaclError` the drawer already renders for a refused AI draft, rather than storing
 * a shape that claims to check something it cannot. Upgrade path: shapes.ts's own —
 * seed as SHACL RDF, validate with a real engine, and every constraint type here
 * becomes reachable at once.
 */
export function constraintClause(
  path: string,
  constraintType: NewRule["constraintType"],
): string {
  const pathCurie = path.includes(":") ? path : `bellbird:${path}`;
  if (constraintType !== "required") {
    throw new ShaclError(
      `sh:${constraintType} has no compiled component yet — only "required" ` +
        `(sh:minCount 1) is executable. Pick "required", or a different property path.`,
    );
  }
  return `sh:path ${pathCurie} · sh:minCount 1`;
}

const UPSERT_SHAPE_SQL = `
  INSERT INTO shacl_shape (id, target_kind, target_label, path, severity, constraint_, message, source)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  ON CONFLICT (id) DO UPDATE SET
    target_kind = EXCLUDED.target_kind, target_label = EXCLUDED.target_label,
    path = EXCLUDED.path, severity = EXCLUDED.severity,
    constraint_ = EXCLUDED.constraint_, message = EXCLUDED.message, source = EXCLUDED.source
  RETURNING id, target_kind AS "targetKind", target_label AS "targetLabel", path,
            severity, constraint_ AS constraint, message, source, note`;

/**
 * Commit a rule from the drawer — INSERT or, keyed on `id`, overwrite in place
 * (an "Edit shape" commit and a "New rule" commit are the same statement). The
 * same `compileShape` the reader runs proves the row parses before it lands, so
 * a shape a steward can save is always one the SHACL cache can execute.
 *
 * `invalidate`s the ~1h SHACL report cache (lib/shacl/cache.ts) so the next read
 * recomputes against the new shape set rather than serving a stale report.
 */
export async function commitRule(input: NewRule): Promise<Rule> {
  const severity = input.severity.toLowerCase();
  if (severity === "info") {
    // shacl_shape.severity CHECKs violation/warning only (migrations/0003_baseline.sql)
    // — sh:Info is modelled but has never had a lane to persist through (schemas/governance.ts).
    throw new ShaclError(
      "sh:Info shapes cannot be committed yet — shacl_shape only stores Violation or Warning severities.",
    );
  }
  const constraint_ = constraintClause(input.path, input.constraintType);
  compileShape({
    id: input.id,
    target_kind: input.targetKindId,
    severity,
    constraint_,
    message: input.message,
  });
  const { rows } = await getPool().query<Omit<Rule, "targets" | "fails">>(
    UPSERT_SHAPE_SQL,
    [
      input.id,
      input.targetKindId,
      input.targetLabel,
      input.path,
      severity,
      constraint_,
      input.message,
      "hand-authored",
    ],
  );
  invalidate(MAIN_GRAPH);
  return { ...rows[0], targets: 0, fails: [] };
}

/**
 * Retire a rule — deletes the `shacl_shape` row. Any statement citing it as its
 * enforcing shape falls back to "recorded only" (`ON DELETE SET NULL`, 0003).
 * Returns false when the id never existed. Invalidates the SHACL cache like commit.
 */
export async function retireRule(id: string): Promise<boolean> {
  const { rowCount } = await getPool().query("DELETE FROM shacl_shape WHERE id = $1", [
    id,
  ]);
  invalidate(MAIN_GRAPH);
  return (rowCount ?? 0) > 0;
}

const INSERT_STATEMENT_SQL = `
  INSERT INTO gov_statement (name, document, section, quote, rfc, modelled_as)
  VALUES ($1, $2, $3, $4, $5, $6)
  ON CONFLICT (name) DO NOTHING
  RETURNING name`;

async function replaceDictates(
  tx: Executor,
  name: string,
  dictates: readonly string[],
): Promise<void> {
  await tx.query("DELETE FROM gov_statement_dictates WHERE statement_name = $1", [name]);
  if (dictates.length === 0) return;
  const values = dictates.map((_, i) => `($1, $${String(i + 2)})`).join(", ");
  // This is parameterized SQL, not SPARQL; the interpolated segment is only
  // `$1, $2, …`-style placeholder positions (computed from `dictates.length`),
  // every actual value travels in the params array.
  await tx.query(
    // nosemgrep: no-sparql-interpolation
    `INSERT INTO gov_statement_dictates (statement_name, node_id) VALUES ${values}`,
    [name, ...dictates],
  );
}

/** New governing sentence, hand-authored. `null` on a name clash (409). */
export async function createStatement(input: NewStatement): Promise<Statement | null> {
  return withTransaction(async (tx) => {
    const { rows } = await tx.query<{ name: string }>(INSERT_STATEMENT_SQL, [
      input.name,
      input.document,
      input.section,
      input.quote,
      input.rfc,
      input.modelledAs ?? null,
    ]);
    if (rows.length === 0) return null;
    if (input.dictates && input.dictates.length > 0) {
      await replaceDictates(tx, input.name, input.dictates);
    }
    return {
      name: input.name,
      document: input.document,
      section: input.section,
      quote: input.quote,
      rfc: input.rfc,
      shape: null,
      modelledAs: input.modelledAs,
      dictates: input.dictates,
    };
  });
}

const SELECT_STATEMENT_SQL = `
  SELECT document, section, quote, rfc, modelled_as AS "modelledAs", shape_id AS shape
  FROM gov_statement WHERE name = $1`;

interface StatementRow {
  document: string;
  section: string;
  quote: string;
  rfc: string;
  modelledAs: string | null;
  shape: string | null;
}

/** Pure merge of a patch over the current row — split out so it's unit-testable
 * without a database (the CRAP floor treats DB-only code as 0% covered). */
export function mergeStatementPatch(
  row: StatementRow,
  patch: StatementPatch,
): {
  document: string;
  section: string;
  quote: string;
  rfc: string;
  modelledAs: string | undefined;
} {
  return {
    document: patch.document ?? row.document,
    section: patch.section ?? row.section,
    quote: patch.quote ?? row.quote,
    rfc: patch.rfc ?? row.rfc,
    modelledAs: patch.modelledAs ?? row.modelledAs ?? undefined,
  };
}

/** Patches an existing statement in place. `null` when the name doesn't exist (404). */
export async function updateStatement(
  name: string,
  patch: StatementPatch,
): Promise<Statement | null> {
  return withTransaction(async (tx) => {
    const cur = await tx.query<StatementRow>(SELECT_STATEMENT_SQL, [name]);
    if (cur.rows.length === 0) return null;
    const row = cur.rows[0];
    const merged = mergeStatementPatch(row, patch);
    await tx.query(
      `UPDATE gov_statement SET document = $2, section = $3, quote = $4, rfc = $5,
         modelled_as = $6 WHERE name = $1`,
      [
        name,
        merged.document,
        merged.section,
        merged.quote,
        merged.rfc,
        merged.modelledAs ?? null,
      ],
    );
    if (patch.dictates !== undefined) await replaceDictates(tx, name, patch.dictates);
    const dictates = await tx.query<{ node_id: string }>(
      "SELECT node_id FROM gov_statement_dictates WHERE statement_name = $1 ORDER BY node_id",
      [name],
    );
    return {
      name,
      ...merged,
      rfc: merged.rfc as Statement["rfc"],
      shape: row.shape,
      dictates: dictates.rows.map((r) => r.node_id),
    };
  });
}

/** Deletes a statement (and its dictates, ON DELETE CASCADE). False if it never existed. */
export async function deleteStatement(name: string): Promise<boolean> {
  const { rowCount } = await getPool().query(
    "DELETE FROM gov_statement WHERE name = $1",
    [name],
  );
  return (rowCount ?? 0) > 0;
}
