// @vitest-environment node
/**
 * DB-free unit tests for `listGoals`/`driversSlice` — 16%/0% before this file,
 * nothing exercises the real Postgres-backed implementation (the route runs
 * against the store-fixture). `loadGraph` is mocked (its own tests exist).
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { Graph } from "../schemas/graph";

const loadGraph = vi.hoisted(() => vi.fn());
vi.mock("./graph", () => ({ loadGraph }));

const { driversSlice, listGoals } = await import("./goals");

function fakeExecutor(rows: unknown[]): Executor {
  return { query: vi.fn(() => Promise.resolve({ rows })) } as unknown as Executor;
}

describe("listGoals", () => {
  it("unwraps each row's goal column", async () => {
    const goal = { id: "g1", name: "Loyalty growth", links: [] };
    const x = fakeExecutor([{ goal }]);
    await expect(listGoals(x)).resolves.toEqual([goal]);
  });

  it("is empty when there are no goal rows", async () => {
    const x = fakeExecutor([]);
    await expect(listGoals(x)).resolves.toEqual([]);
  });
});

describe("driversSlice", () => {
  it("derives drivers from the graph and pairs them with the raw goals", async () => {
    const graph = {
      currentVersion: "v1",
      strata: {},
      kinds: {},
      connectors: {},
      nodes: [],
      edges: [],
      versions: [],
    } as unknown as Graph;
    loadGraph.mockResolvedValueOnce(graph);
    const goal = { id: "g1", name: "Loyalty growth", links: [] };
    const x = fakeExecutor([{ goal }]);
    const slice = await driversSlice(x);
    expect(slice.goals).toEqual([goal]);
    expect(Array.isArray(slice.drivers)).toBe(true);
  });
});
