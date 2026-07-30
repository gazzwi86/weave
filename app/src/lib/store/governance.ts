/**
 * Governance slice — documents, governing statements and SHACL shape DEFINITIONS,
 * all stored facts (0003).
 *
 * A shape's `fails` and `targets` are not stored and never will be: they are
 * validation RESULTS, computed on demand and cached ~1h per named graph (Gate 3,
 * .TASKS.md item 5). This module takes them from `ShaclResults` below and does not
 * compute them — `app/src/lib/shacl/` owns that and is built separately.
 */
import { getPool, type Executor } from "../db/pool";
import type { GovernanceResponse, Rule } from "../schemas/governance";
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
async function shaclResults(x: Executor, graph: string): Promise<ShaclResults> {
  const [{ getReport }, { getStore }, ids] = await Promise.all([
    import("../shacl"),
    import("../sparql/store"),
    x.query<{ iri: string; id: string }>(NODE_IDS_SQL, [graph]),
  ]);
  const nodeId = new Map(ids.rows.map((r) => [r.iri, r.id]));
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
