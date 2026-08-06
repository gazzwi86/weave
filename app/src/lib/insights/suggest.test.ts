// @vitest-environment node
/**
 * The gate between a model answer and a card a person reads. Everything here is the
 * refusal path: a fabricated citation loses its card, and an unresolvable `change`
 * loses the change without losing the advice.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import type { EvidenceLine, EvidencePack } from "./evidence";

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

import { cardsFromAnswer, resolveChange, suggestCards } from "./suggest";

const TASK = "https://ont.bellbird.coffee/task/make-drink";
const GOAL = "https://ont.bellbird.coffee/goal/loyalty";

const line = (ref: string): EvidenceLine => ({
  source: "entity",
  ref,
  label: ref,
  note: "n",
});

const pack: EvidencePack = {
  graph: [line(TASK), line(GOAL)],
  wiki: [{ source: "wiki", ref: "ops/close", label: "ops/close", note: "thin" }],
  documents: [],
  claims: [],
  refs: new Set([TASK, GOAL, "ops/close"]),
  entities: new Map([
    [
      TASK,
      {
        iri: TASK,
        nodeId: "task-drink",
        label: "Make drink",
        described: true,
        kindId: "task",
      },
    ],
    [
      GOAL,
      {
        iri: GOAL,
        nodeId: "goal-loy",
        label: "Loyalty",
        described: false,
        kindId: "goal",
      },
    ],
  ]),
  connectors: new Map([["serving", "Serving"]]),
  kinds: new Set(["task", "goal"]),
};

const answer = (cards: unknown[]): string => JSON.stringify({ cards });

const card = (over: Record<string, unknown> = {}) => ({
  kind: "suggested-link",
  title: "t",
  rationale: "r",
  citations: [TASK],
  change: null,
  ...over,
});

describe("cardsFromAnswer", () => {
  it("keeps a card whose citations all name evidence", () => {
    const cards = cardsFromAnswer(
      pack,
      answer([card({ citations: [TASK, "ops/close"] })]),
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].citations).toEqual([
      { source: "entity", ref: TASK, label: TASK },
      { source: "wiki", ref: "ops/close", label: "ops/close" },
    ]);
  });

  it("throws away a card citing a ref the evidence never held", () => {
    expect(
      cardsFromAnswer(pack, answer([card({ citations: [TASK, "wiki/invented"] })])),
    ).toEqual([]);
  });

  it("throws away a card that cites nothing at all", () => {
    expect(cardsFromAnswer(pack, answer([card({ citations: [] })]))).toEqual([]);
  });

  it("reads a fenced answer", () => {
    const fenced = "```json\n" + answer([card()]) + "\n```";
    expect(cardsFromAnswer(pack, fenced)).toHaveLength(1);
  });

  it("keeps a card citing a wiki page the model fetched itself via a tool call, not the pack", () => {
    const toolCalls = [
      {
        name: "get_wiki_page",
        args: { path: "domains/front-of-house/till-procedures" },
        value: { title: "Till procedures", body: ["Square POS is the source of truth."] },
      },
    ];
    const cards = cardsFromAnswer(
      pack,
      answer([card({ citations: ["domains/front-of-house/till-procedures"] })]),
      toolCalls,
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].citations).toEqual([
      {
        source: "wiki",
        ref: "domains/front-of-house/till-procedures",
        label: "Till procedures",
      },
    ]);
  });

  it("keeps a card mixing one pack ref and one tool-fetched ref — no all-or-nothing loss", () => {
    const toolCalls = [
      {
        name: "get_wiki_page",
        args: { path: "domains/front-of-house/till-procedures" },
        value: { title: "Till procedures", body: [] },
      },
    ];
    const cards = cardsFromAnswer(
      pack,
      answer([card({ citations: [TASK, "domains/front-of-house/till-procedures"] })]),
      toolCalls,
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].citations).toEqual([
      { source: "entity", ref: TASK, label: TASK },
      {
        source: "wiki",
        ref: "domains/front-of-house/till-procedures",
        label: "Till procedures",
      },
    ]);
  });

  it("still drops a card citing a ref the model never actually fetched", () => {
    const toolCalls = [
      { name: "get_wiki_page", args: { path: "ops/real" }, value: { title: "Real" } },
    ];
    expect(
      cardsFromAnswer(pack, answer([card({ citations: ["ops/invented"] })]), toolCalls),
    ).toEqual([]);
  });

  it("accepts a get_entity fetch too, falling back to the raw IRI without a name", () => {
    const iri = "https://ont.bellbird.coffee/task/fetched-only";
    const toolCalls = [{ name: "get_entity", args: { iri }, value: {} }];
    const cards = cardsFromAnswer(pack, answer([card({ citations: [iri] })]), toolCalls);
    expect(cards).toHaveLength(1);
    expect(cards[0].citations).toEqual([{ source: "entity", ref: iri, label: iri }]);
  });

  it("ignores a call to an unrecognised tool and a failed call's args shape", () => {
    const toolCalls = [
      { name: "search", args: { query: "x" }, value: { results: [] } },
      { name: "get_wiki_page", args: { path: 42 }, value: { title: "x" } },
    ];
    expect(
      cardsFromAnswer(pack, answer([card({ citations: ["ops/anything"] })]), toolCalls),
    ).toEqual([]);
  });
});

describe("resolveChange", () => {
  it("builds the exact triple a link suggestion promotes", () => {
    expect(
      resolveChange(pack, { subject: TASK, connector: "serving", object: GOAL }, "note"),
    ).toEqual({
      entity: "Make drink",
      kind: "task",
      tag: "ADD",
      note: "note",
      triples: [
        {
          op: "add",
          s: TASK,
          p: "https://ont.bellbird.coffee/serving",
          o: { type: "iri", value: GOAL },
        },
      ],
    });
  });

  it("refuses a connector the ontology does not define", () => {
    expect(
      resolveChange(pack, { subject: TASK, connector: "invented", object: GOAL }, "n"),
    ).toBeNull();
  });

  it("refuses an endpoint that is not in the evidence", () => {
    expect(
      resolveChange(
        pack,
        { subject: TASK, connector: "serving", object: "urn:made-up" },
        "n",
      ),
    ).toBeNull();
  });

  it("refuses a new entity of a kind the ontology does not define", () => {
    expect(
      resolveChange(
        pack,
        { entity: "Roastery", entityKind: "roastery", tag: "ADD" },
        "n",
      ),
    ).toBeNull();
  });

  it("keeps the advice when the change cannot be built", () => {
    const cards = cardsFromAnswer(
      pack,
      answer([card({ change: { subject: TASK, connector: "invented", object: GOAL } })]),
    );
    expect(cards).toHaveLength(1);
    expect(cards[0].change).toBeNull();
  });
});

describe("suggestCards tool wiring", () => {
  // Nothing in the pack, everything in the wiring: the default oxigraph store is
  // empty here and a fake executor answers every SQL half with no rows, which is
  // enough to reach the model call that is actually under test.
  const empty = { query: () => Promise.resolve({ rows: [] }) } as unknown as Executor;

  it("hands the model exactly the tools prompts/insights.suggest.md declares", async () => {
    complete.mockResolvedValueOnce(JSON.stringify({ cards: [] }));
    expect(await suggestCards(empty)).toEqual([]);
    const opts = complete.mock.calls[0]?.[3] as { tools: Record<string, unknown> };
    expect(Object.keys(opts.tools)).toEqual([
      "search",
      "get_entity",
      "get_wiki_page",
      "glossary_lookup",
    ]);
  });

  it("runs a lookup the model actually makes, rather than refusing it for lack of identity", async () => {
    let observed = "";
    complete.mockImplementationOnce(
      async (_tier: string, _prompt: string, _x: unknown, opts: unknown) => {
        const { tools } = opts as {
          tools: Record<string, { execute: (a: unknown) => Promise<string> }>;
        };
        observed = await tools.get_wiki_page.execute({ path: "ops/nope.md" });
        return JSON.stringify({ cards: [] });
      },
    );
    // No `requestedBy`: whoever queued the run is gone, so this runs as
    // SYSTEM_PRINCIPAL, which `runTool` accepts for a read tool. A null principal
    // would have answered "this tool needs a caller identity" instead.
    await suggestCards(empty);
    expect(observed).toBe("No wiki page at 'ops/nope.md'.");
  });
});
