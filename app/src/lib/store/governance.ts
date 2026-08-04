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
import { addQuads } from "../db/quads";
import type { Term } from "../db/terms";
import {
  constraintText,
  invalidate,
  loadPolicyStore,
  parseShapeMeta,
  parseShapes,
  renderShapeToQuads,
  ShaclError,
  shapeId,
  shapeIri,
} from "../shacl";
import type {
  GovernanceResponse,
  NewRule,
  NewStatement,
  Rule,
  Statement,
  StatementPatch,
} from "../schemas/governance";
import { MAIN_GRAPH, W } from "./triples";

const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";

/** oxigraph term (post-skolemise: NamedNode or Literal, never a blank node) →
 *  the `db/terms.ts` `Term` shape `addQuads`/`removeQuads` expect. Same
 *  conversion `scripts/backfill-shapes.mjs` does — duplicated rather than
 *  shared because that script is plain Node .mjs and this is the one other
 *  caller, per THE LAW of not building a shared module for two call sites
 *  that will not gain a third. */
export function toDbTerm(t: {
  termType: string;
  value: string;
  datatype?: { value: string };
  language?: string;
}): Term {
  if (t.termType === "NamedNode") return { kind: "iri", value: t.value };
  if (t.termType === "Literal") {
    const datatype = t.datatype?.value;
    return {
      kind: "literal",
      value: t.value,
      ...(datatype && datatype !== XSD_STRING ? { datatype } : {}),
      ...(t.language ? { lang: t.language } : {}),
    };
  }
  throw new ShaclError(
    `renderShapeToQuads left a ${t.termType} in the output — a skolem bug`,
  );
}

/** One shape's current validation report, keyed by shape id. */
export type ShaclResults = ReadonlyMap<
  string,
  Pick<Rule, "targets" | "fails" | "applicable">
