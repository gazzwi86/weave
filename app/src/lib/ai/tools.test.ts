// @vitest-environment node
/**
 * The INTERNAL exposure of the graph tools: what the app's own model calls may
 * reach, what they may not, and what a tool result looks like once it has to fit
 * in a small model's context.
 *
 * Store-touching modules are mocked exactly as `mcp/tools.test.ts` mocks them, so
 * these tests exercise the registry's gate and the model adapter, not the database.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

const search = vi.hoisted(() => vi.fn());
const getEntityByIri = vi.hoisted(() => vi.fn());
const neighborhood = vi.hoisted(() => vi.fn());
vi.mock("../mcp/store", () => ({ search, getEntityByIri, neighborhood }));

const checkQuery = vi.hoisted(() => vi.fn());
const guardedQuery = vi.hoisted(() => vi.fn());
vi.mock("../sparql/guarded", () => ({ checkQuery, guardedQuery }));

const { forModel, modelTools, modelCallable, MODEL_RESULT_BUDGET } =
  await import("./tools");
const { GRAPH_TOOLS } = await import("../tools/registry");

const x = {} as Executor;
const READER = { userId: "u-reader", role: "reader", tokenId: "t1", label: "l" };

/** The read half of `PUBLISHED_TOOLS`, spelled out so this test fails when it moves. */
const PUBLISHED_READS = [
  "search",
  "get_entity",
  "get_wiki_page",
  "neighborhood",
  "glossary_lookup",
  "sparql",
];

