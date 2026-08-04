/**
 * The graph slices — Explore canvas, Entities register, entity inspector — read
 * back out of the quads that are their system of record. The pivot they read
 * through lives in `triples.ts`; the shapes they rebuild are `lib/schemas/graph.ts`.
 */
import { queryPage, type Page } from "../db/page";
import { getPool, type Executor } from "../db/pool";
import type { FilterClause } from "../api/filter";
import { shapeId, type ValidationResult } from "../shacl";
import { DERIVED_GRAPH } from "../reason/store";
import {
  ConnectorIdSchema,
  KindIdSchema,
  StratumIdSchema,
  type EntityDetail,
  type EntityViolation,
  type ExploreGraphResponse,
  type Graph,
  type GraphEdge,
  type GraphNode,
  type ViolationCounts,
} from "../schemas/graph";
import { governanceSlice, nodeIdsByIri, type ShaclValidator } from "./governance";
import {
  CONNECTORS,
  EDGES,
  GRAPH_PIVOT,
  MAIN_GRAPH,
  NODE_ORDER,
  SKOS,
  W,
} from "./triples";

const GRAPH_SQL = `
  WITH ${GRAPH_PIVOT}, ${CONNECTORS}, ${EDGES}
  SELECT jsonb_build_object(
    'currentVersion', (SELECT id FROM model_version WHERE is_current),
    'strata',     (SELECT jsonb_object_agg(id, stratum) FROM strata),
    'kinds',      (SELECT jsonb_object_agg(id, kind) FROM kinds),
    'connectors', (SELECT jsonb_object_agg(id, conn) FROM conns),
    'nodes',      (SELECT jsonb_agg(node ORDER BY ${NODE_ORDER}) FROM nodes),
    'edges',      (SELECT jsonb_agg(edge ORDER BY source, connector, target) FROM edges),
    'versions',   (SELECT jsonb_agg(jsonb_build_object(
                            'id', id, 'publishedAt', published_at_label,
                            'by', published_by, 'current', is_current
                          ) ORDER BY id DESC) FROM model_version)
  ) AS graph`;

/**
 * The whole published graph, in the shape `GraphSchema` describes.
 *
 * ponytail: one statement, whole graph, no cache — 43 entities and 60 edges, and the
 * Explore canvas renders all of them at once, so there is nothing to page. The
 * ceiling is the canvas', not the query's. Upgrade path when a model outgrows one
 * screen: a viewport-scoped variant of `nodes`/`edges`, a WHERE on the same CTEs.
 */
/**
 * `jsonb_object_agg` emits keys in jsonb's canonical order (length, then bytewise),
 * so the meta-model's own order is restored here. Object key order IS the API's
 * display order: legend, Explore filters and type pickers all iterate it, and the
 * schema enums carry the rationalised order. Custom kinds follow the built-ins.
 */
const inOrder = <T>(
  obj: Record<string, T>,
  order: readonly string[],
): Record<string, T> => {
  const rest = Object.keys(obj)
    .filter((k) => !order.includes(k))
    .sort((a, b) => a.localeCompare(b));
  return Object.fromEntries(
    [...order.filter((k) => k in obj), ...rest].map((k) => [k, obj[k]]),
  );
};

export async function loadGraph(
  x: Executor = getPool(),
  graph: string = MAIN_GRAPH,
): Promise<Graph> {
  const { rows } = await x.query<{ graph: Graph }>(GRAPH_SQL, [graph]);
  const g = rows[0].graph;
  return {
    ...g,
    strata: inOrder(g.strata, StratumIdSchema.options),
    kinds: inOrder(g.kinds, KindIdSchema.options),
    connectors: inOrder(g.connectors, ConnectorIdSchema.options),
  };
}

/**
 * The reasoner's own x-ray (Phase 4 task 6, axioms-and-reasoner.md §19.7):
 * quads real derivation runs land in `urn:weave:graph:derived` (`run.ts`),
 * rendered as edges for the Explore canvas's dashed toggle. Node/connector
 * identity still comes from the MAIN graph's own `nodes`/`conns` (the
 * derived graph carries bare triples, not type-definition metadata) — only
 * the edge triples themselves are read from `graph`. `urn:weave:graph:derived`
 * stays invisible to `unionQuads`/branch reads/the merge gate (§7.5); this is
 * a second, independent read of the same graph for display only.
 */
const DERIVED_EDGES_SQL = `
  WITH ${GRAPH_PIVOT}, ${CONNECTORS},
  dq AS (
    SELECT st.lexical AS s, pt.lexical AS p, ot.lexical AS o
    FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $2
    JOIN term st ON st.id = qd.s
    JOIN term pt ON pt.id = qd.p
    JOIN term ot ON ot.id = qd.o
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object('source', ns.id, 'target', nt.id, 'connector', c.id)
    ORDER BY ns.id, c.id, nt.id
  ), '[]'::jsonb) AS edges
  FROM dq e
  JOIN conns c ON c.iri = e.p
  JOIN nodes ns ON ns.iri = e.s
  JOIN nodes nt ON nt.iri = e.o`;

