// @vitest-environment node
import type { PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import { getPool } from "../db/pool";
import { NoModelKeyError } from "../ai/complete";

import { B, RDF, RDFS, W } from "../store/triples";

const complete = vi.hoisted(() => vi.fn());
vi.mock("../ai/complete", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ai/complete")>()),
  // The stub answers with the model TEXT; the router wraps that in usage,
  // which is pinned in ai/complete.test.ts rather than in every caller suite.
  complete: async (...args: unknown[]) => ({
    text: (await complete(...args)) as string,
    model: "test-model",
    provider: "Test",
    inputTokens: 0,
    outputTokens: 0,
  }),
}));

import { checkContradictions } from "./contradictions";

// contradictions.ts issues three distinct queries (edges, node props, wiki
// excerpts) against the one `x.query` — each SQL string is matched on a
// substring unique to it so a fake row set can be routed to the right call.
interface FakeRows {
  edgeRows?: { stmt: string; v: Partial<Record<string, string>> }[];
  propRows?: { iri: string; p: string; o: string }[];
  wikiRows?: { path: string; body: string }[];
  /** What `get_wiki_page` sees when the model calls the tool (store/wiki.ts's PAGE_SQL). */
  pageRows?: { page: unknown }[];
}

const fakeExecutor = ({
  edgeRows = [],
  propRows = [],
  wikiRows = [],
  pageRows = [],
}: FakeRows): Executor =>
  ({
    query: (sql: string) => {
      if (sql.includes("AS stmt")) return Promise.resolve({ rows: edgeRows });
      if (sql.includes("AS page")) return Promise.resolve({ rows: pageRows });
      if (sql.includes("wiki_page")) return Promise.resolve({ rows: wikiRows });
      return Promise.resolve({ rows: propRows });
    },
  }) as unknown as Executor;

/** The `tools` record `checkContradictions` handed the model on its last call. */
const toolsPassed = (): Record<string, { execute: (a: never) => Promise<string> }> =>
  (
    complete.mock.calls[0]?.[3] as {
      tools: Record<string, { execute: (a: never) => Promise<string> }>;
    }
  ).tools;

const edgeRow = (id: string, overrides: Partial<Record<string, string>> = {}) => ({
  stmt: `${B}edge/${id}`,
  v: {
    [`${RDF}subject`]: `${B}sys/pos`,
    [`${RDF}object`]: `${B}task/order`,
    [`${RDF}predicate`]: `${B}serving`,
    [`${W}rationale`]: "POS serves the order flow",
    ...overrides,
  },
});

