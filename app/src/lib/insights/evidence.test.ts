// @vitest-environment node
/**
 * The graph half of the evidence pack, against a real oxigraph store loaded with a
 * hand-written miniature of the seed's shape (kind classes carrying `weave:kindId`,
 * connectors carrying `weave:connectorId`, entities carrying `weave:nodeId`). The
 * SQL halves take an `Executor`, so they are faked the way drift's checks are.
 */
import { namedNode, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";
import { MAIN_GRAPH } from "../store/triples";

import {
  claimEvidence,
  documentEvidence,
  graphEvidence,
  nearDuplicate,
  normaliseLabel,
  renderEvidence,
  wikiEvidence,
} from "./evidence";

const TTL = `
@prefix b: <https://ont.bellbird.coffee/> .
@prefix w: <https://weave.io/ontology/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

w:Task w:kindId "task" ; rdfs:label "Task" .
w:Ghost w:kindId "ghost" ; rdfs:label "Ghost" .
b:serving w:connectorId "serving" ; rdfs:label "Serving" .

<https://ont.bellbird.coffee/task/make-drink> a w:Task ; w:nodeId "task-drink" ;
  rdfs:label "Make drink" ; rdfs:comment "Pull a shot." .
<https://ont.bellbird.coffee/task/make-drinks> a w:Task ; w:nodeId "task-drinks" ;
  rdfs:label "Make drinks" .
<https://ont.bellbird.coffee/task/lonely> a w:Task ; w:nodeId "task-lonely" ;
  rdfs:label "Lonely task" .

<https://ont.bellbird.coffee/task/make-drink> b:serving
  <https://ont.bellbird.coffee/task/make-drinks> .
`;

const loaded = (): Store => {
  const store = new Store();
  store.load(TTL, { format: "text/turtle", to_graph_name: namedNode(MAIN_GRAPH) });
  return store;
};

const notesFor = (ref: string, lines: readonly { ref: string; note: string }[]) =>
  lines.filter((l) => l.ref === ref).map((l) => l.note);

const executorWith = (rows: unknown[]): Executor =>
  ({ query: () => Promise.resolve({ rows }) }) as unknown as Executor;

describe("normaliseLabel / nearDuplicate", () => {
  it("collapses case and punctuation", () => {
    expect(normaliseLabel("Cash-up")).toBe("cashup");
    expect(nearDuplicate("Cash-up", "cash up")).toBe(true);
  });

  it("flags a one-edit difference on a long enough label", () => {
    expect(nearDuplicate("Make drink", "Make drinks")).toBe(true);
  });

  it("does not flag two short labels that merely rhyme", () => {
    expect(nearDuplicate("Bin", "Bar")).toBe(false);
    expect(nearDuplicate("Kitchen", "Cupboard")).toBe(false);
  });
});

describe("graphEvidence", () => {
  const { lines, rows, connectors, kinds } = graphEvidence(loaded());

  it("reads the vocabulary a promoted change is allowed to use", () => {
    expect([...connectors.keys()]).toEqual(["serving"]);
    expect(kinds).toEqual(new Set(["task", "ghost"]));
    expect(rows.map((r) => r.nodeId).sort((a, b) => a.localeCompare(b))).toEqual([
      "task-drink",
      "task-drinks",
      "task-lonely",
    ]);
  });

  it("finds the entity that connects to nothing", () => {
    expect(notesFor("https://ont.bellbird.coffee/task/lonely", lines)).toContain(
      "connects to nothing in the model",
    );
  });

  it("finds the entity everything points at that points at nothing", () => {
    expect(notesFor("https://ont.bellbird.coffee/task/make-drinks", lines)).toContain(
      "other entities point at it, it points at nothing",
    );
  });

  it("finds the entities with no description, and not the one with one", () => {
    expect(notesFor("https://ont.bellbird.coffee/task/make-drink", lines)).not.toContain(
      "carries no description",
    );
    expect(notesFor("https://ont.bellbird.coffee/task/make-drinks", lines)).toContain(
      "carries no description",
    );
  });

  it("finds the declared type nobody instantiated", () => {
    expect(notesFor("ghost", lines)).toEqual(["a declared type with no instances"]);
    // `task` has three instances, so it is not a sparse region.
    expect(notesFor("task", lines)).toEqual([]);
  });

  it("finds the near-duplicate label pair, naming both sides", () => {
    const duplicates = lines.filter((l) => l.note.startsWith("label is close to"));
    expect(duplicates).toHaveLength(1);
    // The scan reports one side as the ref and the other inside the note; SPARQL
    // decides which is which, so assert the pair and not the direction.
    const both = `${duplicates[0].ref} ${duplicates[0].note}`;
    expect(both).toContain("https://ont.bellbird.coffee/task/make-drink)");
    expect(both).toContain("https://ont.bellbird.coffee/task/make-drinks");
  });
});

describe("the SQL evidence sources", () => {
  it("says when a wiki page names no entity", async () => {
    const lines = await wikiEvidence(
      executorWith([{ path: "ops/close", links: 0, excerpt: "We cash up at 4." }]),
    );
    expect(lines[0]).toEqual({
      source: "wiki",
      ref: "ops/close",
      label: "ops/close",
      note: "names no entity. Opening text: We cash up at 4.",
    });
  });

  it("carries the rejection reason a document's dropped change recorded", async () => {
    const lines = await documentEvidence(
      executorWith([
        {
          id: "doc-1",
          filename: "price-list.md",
          seq: 3,
          status: "rejected",
          note: "Roastery supplies Beans",
          review_note: "References Roastery, which the ontology does not define",
        },
      ]),
    );
    expect(lines[0].ref).toBe("doc-1");
    expect(lines[0].note).toContain("change 3 is rejected");
    expect(lines[0].note).toContain("does not define");
  });

  it("carries the transcript line behind an unconfirmed claim", async () => {
    const lines = await claimEvidence(
      executorWith([
        {
          id: "412",
          text: "Cold brew drives repeat visits",
          status: "pending",
          note: null,
          technique: "laddering",
          said: "Regulars come back for the cold brew",
          speaker: "Sam",
        },
      ]),
    );
    expect(lines[0]).toEqual({
      source: "claim",
      ref: "412",
      label: "Cold brew drives repeat visits",
      note: 'pending claim from a laddering session. Sam said: "Regulars come back for the cold brew"',
    });
  });
});

describe("renderEvidence", () => {
  it("says so out loud when a source found nothing", () => {
    expect(renderEvidence([])).toBe("(nothing found)");
  });

  it("puts the citable ref first on every line", () => {
    expect(
      renderEvidence([
        { source: "wiki", ref: "ops/close", label: "Close", note: "thin" },
      ]),
    ).toBe("- ops/close — Close: thin");
  });
});