export async function loadDerivedEdges(
  x: Executor = getPool(),
  graph: string = MAIN_GRAPH,
): Promise<GraphEdge[]> {
  const { rows } = await x.query<{ edges: GraphEdge[] }>(DERIVED_EDGES_SQL, [
    graph,
    DERIVED_GRAPH,
  ]);
  return rows[0].edges;
}

/**
 * Explore canvas: the graph plus its KPI strip.
 *
 * Every number is counted over rows in this same response — entities and relations
 * off the arrays the canvas draws, violations and warnings off the governance rules
 * (§4: no denormalised counts, and no second COUNT(*) that could disagree).
 */
export async function exploreSlice(
  x: Executor = getPool(),
  validate?: ShaclValidator,
): Promise<ExploreGraphResponse> {
  const [graph, governance, derivedEdges] = await Promise.all([
    loadGraph(x),
    governanceSlice(x, validate),
    loadDerivedEdges(x),
  ]);
  return {
    ...graph,
    derivedEdges,
    stats: {
      entities: graph.nodes.length,
      relations: graph.edges.length,
      violations: governance.stats.violations,
      warnings: governance.stats.warnings,
    },
  };
}

// Attribute -> column, frozen at module level: a request can pick a column from this
// list but can never name one. Values always travel as parameters.
const FILTERABLE = new Map<string, string>([
  ["id", "id"],
  ["kind", "kind"],
  ["name", "name"],
  ["status", "status"],
  ["domain", "domain"],
  ["updatedBy", `"updatedBy"`],
  ["description", "description"],
]);

type Comparison = (col: string, param: string) => string;

// Keyed by every comparison operator there is, so the lookup after the `pr` branch
// below is total — no fallback that could quietly turn a typo into "match nothing".
const COMPARISON: Record<Exclude<FilterClause["op"], "pr">, Comparison> = {
  eq: (c, p) => `lower(${c}) = lower(${p})`,
  ne: (c, p) => `lower(${c}) IS DISTINCT FROM lower(${p})`,
  co: (c, p) => `lower(${c}) LIKE '%' || lower(${p}) || '%'`,
  sw: (c, p) => `lower(${c}) LIKE lower(${p}) || '%'`,
};

/**
 * One parsed clause → one SQL predicate. An attribute outside the list above
 * matches nothing, which is what `applyFilter` did with an unknown attribute too —
 * a filter naming a field that does not exist selects no rows rather than all of
 * them. LIKE metacharacters inside a value are harmless: the value is a parameter,
 * so `%` in it can only ever widen the caller's own match.
 */
export function clauseSql(clause: FilterClause, params: unknown[]): string {
  const col = FILTERABLE.get(clause.attr);
  if (col === undefined) return "false";
  if (clause.op === "pr") return `(${col} IS NOT NULL AND ${col} <> '')`;
  params.push(clause.value ?? "");
  return COMPARISON[clause.op](col, `$${String(params.length)}`);
}

const ENTITIES_SQL = `
  WITH ${GRAPH_PIVOT}
  SELECT node, stratum, kind, name, id FROM nodes`;

/**
 * This entity's SHACL fails, by focus-node IRI, off the ~1h cached report
 * (lib/shacl/cache.ts) — reused for both the entities list's per-row counts and
 * one entity's inspector detail. Cost: one cache lookup (a recompute only on a
 * cold/expired cache, same as the governance page pays), then one Map build over
 * the WHOLE graph's results — O(results), not O(rows on this page) and never a
 * per-row revalidation. A page of 20 or 2000 rows costs the same one report.
 *
 * Same resilience as governance.ts's `validated`: a validator that throws (cold
 * oxigraph projection, a broken shape) reports "no violations yet" rather than
 * failing the entities page.
 */
async function shaclByFocus(
  x: Executor,
): Promise<ReadonlyMap<string, ValidationResult[]>> {
  try {
    const [{ getReport }, { getStore }] = await Promise.all([
      import("../shacl"),
      import("../sparql/store"),
    ]);
    const [{ report }, nodeId] = await Promise.all([
      getReport(x, getStore(), MAIN_GRAPH),
      nodeIdsByIri(x, MAIN_GRAPH),
    ]);
    // Keyed by node id, not focus IRI: a result's focusNode is absolute while a node
    // row's `iri` is prefixed, so keying by IRI matches nothing against a real store.
    const byNode = new Map<string, ValidationResult[]>();
    for (const r of report.results) {
      const key = nodeId.get(r.focusNode) ?? r.focusNode;
      const list = byNode.get(key);
      if (list) list.push(r);
      else byNode.set(key, [r]);
    }
    return byNode;
  } catch (error) {
    console.warn("[shacl] validation unavailable, entities report no violations:", error);
    return new Map();
  }
}

