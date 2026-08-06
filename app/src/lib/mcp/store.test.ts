// @vitest-environment node
/**
 * DB-free unit tests for the mcp/store.ts helpers `buildMcpServer`'s tools call —
 * `loadGraph`/`entityDetail` (store/graph.ts) are mocked the way tools.test.ts mocks
 * this module one layer up, so these exercise the real BFS/IRI-normalisation logic
 * without a database.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { Graph, GraphNode } from "../schemas/graph";

const loadGraph = vi.hoisted(() => vi.fn());
const entityDetail = vi.hoisted(() => vi.fn());
vi.mock("../store/graph", () => ({ loadGraph, entityDetail }));

const { getEntityByIri, neighborhood, search } = await import("./store");

const fakeExecutor = {} as Executor;

beforeEach(() => {
  vi.clearAllMocks();
});

function node(
  id: string,
  iri: string,
  kind: GraphNode["kind"] = "system" as GraphNode["kind"],
): GraphNode {
  return {
    id,
    iri,
    kind,
    name: iri,
    x: 0,
    y: 0,
    status: "published",
    updated: "today",
    updatedBy: "someone",
    domain: "d",
  };
}

const A = node("a", "bellbird:system/a");
const B = node("b", "bellbird:system/b");
const C = node("c", "bellbird:system/c");
const D = node("d", "bellbird:system/d");

const EDGES: Graph["edges"] = [
  { source: "a", target: "b", connector: "owns" },
  { source: "b", target: "c", connector: "relates" },
];

const GRAPH: Graph = {
  currentVersion: "v1",
  strata: {},
  kinds: {},
  connectors: {},
  nodes: [A, B, C, D],
  edges: EDGES,
  versions: [],
} as unknown as Graph;

describe("getEntityByIri", () => {
  it("resolves the short bellbird: form to entityDetail's node id", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    entityDetail.mockResolvedValueOnce({ entity: A });
    const detail = await getEntityByIri("bellbird:system/a", fakeExecutor);
    expect(entityDetail).toHaveBeenCalledWith("a", fakeExecutor);
    expect(detail).toEqual({ entity: A });
  });

  it("resolves the full https:// IRI form the same way", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    entityDetail.mockResolvedValueOnce({ entity: A });
    await getEntityByIri("https://ont.bellbird.coffee/system/a", fakeExecutor);
    expect(entityDetail).toHaveBeenCalledWith("a", fakeExecutor);
  });

  it("returns null when no node matches", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    const detail = await getEntityByIri("bellbird:system/nope", fakeExecutor);
    expect(detail).toBeNull();
    expect(entityDetail).not.toHaveBeenCalled();
  });
});

describe("neighborhood", () => {
  it("returns null when the origin IRI does not resolve", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    const result = await neighborhood("bellbird:system/nope", 1, undefined, fakeExecutor);
    expect(result).toBeNull();
  });

  it("BFS one hop out from the origin", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    const result = await neighborhood("bellbird:system/a", 1, undefined, fakeExecutor);
    expect(result?.nodes.map((n) => n.iri)).toEqual(["bellbird:system/b"]);
    expect(result?.edges).toHaveLength(1);
  });

  it("BFS two hops out reaches the second-degree neighbour", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    const result = await neighborhood("bellbird:system/a", 2, undefined, fakeExecutor);
    expect(result?.nodes.map((n) => ({ iri: n.iri, hops: n.hops }))).toEqual([
      { iri: "bellbird:system/b", hops: 1 },
      { iri: "bellbird:system/c", hops: 2 },
    ]);
    // Both edges lie within the reached subgraph.
    expect(result?.edges).toHaveLength(2);
  });

  it("filters the walk to one connector type", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    // From A, the only edge is 'owns' — filtering to 'relates' reaches nothing.
    const result = await neighborhood("bellbird:system/a", 2, "relates", fakeExecutor);
    expect(result?.nodes).toEqual([]);
    expect(result?.edges).toEqual([]);
  });

  it("an isolated node has an empty neighbourhood, not an error", async () => {
    loadGraph.mockResolvedValueOnce(GRAPH);
    const result = await neighborhood("bellbird:system/d", 2, undefined, fakeExecutor);
    expect(result).toEqual({ nodes: [], edges: [] });
  });
});

describe("search", () => {
  it("maps chunk rows to typed hits, resolving entity ids to IRIs", async () => {
    const query = vi.fn().mockResolvedValueOnce({
      rows: [
        { source_kind: "entity", source_id: "a", text: "espresso", rank: 0.9 },
        { source_kind: "page", source_id: "brewing", text: "brew guide", rank: 0.4 },
      ],
    });
    loadGraph.mockResolvedValueOnce(GRAPH);
    const hits = await search("espresso", { query });
    expect(hits).toEqual([
      { kind: "entity", iri: "bellbird:system/a", text: "espresso", rank: 0.9 },
      { kind: "page", iri: "brewing", text: "brew guide", rank: 0.4 },
    ]);
  });

  it("an entity hit whose id has fallen out of the graph resolves to a null IRI", async () => {
    const query = vi.fn().mockResolvedValueOnce({
      rows: [{ source_kind: "entity", source_id: "gone", text: "x", rank: 0.1 }],
    });
    loadGraph.mockResolvedValueOnce(GRAPH);
    const hits = await search("x", { query });
    expect(hits).toEqual([{ kind: "entity", iri: null, text: "x", rank: 0.1 }]);
  });

  // 0030 made the glossary searchable, so `term` is a third source_kind. Its
  // source_id is already the concept's IRI and must pass through untouched — routed
  // down the entity branch it would be looked up as a node id and resolve to null,
  // which is a hit the caller cannot follow.
  it("passes a term hit's IRI through without a node lookup", async () => {
    const query = vi.fn().mockResolvedValueOnce({
      rows: [
        {
          source_kind: "term",
          source_id: "bellbird:term/crema",
          text: "Crema",
          rank: 0.5,
        },
      ],
    });
    loadGraph.mockResolvedValueOnce(GRAPH);
    const hits = await search("crema", { query });
    expect(hits).toEqual([
      { kind: "term", iri: "bellbird:term/crema", text: "Crema", rank: 0.5 },
    ]);
  });

  it("short-circuits on no rows without touching loadGraph", async () => {
    const query = vi.fn().mockResolvedValueOnce({ rows: [] });
    const hits = await search("nothing", { query });
    expect(hits).toEqual([]);
    expect(loadGraph).not.toHaveBeenCalled();
  });
});