describe("the model's tool surface", () => {
  /**
   * There is no default set and no `MODEL_DEFAULT`: it was dead code. Every
   * caller passes a prompt's own `meta.tools`, which the schema defaults to `[]`,
   * so the fifteen-tool default was never once constructed. A prompt names what it
   * wants; `modelCallable()` says what it may name.
   */
  it("offers the published read set and no write tool", () => {
    expect(modelCallable().toSorted((a, b) => a.localeCompare(b))).toEqual(
      [...PUBLISHED_READS].sort((a, b) => a.localeCompare(b)),
    );
    for (const name of modelCallable()) {
      expect(GRAPH_TOOLS[name].access).toBe("read");
    }
  });

  it("refuses a held-back read tool by name, and names the way to reach it", () => {
    expect(() => modelTools({ principal: READER, x }, ["may_i"])).toThrow(
      /held back .*WEAVE_TOOLS_EXTRA=may_i/s,
    );
    expect(modelCallable()).not.toContain("may_i");
  });

  it("offers a held-back read tool once WEAVE_TOOLS_EXTRA names it", () => {
    vi.stubEnv("WEAVE_TOOLS_EXTRA", "may_i");
    try {
      expect(Object.keys(modelTools({ principal: READER, x }, ["may_i"]))).toEqual([
        "may_i",
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses run_derivation to a model: it persists derived facts", () => {
    expect(GRAPH_TOOLS.run_derivation.access).toBe("write");
    expect(() => modelTools({ principal: READER, x }, ["run_derivation"])).toThrow(
      /not model-callable/,
    );
  });

  it("makes every tool declare a side, and every write tool declare what it costs", () => {
    for (const [name, def] of Object.entries(GRAPH_TOOLS)) {
      expect(["read", "write"], name).toContain(def.access);
      // A write tool with no permission would be a tool anyone could call.
      if (def.access === "write") expect(def.permission, name).not.toBeNull();
    }
    expect(
      Object.entries(GRAPH_TOOLS)
        .filter(([, def]) => def.access === "write")
        .map(([name]) => name)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual([
      "apply_derivation",
      "open_proposal",
      "propose_mutations",
      "run_derivation",
      "write_wiki_page",
    ]);
  });

  it("refuses to hand a model a write tool, by name (§4: staged, never auto-merged)", () => {
    expect(() => modelTools({ principal: READER, x }, ["propose_mutations"])).toThrow(
      /propose_mutations/,
    );
    expect(() => modelTools({ principal: READER, x }, ["open_proposal"])).toThrow(
      /not model-callable/,
    );
  });

  it("gives a prompt the named subset it asked for, and nothing else", () => {
    const tools = modelTools({ principal: READER, x }, ["search", "get_entity"]);
    expect(Object.keys(tools).sort((a, b) => a.localeCompare(b))).toEqual([
      "get_entity",
      "search",
    ]);
  });

  it("throws on a tool name that does not exist", () => {
    expect(() => modelTools({ principal: READER, x }, ["delete_everything"])).toThrow(
      /delete_everything/,
    );
  });

  it("runs a read tool and returns its value as text", async () => {
    search.mockResolvedValueOnce([{ kind: "entity", iri: "bellbird:x/y" }]);
    const tools = modelTools({ principal: READER, x }, ["search"]);
    const out = await tools.search.execute({ query: "espresso" });
    expect(out).toContain("bellbird:x/y");
    expect(search).toHaveBeenCalledWith("espresso", x);
  });

  it("refuses every call from a caller with no identity (a pg-boss job)", async () => {
    search.mockClear();
    const tools = modelTools({ principal: null, x }, ["search"]);
    const out = await tools.search.execute({ query: "espresso" });
    expect(out).toContain("needs a caller identity");
    expect(search).not.toHaveBeenCalled();
  });

  it("sends a model-issued query through the same guard an external call gets", async () => {
    checkQuery.mockReturnValueOnce({ ok: false, detail: "SERVICE is blocked" });
    const tools = modelTools({ principal: READER, x }, ["sparql"]);
    const out = await tools.sparql.execute({ query: "SELECT * { SERVICE <x> {} }" });
    expect(out).toContain("SERVICE is blocked");
    expect(guardedQuery).not.toHaveBeenCalled();
  });

  it("returns a refusal as text rather than throwing at the model", async () => {
    getEntityByIri.mockResolvedValueOnce(null);
    const tools = modelTools({ principal: READER, x }, ["get_entity"]);
    const out = await tools.get_entity.execute({ iri: "bellbird:x/nope" });
    expect(out).toContain("No entity at");
  });
});

describe("truncation for a small context", () => {
  it("leaves a small result exactly as it was", () => {
    expect(forModel({ a: 1 })).toBe('{"a":1}');
  });

  it("drops rows from an oversized array and says how many it kept", () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({
      iri: `bellbird:x/${String(i)}`,
    }));
    const out = forModel(rows, 400);
    expect(out.length).toBeLessThan(600);
    expect(out).toContain("truncated");
    expect(out).toContain("of 500");
  });

  it("trims each array field of an object result and names each one", () => {
    const big = {
      nodes: Array.from({ length: 300 }, (_, i) => ({ iri: `n${String(i)}` })),
      edges: Array.from({ length: 300 }, (_, i) => ({ id: `e${String(i)}` })),
    };
    const out = forModel(big, 500);
    expect(out).toContain("nodes");
    expect(out).toContain("edges");
    expect(out).toContain("truncated");
  });

  it("still says so when the result is one huge value with no arrays to trim", () => {
    const out = forModel({ markdown: "x".repeat(5000) }, 200);
    expect(out).toContain("truncated");
    expect(out.length).toBeLessThan(400);
  });

  it("keeps the verdict when it clips a may_i result: only arrays are trimmed", () => {
    const verdict = {
      allowed: false,
      blocking: Array.from({ length: 200 }, (_, i) => ({ message: `v${String(i)}` })),
      warnings: Array.from({ length: 200 }, (_, i) => ({ message: `w${String(i)}` })),
      wouldDerive: Array.from({ length: 50 }, (_, i) => ({ s: `d${String(i)}` })),
    };
    const out = forModel(verdict, 400);
    expect(out).toContain('"allowed":false');
    expect(out).toContain("blocking");
    expect(out).toContain("truncated");
  });

  it("has a budget small enough for a 14B context window", () => {
    expect(MODEL_RESULT_BUDGET).toBeLessThanOrEqual(8000);
  });
});