/** Pure: a focus node's results, tallied by severity. */
export function violationCounts(
  results: readonly ValidationResult[] = [],
): ViolationCounts {
  return {
    violations: results.filter((r) => r.resultSeverity === "Violation").length,
    warnings: results.filter((r) => r.resultSeverity === "Warning").length,
  };
}

/** Pure: one `sh:ValidationResult`, reshaped for the inspector's Violations section.
 *  `sourceShape` is stripped back to the bare shape id (`shacl/render.ts`'s
 *  `shapeId()`) — this API named a shape that way before task 7 widened
 *  `sh:sourceShape` to a full IRI, and the contract stays unchanged. */
export function toEntityViolation(r: ValidationResult): EntityViolation {
  return {
    severity: r.resultSeverity.toLowerCase() as EntityViolation["severity"],
    path: r.resultPath,
    message: r.resultMessage,
    sourceShape: shapeId(r.sourceShape),
  };
}

/** The Entities register: RFC 7644 filter in SQL, total from the same scan (§4). */
export async function entitiesPage(
  clauses: readonly FilterClause[],
  page: Page,
  x: Executor = getPool(),
): Promise<{ rows: GraphNode[]; total: number }> {
  const params: unknown[] = [MAIN_GRAPH];
  const where = clauses.map((c) => clauseSql(c, params));
  const filter = where.length === 0 ? "" : ` WHERE ${where.join(" AND ")}`;
  const sql = `${ENTITIES_SQL}${filter} ORDER BY ${NODE_ORDER}`;
  const [result, byNode] = await Promise.all([
    queryPage<{ node: GraphNode }>(x, sql, params, page),
    shaclByFocus(x),
  ]);
  return {
    rows: result.rows.map((r) => ({
      ...r.node,
      violations: violationCounts(byNode.get(r.node.id)),
    })),
    total: result.total,
  };
}

/**
 * The inspector slice: the entity, its type, its typed relations both ways, the
 * glossary terms describing it and the wiki page linking to it. `$2` is the node id.
 */
const ENTITY_SQL = `
  WITH ${GRAPH_PIVOT}, ${CONNECTORS}, ${EDGES},
  me AS (SELECT * FROM nodes WHERE id = $2),
  rel AS (
    SELECT jsonb_build_object(
             'direction', CASE WHEN e.source = $2 THEN 'out' ELSE 'in' END,
             'connector', e.connector,
             'connectorLabel', c.conn->>'label',
             'entity', jsonb_build_object('id', n.id, 'name', n.name, 'kind', n.kind)
           ) AS relation,
           e.source, e.connector, e.target
    FROM edges e
    JOIN conns c ON c.id = e.connector
    JOIN nodes n ON n.id = CASE WHEN e.source = $2 THEN e.target ELSE e.source END
    WHERE e.source = $2 OR e.target = $2
  ),
  terms AS (
    SELECT jsonb_build_object(
             'term', t.v->>'${SKOS}prefLabel',
             'definition', t.v->>'${SKOS}definition',
             'status', t.v->>'${W}status'
           ) AS term
    FROM subj t JOIN me ON t.vs->'${W}describes' ? me.iri
  )
  SELECT jsonb_build_object(
    'entity', me.node,
    'kind', me.kind_obj || jsonb_build_object('id', me.kind),
    'relations', COALESCE((SELECT jsonb_agg(relation ORDER BY source, connector, target) FROM rel), '[]'::jsonb),
    'terms', COALESCE((SELECT jsonb_agg(term ORDER BY term->>'term') FROM terms), '[]'::jsonb),
    'wikiPage', (
      SELECT jsonb_build_object('id', w.path, 'title', w.frontmatter->>'title')
      FROM wiki_page w
      WHERE w.frontmatter->'resource' ? $2
      ORDER BY w.path LIMIT 1
    )
  ) AS detail
  FROM me`;

/** `null` when no entity carries that id — the route turns that into a 404. */
export async function entityDetail(
  id: string,
  x: Executor = getPool(),
): Promise<EntityDetail | null> {
  const { rows } = await x.query<{ detail: EntityDetail }>(ENTITY_SQL, [MAIN_GRAPH, id]);
  if (rows.length === 0) return null;
  const detail = rows[0].detail;
  const byNode = await shaclByFocus(x);
  const results = byNode.get(id) ?? [];
  return { ...detail, violations: results.map(toEntityViolation) };
}
