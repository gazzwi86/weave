/**
 * Read-tool helpers that are not a thin call to an existing `store` export.
 *
 * `search`, `get_entity` (IRI normalisation) and `neighborhood` all key off the
 * whole-graph node list, so they share `loadGraph` rather than each hand-rolling a
 * SQL join to `w:nodeId` — the same "43 nodes, load it once" reasoning `graph.ts`
 * already documents for the Explore canvas.
 */
import { getPool, type Executor } from "../db/pool";
import { entityDetail, loadGraph } from "../store/graph";
import type { EntityDetail, Graph, GraphNode } from "../schemas/graph";

/** `bellbird:kind/slug` or the full `https://ont.bellbird.coffee/kind/slug` — both in. */
function normalizeIri(iri: string): string {
  return iri.startsWith("https://ont.bellbird.coffee/")
    ? `bellbird:${iri.slice("https://ont.bellbird.coffee/".length)}`
    : iri;
}

async function findNode(iri: string, x: Executor): Promise<GraphNode | null> {
  const graph = await loadGraph(x);
  const short = normalizeIri(iri);
  return graph.nodes.find((n) => n.iri === short) ?? null;
}

/** `get_entity` — resolves either IRI form to the node id `entityDetail` expects. */
export async function getEntityByIri(
  iri: string,
  x: Executor = getPool(),
): Promise<EntityDetail | null> {
  const node = await findNode(iri, x);
  if (node === null) return null;
  return entityDetail(node.id, x);
}

export interface NeighborhoodHit {
  iri: string;
  name: string;
  kind: string;
  hops: number;
  /** Connector of the edge that first reached this node — `impact_of`'s
   *  `{iri, kind, via}` (axioms-and-reasoner.md §19.7 task 7). */
  via: string;
}

export interface NeighborhoodResult {
  nodes: NeighborhoodHit[];
  edges: Graph["edges"];
}

/**
 * BFS over `loadGraph`'s in-memory edges, `hops` deep, optionally filtered to one
 * connector. ponytail: JS BFS over the whole (small) graph rather than a recursive
 * SQL CTE — `loadGraph` already loads it all for Explore; upgrade path is a
 * recursive `WITH` the day the graph outgrows one screen (graph.ts says the same).
 */
/** Other endpoint of `e` if it touches `id`, else null. */
function otherEnd(e: Graph["edges"][number], id: string): string | null {
  if (e.source === id) return e.target;
  if (e.target === id) return e.source;
  return null;
}

/** One BFS hop: every unvisited neighbour of `frontier`, recorded into `dist`
 *  and, in `via`, the connector of the edge that first reached it. */
function expandFrontier(
  frontier: string[],
  edges: Graph["edges"],
  dist: Map<string, number>,
  via: Map<string, string>,
  hop: number,
): string[] {
  const next: string[] = [];
  for (const id of frontier) {
    for (const e of edges) {
      const other = otherEnd(e, id);
      if (other === null || dist.has(other)) continue;
      dist.set(other, hop);
      via.set(other, e.connector);
      next.push(other);
    }
  }
  return next;
}

export async function neighborhood(
  iri: string,
  hops: number,
  connector: string | undefined,
  x: Executor = getPool(),
): Promise<NeighborhoodResult | null> {
  const graph = await loadGraph(x);
  const origin = graph.nodes.find((n) => n.iri === normalizeIri(iri));
  if (origin === undefined) return null;
  const edges = graph.edges.filter(
    (e) => connector === undefined || e.connector === connector,
  );
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const dist = new Map<string, number>([[origin.id, 0]]);
  const via = new Map<string, string>();
  let frontier = [origin.id];
  for (let hop = 1; hop <= hops; hop += 1) {
    frontier = expandFrontier(frontier, edges, dist, via, hop);
  }
  const nodes: NeighborhoodHit[] = [];
  for (const [id, hop] of dist) {
    if (hop === 0) continue;
    const n = byId.get(id);
    if (n !== undefined)
      nodes.push({
        iri: n.iri,
        name: n.name,
        kind: n.kind,
        hops: hop,
        via: via.get(id) ?? "",
      });
  }
  const reachedIds = new Set(dist.keys());
  const inSubgraph = edges.filter(
    (e) => reachedIds.has(e.source) && reachedIds.has(e.target),
  );
  return { nodes, edges: inSubgraph };
}

export interface SearchHit {
  kind: "entity" | "page";
  iri: string | null;
  text: string;
  rank: number;
}

const SEARCH_SQL = `
  SELECT source_kind, source_id, text, ts_rank(ts, query) AS rank
  FROM search_chunk, plainto_tsquery('english', $1) query
  WHERE ts @@ query
  ORDER BY rank DESC LIMIT 20`;

/**
 * tsvector-only over `search_chunk` (migrations/0003). ponytail: no RRF/embedding
 * fusion — nothing populates `search_chunk.embedding` yet (no ingest wiring), so
 * hybrid ranking has nothing to fuse against; upgrade path is adding the embedding
 * leg to this same query the day an ingest pipeline starts writing rows here. Today
 * the table is also simply EMPTY (no writer at all), so this returns no hits until
 * one exists — that is honest, not a bug in this query.
 */
export async function search(
  query: string,
  x: Executor = getPool(),
): Promise<SearchHit[]> {
  const { rows } = await x.query<{
    source_kind: "entity" | "page";
    source_id: string;
    text: string;
    rank: number;
  }>(SEARCH_SQL, [query]);
  if (rows.length === 0) return [];
  const graph = await loadGraph(x);
  const byId = new Map(graph.nodes.map((n) => [n.id, n.iri]));
  return rows.map((r) => ({
    kind: r.source_kind,
    iri: r.source_kind === "entity" ? (byId.get(r.source_id) ?? null) : r.source_id,
    text: r.text,
    rank: r.rank,
  }));
}
