// @vitest-environment node
/**
 * The gate between a model answer and a card a person reads. Everything here is the
 * refusal path: a fabricated citation loses its card, and an unresolvable `change`
 * loses the change without losing the advice.
 */
import { describe, expect, it } from "vitest";

import type { EvidenceLine, EvidencePack } from "./evidence";
import { cardsFromAnswer, resolveChange } from "./suggest";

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