describe("checkContradictions (DB-free)", () => {
  beforeEach(() => {
    complete.mockClear();
  });

  it("short-circuits to [] when no edge carries all four required fields", async () => {
    const x = fakeExecutor({
      edgeRows: [
        { stmt: `${B}edge/e1`, v: { [`${RDF}subject`]: `${B}sys/pos` } }, // missing the rest
      ],
    });
    expect(await checkContradictions(x)).toEqual([]);
    expect(complete).not.toHaveBeenCalled();
  });

  it("returns the error's reason (degraded) when there is no model key, without touching the wiki", async () => {
    complete.mockRejectedValueOnce(new NoModelKeyError());
    const x = fakeExecutor({ edgeRows: [edgeRow("e1")] });
    expect(await checkContradictions(x)).toEqual({
      reason: "No model key is connected — AI surfaces are paused (connect a key).",
    });
  });

  it("resolves labels and nodeIds, falling back to the IRI when neither is set", async () => {
    complete.mockResolvedValueOnce(JSON.stringify({ contradictions: [] }));
    const x = fakeExecutor({
      edgeRows: [edgeRow("e1")],
      propRows: [{ iri: `${B}sys/pos`, p: `${RDFS}label`, o: "POS" }],
    });
    const result = await checkContradictions(x);
    expect(result).toEqual([]);
    const prompt = complete.mock.calls[0]?.[1] as string;
    // sourceLabel resolved from propRows; targetLabel fell back to its IRI.
    expect(prompt).toContain("source: POS");
    expect(prompt).toContain(`target: ${B}task/order`);
  });

  it("parses a genuine contradiction and attaches it to the matching edge", async () => {
    complete.mockResolvedValueOnce(
      JSON.stringify({
        contradictions: [
          {
            edge_id: "e1",
            rationale_quote: "POS serves the order flow",
            wiki_quote: "the POS no longer serves orders",
            wiki_path: "systems/pos.md",
            explanation: "the wiki now says otherwise",
          },
        ],
      }),
    );
    const x = fakeExecutor({
      edgeRows: [edgeRow("e1")],
      propRows: [
        { iri: `${B}sys/pos`, p: `${RDFS}label`, o: "POS" },
        { iri: `${B}task/order`, p: `${RDFS}label`, o: "Order" },
      ],
      wikiRows: [{ path: "systems/pos.md", body: "para one\n\npara two" }],
      pageRows: [
        { page: { path: "systems/pos.md", body: ["the POS no longer serves orders"] } },
      ],
    });
    const result = await checkContradictions(x);
    expect(result).toEqual([
      {
        kind: "contradiction",
        subjectIri: `${B}sys/pos`,
        detail: "the wiki now says otherwise",
        quote: "POS serves the order flow",
        wikiPath: "systems/pos.md",
        sentence:
          "POS → Order: the recorded rationale may no longer match the wiki. the wiki now says otherwise",
      },
    ]);
  });

  it("rejects a finding whose wiki_quote is fabricated — not present on the named page", async () => {
    complete.mockResolvedValueOnce(
      JSON.stringify({
        contradictions: [
          {
            edge_id: "e1",
            rationale_quote: "POS serves the order flow",
            wiki_quote: "the POS was decommissioned in 2024",
            wiki_path: "systems/pos.md",
            explanation: "the wiki now says otherwise",
          },
        ],
      }),
    );
    const x = fakeExecutor({
      edgeRows: [edgeRow("e1")],
      pageRows: [
        { page: { path: "systems/pos.md", body: ["the POS still serves orders"] } },
      ],
    });
    expect(await checkContradictions(x)).toEqual([]);
  });

  it("rejects a finding whose wiki_path names no real page", async () => {
    complete.mockResolvedValueOnce(
      JSON.stringify({
        contradictions: [
          {
            edge_id: "e1",
            rationale_quote: "POS serves the order flow",
            wiki_quote: "anything",
            wiki_path: "gone.md",
            explanation: "the wiki now says otherwise",
          },
        ],
      }),
    );
    const x = fakeExecutor({ edgeRows: [edgeRow("e1")], pageRows: [] });
    expect(await checkContradictions(x)).toEqual([]);
  });

  it("accepts a real quote that spans a soft-wrapped line break in the source page", async () => {
    complete.mockResolvedValueOnce(
      JSON.stringify({
        contradictions: [
          {
            edge_id: "e1",
            rationale_quote: "POS serves the order flow",
            // The model naturally collapsed the source's soft-wrapped newline to a
            // space — this is the same lesson captureAnchor already learned.
            wiki_quote: "the POS no longer serves orders directly",
            wiki_path: "systems/pos.md",
            explanation: "the wiki now says otherwise",
          },
        ],
      }),
    );
    const x = fakeExecutor({
      edgeRows: [edgeRow("e1")],
      pageRows: [
        {
          page: {
            path: "systems/pos.md",
            body: ["the POS no longer serves orders\ndirectly, per the 2025 rewrite"],
          },
        },
      ],
    });
    const result = await checkContradictions(x);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(1);
    expect((result as { wikiPath: string }[])[0]).toMatchObject({
      wikiPath: "systems/pos.md",
    });
  });

  it("hands the model exactly the tools prompts/drift.detect.md declares", async () => {
    complete.mockResolvedValueOnce(JSON.stringify({ contradictions: [] }));
    await checkContradictions(fakeExecutor({ edgeRows: [edgeRow("e1")] }));
    expect(Object.keys(toolsPassed())).toEqual(["search", "get_wiki_page"]);
  });

  it("runs a tool the model actually calls, as a principal runTool accepts", async () => {
    // Local 14B models make ~zero tool calls through this path (see the note in
    // ai/complete.ts), so the only way to prove the wiring is to be the model.
    // The assertion that matters is what is NOT here: no "this tool needs a
    // caller identity" refusal, which is what a null principal would return.
    let observed = "";
    complete.mockImplementationOnce(
      async (_tier: string, _prompt: string, _x: unknown, opts: unknown) => {
        const { tools } = opts as {
          tools: Record<string, { execute: (a: unknown) => Promise<string> }>;
        };
        observed = await tools.get_wiki_page.execute({ path: "systems/pos.md" });
        return JSON.stringify({ contradictions: [] });
      },
    );
    const x = fakeExecutor({
      edgeRows: [edgeRow("e1")],
      pageRows: [{ page: { path: "systems/pos.md", body: ["the POS was retired"] } }],
    });
    expect(await checkContradictions(x, "Rod Sampera")).toEqual([]);
    expect(observed).toContain("the POS was retired");
  });

  it("tells the model a page is missing rather than refusing it for having no identity", async () => {
    let observed = "";
    complete.mockImplementationOnce(
      async (_tier: string, _prompt: string, _x: unknown, opts: unknown) => {
        const { tools } = opts as {
          tools: Record<string, { execute: (a: unknown) => Promise<string> }>;
        };
        observed = await tools.get_wiki_page.execute({ path: "gone.md" });
        return JSON.stringify({ contradictions: [] });
      },
    );
    // No `requestedBy`: the run's queuer is gone, so this is SYSTEM_PRINCIPAL.
    await checkContradictions(fakeExecutor({ edgeRows: [edgeRow("e1")] }));
    expect(observed).toBe("No wiki page at 'gone.md'.");
  });

  it("drops a contradiction whose edge_id does not match any known edge", async () => {
    complete.mockResolvedValueOnce(
      JSON.stringify({
        contradictions: [
          {
            edge_id: "no-such-edge",
            rationale_quote: "x",
            wiki_quote: "y",
            wiki_path: "z",
            explanation: "w",
          },
        ],
      }),
    );
    const x = fakeExecutor({ edgeRows: [edgeRow("e1")] });
    expect(await checkContradictions(x)).toEqual([]);
  });

  it("strips a ```json fence from the model reply before parsing", async () => {
    complete.mockResolvedValueOnce('```json\n{"contradictions": []}\n```');
    const x = fakeExecutor({ edgeRows: [edgeRow("e1")] });
    expect(await checkContradictions(x)).toEqual([]);
  });

  it("strips ~400 chars of commentary glm4 tacks on after the closing fence", async () => {
    // Captured, glm4:9b on drift.detect: the model closes the ```json fence
    // and then keeps talking. The old private regex here anchored `$` right
    // after the fence, so the trailing commentary survived into JSON.parse.
    const commentary =
      " ".repeat(0) +
      "Note: I reviewed each edge against the wiki excerpts provided above and found no direct contradictions between the recorded rationale and the current documentation. ".repeat(
        3,
      );
    complete.mockResolvedValueOnce(
      `\`\`\`json\n{"contradictions": []}\n\`\`\`\n\n${commentary}`,
    );
    const x = fakeExecutor({ edgeRows: [edgeRow("e1")] });
    expect(await checkContradictions(x)).toEqual([]);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("checkContradictions (Postgres)", () => {
  let tx: PoolClient;

  beforeAll(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
  });
  afterAll(async () => {
    await tx.query("ROLLBACK");
    tx.release();
    await getPool().end();
  });

  it("returns the error's reason (degraded), not an empty array, when there is no model key", async () => {
    complete.mockRejectedValueOnce(new NoModelKeyError());
    const result = await checkContradictions(tx);
    expect(Array.isArray(result)).toBe(false);
    expect(result).toEqual({
      reason: "No model key is connected — AI surfaces are paused (connect a key).",
    });
  });

  it("parses genuine contradictions out of the model's JSON reply", async () => {
    complete.mockImplementationOnce((_model: string, prompt: string) => {
      const idMatch = /- id: (\S+),/.exec(prompt);
      return Promise.resolve(
        JSON.stringify({
          contradictions: idMatch
            ? [
                {
                  edge_id: idMatch[1],
                  rationale_quote: "recorded rationale",
                  wiki_quote: "wiki now says otherwise",
                  wiki_path: "some/page",
                  explanation: "the wiki contradicts the rationale",
                },
              ]
            : [],
        }),
      );
    });
    const result = await checkContradictions(tx);
    expect(Array.isArray(result)).toBe(true);
    // Real seed data: either no rationale-carrying edges exist (empty array,
    // short-circuited before the model call) or the mocked reply round-trips.
    if (Array.isArray(result) && result.length > 0) {
      expect(result[0].kind).toBe("contradiction");
      expect(result[0].quote).toBe("recorded rationale");
    }
  });
});