>;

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
  const results = new Map<
    string,
    { targets: number; fails: Rule["fails"]; applicable: boolean | null }
  >(
    report.shapes.map((s) => [
      s.id,
      { targets: s.targets, fails: [], applicable: s.applicable },
    ]),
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

// `rules` used to be a third subquery here (`FROM shacl_shape`), dropped in
// migration 0025 — the RDF is the one source of truth now (task 8). Rules
// come from `shapeRows()` below instead, off `loadPolicyStore`/`parseShapes`.
// `shape` on a statement is the raw `axiom_iri` here; `governanceSlice`
// converts it to the bare id (`shapeId()`) the `Statement.shape` contract
// has always carried, same as `SELECT_STATEMENT_SQL` below.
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
             )) || jsonb_build_object('shape', s.axiom_iri) ORDER BY s.name)
      FROM gov_statement s), '[]'::jsonb)
  ) AS slice`;

interface StoredGovernance {
  documents: GovernanceResponse["documents"];
  statements: (Omit<Statement, "shape"> & { shape: string | null })[];
}

/**
 * Every shape currently in the RDF (`urn:weave:policy:*`), reshaped into the
 * `Rule` fields that are not validation results — `targets`/`fails` are added
 * by `governanceSlice` from the separately-cached SHACL report. `parseShapes`
 * gives id/targetKind/path/severity/constraint/message; `parseShapeMeta`
 * gives targetLabel/source/note, which live on the shape IRI as
 * `weave:targetLabel`/`source`/`note`, not SHACL vocabulary, so `parseShapes`
 * has no reason to carry them.
 */
async function shapeRows(x: Executor): Promise<Omit<Rule, "targets" | "fails">[]> {
  const policy = await loadPolicyStore(x);
  const shapes = parseShapes(policy);
  const meta = parseShapeMeta(policy);
  // `CompiledShape.severity` is SHACL-cased and includes "Info"
  // (`parse.ts`'s `Severity`); `Rule.severity` is lowercase and only ever
  // "violation"/"warning" — `commitRule` already refuses to persist an Info
  // shape, so this filter should never drop a row in practice, but an Info
  // shape genuinely has no `Rule` to become, so it is excluded rather than
  // mislabelled.
  return shapes
    .filter((s) => s.severity !== "Info")
    .map((s) => {
      const m = meta.get(s.id);
      return {
        id: shapeId(s.id),
        targetKind: s.targetKind as Rule["targetKind"],
        targetLabel: m?.targetLabel ?? shapeId(s.id),
        path: s.path.predicate,
        severity:
          s.severity === "Violation" ? ("violation" as const) : ("warning" as const),
        constraint: constraintText(s.path, s.constraint),
        message: s.message,
        source: m?.source ?? undefined,
        note: m?.note ?? undefined,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Governance page. `stats` is counted over the rules returned in the same response,
 * so the headline numbers cannot disagree with the table under them (§4).
 *
 * `loadRules` is injectable for the same reason `validate` is (governance.test.ts):
 * `shapeRows` composes `loadPolicyStore`'s own SQL on top of `x`, which a
 * DB-free fake `Executor` cannot satisfy generically — the seam is here, not
 * in a bigger fake.
 */
export async function governanceSlice(
  x: Executor = getPool(),
  validate: ShaclValidator = validated,
  loadRules: (x: Executor) => Promise<Omit<Rule, "targets" | "fails">[]> = shapeRows,
): Promise<GovernanceResponse> {
  const [{ rows }, shapes, results] = await Promise.all([
    x.query<{ slice: StoredGovernance }>(GOVERNANCE_SQL),
    loadRules(x),
    validate(MAIN_GRAPH, x),
  ]);
  // `results` is keyed by shape IRI (validate.ts's `sourceShape`/`ShapeReport.id`,
  // parse.ts's `CompiledShape.id`); `r.id` here is the bare id `shapeRows` already
  // converted back — `shapeIri()` (render.ts) is the one place both sides agree
  // that bare id maps to.
  const rules: Rule[] = shapes.map((r) => ({
    ...r,
    targets: results.get(shapeIri(r.id))?.targets ?? 0,
    fails: results.get(shapeIri(r.id))?.fails ?? [],
    applicable: results.get(shapeIri(r.id))?.applicable ?? null,
  }));
  const statements = rows[0].slice.statements.map((s) => ({
    ...s,
    shape: s.shape === null ? null : shapeId(s.shape),
  }));
  return {
    documents: rows[0].slice.documents,
    statements,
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
 * `constraint_`, in the exact grammar `renderShape` (lib/shacl/render.ts) parses.
 *
 * ponytail: the engine (constraints.ts) now runs all seven SHACL components the
 * rule drawer offers, but this hand-authoring path only ever builds "required"
 * (sh:minCount 1) — nothing here yet turns the drawer's other six constraint-type
 * choices into a clause. Anything else throws the same `ShaclError` the drawer
 * already renders for a refused AI draft, rather than storing a shape that claims
 * to check something it cannot. Upgrade path: build the other six clauses here;
 * the engine underneath is already ready for them.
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

// Hand-authored shapes (the drawer) all land in one policy graph — unlike
// `scripts/backfill-shapes.mjs`'s per-document graph, `commitRule` has no
// `gov_document` to key off (a rule is not necessarily tied to a statement).
const HAND_AUTHORED_GRAPH = "urn:weave:policy:hand-authored";

/**
 * Deletes every quad whose subject is `iri` itself, or one of the IRIs
 * `lib/rdf/skolem.ts` mints beneath it (always prefixed `iri + "/"`, by
 * that module's own contract) — across whichever graph(s) it lives in.
 * `addQuads`/`removeQuads` (db/quads.ts) only take an explicit triple list,
 * and an edited shape's OLD quads are not enumerable without a query first;
 * this is the one place Phase 1 needs a subject-prefix delete instead.
 *
 * ponytail: `LIKE` with no ESCAPE — safe here because every shape id this
 * writes comes from `NewRule.id`, which the drawer restricts to identifier
 * characters (no `%`/`_`); upgrade path if that constraint ever loosens is
 * an explicit ESCAPE clause.
 */
const DELETE_SHAPE_QUADS_SQL = `
  WITH del AS (
    DELETE FROM quad q
    USING term st
    WHERE q.s = st.id AND st.kind = 0 AND (st.lexical = $1 OR st.lexical LIKE $2)
    RETURNING q.g, q.s, q.p, q.o
  )
  INSERT INTO change_log (op, g, s, p, o) SELECT 1, g, s, p, o FROM del`;

async function deleteShapeQuads(x: Executor, iri: string): Promise<void> {
  await x.query(DELETE_SHAPE_QUADS_SQL, [iri, `${iri}/%`]);
}

const UPSERT_AXIOM_SQL = `
  INSERT INTO axiom (iri, kind, label, graph, severity, source, created_by)
  VALUES ($1, 'check', $2, $3, $4, 'hand-authored', 'governance')
  ON CONFLICT (iri) DO UPDATE SET
    label = EXCLUDED.label, graph = EXCLUDED.graph, severity = EXCLUDED.severity,
    source = EXCLUDED.source, created_by = EXCLUDED.created_by`;

/**
 * Commit a rule from the drawer — INSERT or, keyed on `id`, overwrite in place
 * (an "Edit shape" commit and a "New rule" commit are the same call). The
 * same `renderShapeToQuads` the seed/backfill scripts run proves the row
 * parses before it lands, so a shape a steward can save is always one the
 * SHACL cache can execute. An edit deletes the shape's old quads first
 * (`deleteShapeQuads`) so a changed clause does not leave the stale one
 * behind on the same skolemised property node.
 *
 * `invalidate`s the ~1h SHACL report cache (lib/shacl/cache.ts) so the next read
 * recomputes against the new shape set rather than serving a stale report.
 */
export async function commitRule(input: NewRule): Promise<Rule> {
  const severity = input.severity.toLowerCase();
  if (severity === "info") {
    // `axiom.severity` CHECKs violation/warning only (migrations/0024_axioms.sql,
    // formerly shacl_shape's constraint) — sh:Info is modelled but has never had
    // a lane to persist through (schemas/governance.ts).
    throw new ShaclError(
      "sh:Info shapes cannot be committed yet — only Violation or Warning severities persist.",
    );
  }
  const ruleSeverity: Rule["severity"] =
    severity === "violation" ? "violation" : "warning";
  const constraint_ = constraintClause(input.path, input.constraintType);
  const shapeRow = {
    id: input.id,
    targetKind: input.targetKindId,
    targetLabel: input.targetLabel,
    path: input.path,
    severity: ruleSeverity,
    constraint: constraint_,
    message: input.message,
    source: "hand-authored",
    note: null,
  };
  const quads = renderShapeToQuads(shapeRow);
  const triples = quads.map((q) => ({
    s: toDbTerm(q.subject),
    p: toDbTerm(q.predicate),
    o: toDbTerm(q.object),
  }));
  const iri = shapeIri(input.id);
  await withTransaction(async (tx) => {
    await deleteShapeQuads(tx, iri);
    await addQuads(tx, HAND_AUTHORED_GRAPH, triples);
    await tx.query(UPSERT_AXIOM_SQL, [iri, input.id, HAND_AUTHORED_GRAPH, severity]);
  });
  invalidate(MAIN_GRAPH);
  return {
    id: input.id,
    targetKind: input.targetKindId,
    targetLabel: input.targetLabel,
    path: input.path,
    severity: ruleSeverity,
    constraint: constraint_,
    message: input.message,
    source: "hand-authored",
    targets: 0,
    fails: [],
  };
}

/**
 * Retire a rule — deletes the `axiom` row (any `axiom_exception` cascades,
 * migrations/0024_axioms.sql) and the shape's RDF quads (`deleteShapeQuads`).
 * Any statement citing it as its enforcing shape falls back to "recorded
 * only" (`gov_statement.axiom_iri ON DELETE SET NULL`, same semantics
 * `shape_id` had before task 8). Returns false when the id never existed.
 * Invalidates the SHACL cache like commit.
 */
export async function retireRule(id: string): Promise<boolean> {
  const iri = shapeIri(id);
  const { rowCount } = await withTransaction(async (tx) => {
    const result = await tx.query("DELETE FROM axiom WHERE iri = $1", [iri]);
    await deleteShapeQuads(tx, iri);
    return result;
  });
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

/** The policy-document sentence that justifies one axiom: `compile_policy`'s
 *  (policy/cedar.ts) only provenance source. `axiom.source`/`axiom.quote`
 *  (0024) are not it — the seed/backfill scripts (seed.mjs, backfill-shapes.mjs)
 *  never split "PCI-DSS SAQ-A §3.4" into a document/section pair and never
 *  write `axiom.quote` at all, so the real document/section/quote triple lives
 *  only on `gov_statement`, joined back to the axiom via `axiom_iri`. `null`
 *  when no statement cites this axiom (an axiom the drawer authored by hand,
 *  never linked to a document): `compile_policy` refuses rather than compile a
 *  policy with no sentence behind it. Picks one row (`LIMIT 1`) if more than
 *  one statement cites the same shape — provenance to A quoted sentence, not
 *  necessarily the only one.
 */
export interface AxiomProvenance {
  document: string;
  section: string;
  quote: string;
}

const SELECT_PROVENANCE_FOR_AXIOM_SQL = `
  SELECT document, section, quote FROM gov_statement WHERE axiom_iri = $1 LIMIT 1`;

export async function provenanceForAxiom(
  axiomIri: string,
  x: Executor = getPool(),
): Promise<AxiomProvenance | null> {
  const { rows } = await x.query<AxiomProvenance>(SELECT_PROVENANCE_FOR_AXIOM_SQL, [
    axiomIri,
  ]);
  return rows.length === 0 ? null : rows[0];
}

// `shape` is the raw `axiom_iri` here — `updateStatement` converts it to the
// bare id `Statement.shape` has always carried (`shapeId()`, same contract
// as `governanceSlice`'s statements mapping above).
const SELECT_STATEMENT_SQL = `
  SELECT document, section, quote, rfc, modelled_as AS "modelledAs", axiom_iri AS shape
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
      shape: row.shape === null ? null : shapeId(row.shape),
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
