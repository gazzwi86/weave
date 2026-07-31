import { describe, expect, it } from "vitest";

import { expandCurie } from "@/lib/iri";
import type { AskResponse } from "@/lib/schemas/ask";
import type { QueryResponse } from "@/lib/schemas/query";

import {
  askAnswerFromResult,
  inferredEdgesFrom,
  termTipsFrom,
  wikiIndexFrom,
  withStratumColors,
} from "./derive";
import type { ExploreGraphData, ExploreNode } from "./types";

/**
 * Explore's pure derivation helpers — the KPI strip, ask-answer sentence, and
 * inferred-edge x-ray all trace back to these. Covers every branch: the
 * unconfirmed-term suffix, first-wiki-page-wins, the reasoner's two chain
 * rules minus already-asserted edges, and the ASK/SELECT/CONSTRUCT/no-result
 * sentence fork with singular/plural + zero-result wording.
 */

describe("withStratumColors", () => {
  it("assigns a stratum-token color to each stratum, keeping label/description", () => {
    const out = withStratumColors({ core: { label: "Core", description: "d" } });
    expect(out).toEqual({
      core: { label: "Core", description: "d", color: "var(--color-stratum-core)" },
    });
  });
});

describe("termTipsFrom", () => {
  it("builds a 'Defined as' line per entity, unconfirmed terms get a suffix", () => {
    const tips = termTipsFrom([
      { term: "Till", definition: "the register", status: "confirmed", entities: ["e1"] },
      {
        term: "POS",
        definition: "point of sale",
        status: "unconfirmed",
        entities: ["e1"],
      },
    ]);
    expect(tips.e1).toBe(
      "Defined as: Till — the register\n\nDefined as: POS (unconfirmed) — point of sale",
    );
  });

  it("is empty for no terms", () => {
    expect(termTipsFrom([])).toEqual({});
  });
});

describe("wikiIndexFrom", () => {
  it("indexes the first page that links each entity, ignoring a later duplicate", () => {
    const index = wikiIndexFrom([
      { id: "p1", title: "First", entities: ["e1"] },
      { id: "p2", title: "Second", entities: ["e1"] },
    ]);
    expect(index.e1).toEqual({ id: "p1", title: "First" });
  });

  it("treats a page with no entities field as linking nothing", () => {
    expect(wikiIndexFrom([{ id: "p1", title: "First" }])).toEqual({});
  });
});

describe("inferredEdgesFrom", () => {
  it("infers A influences C from A influences B + B manages/composed C", () => {
    const edges = inferredEdgesFrom([
      { source: "a", target: "b", connector: "influences" },
      { source: "b", target: "c", connector: "manages" },
    ]);
    expect(edges).toEqual([{ source: "a", target: "c", connector: "influences" }]);
  });

  it("infers A owns C from A owns B + B composed C", () => {
    const edges = inferredEdgesFrom([
      { source: "a", target: "b", connector: "owns" },
      { source: "b", target: "c", connector: "composed" },
    ]);
    expect(edges).toEqual([{ source: "a", target: "c", connector: "owns" }]);
  });

  it("omits an inferred edge that is already asserted", () => {
    const edges = inferredEdgesFrom([
      { source: "a", target: "b", connector: "influences" },
      { source: "b", target: "c", connector: "manages" },
      { source: "a", target: "c", connector: "influences" },
    ]);
    expect(edges).toEqual([]);
  });

  it("infers nothing when no chain matches", () => {
    expect(
      inferredEdgesFrom([{ source: "a", target: "b", connector: "informs" }]),
    ).toEqual([]);
  });
});

const NODE = (over: Partial<ExploreNode> = {}): ExploreNode => ({
  id: "e1",
  kind: "component",
  name: "Square POS",
  x: 0,
  y: 0,
  iri: "bellbird:component/square-pos",
  status: "active",
  updated: "2026-07-20",
  updatedBy: "Aroha",
  domain: "payments",
  ...over,
});

const GRAPH = (over: Partial<ExploreGraphData> = {}): ExploreGraphData => ({
  strata: {},
  kinds: {
    component: { label: "Component", stratum: "systems", color: "#000", shape: "rect" },
  },
  connectors: {},
  nodes: [NODE()],
  edges: [],
  ...over,
});

const askResponse = (result: QueryResponse | undefined): AskResponse => ({
  sparql: "SELECT * WHERE { ?s ?p ?o }",
  repaired: false,
  result,
});

describe("askAnswerFromResult", () => {
  it("says the query could not run when there is no result", () => {
    const out = askAnswerFromResult(askResponse(undefined), GRAPH());
    expect(out.sentence).toBe("The generated query could not run.");
    expect(out.chips).toEqual([]);
  });

  it("renders an ASK result as yes/no", () => {
    const yes = askAnswerFromResult(
      askResponse({ form: "ASK", tookMs: 1, boolean: true, truncated: false }),
      GRAPH(),
    );
    expect(yes.sentence).toContain("yes.");
    const no = askAnswerFromResult(
      askResponse({ form: "ASK", tookMs: 1, boolean: false, truncated: false }),
      GRAPH(),
    );
    expect(no.sentence).toContain("no.");
  });

  it("says 'No bindings' for a SELECT with zero rows", () => {
    const out = askAnswerFromResult(
      askResponse({ form: "SELECT", tookMs: 1, rows: [], truncated: false }),
      GRAPH(),
    );
    expect(out.sentence).toBe("No bindings — the query matched nothing.");
  });

  it("pluralizes bindings and names a matching entity chip for a SELECT with rows", () => {
    const out = askAnswerFromResult(
      askResponse({
        form: "SELECT",
        tookMs: 1,
        rows: [{ s: expandCurie("bellbird:component/square-pos") }],
        truncated: false,
      }),
      GRAPH(),
    );
    expect(out.sentence).toBe(
      "1 binding from the published graph. 1 matching entity highlighted on the canvas.",
    );
    expect(out.chips).toEqual([
      { label: "Square POS", color: "var(--color-stratum-systems)" },
    ]);
    expect(out.spotlightIds).toEqual(["e1"]);
  });

  it("pluralizes 'entities' when more than one node matches", () => {
    const graph = GRAPH({
      nodes: [
        NODE({ id: "e1", iri: "bellbird:component/a" }),
        NODE({ id: "e2", iri: "bellbird:component/b" }),
      ],
    });
    const out = askAnswerFromResult(
      askResponse({
        form: "SELECT",
        tookMs: 1,
        rows: [
          {
            s: expandCurie("bellbird:component/a"),
            o: expandCurie("bellbird:component/b"),
          },
        ],
        truncated: false,
      }),
      graph,
    );
    expect(out.sentence).toContain("2 matching entities highlighted");
  });

  it("says 'No triples' for a CONSTRUCT/DESCRIBE with zero triples", () => {
    const out = askAnswerFromResult(
      askResponse({ form: "CONSTRUCT", tookMs: 1, triples: [], truncated: false }),
      GRAPH(),
    );
    expect(out.sentence).toBe("No triples — the query described nothing.");
  });

  it("counts triples for a CONSTRUCT/DESCRIBE with results, without a highlight clause when nothing matches the canvas", () => {
    const out = askAnswerFromResult(
      askResponse({
        form: "DESCRIBE",
        tookMs: 1,
        triples: [{ s: "x", p: "y", o: "z" }],
        truncated: false,
      }),
      GRAPH(),
    );
    expect(out.sentence).toBe("1 triple — the neighbourhood as the store holds it.");
  });

  it("falls back to the generics stratum color when the node's kind is unrecognized", () => {
    const graph = GRAPH({ kinds: {}, nodes: [NODE()] });
    const out = askAnswerFromResult(
      askResponse({
        form: "SELECT",
        tookMs: 1,
        rows: [{ s: expandCurie("bellbird:component/square-pos") }],
        truncated: false,
      }),
      graph,
    );
    expect(out.chips[0].color).toBe("var(--color-stratum-generics)");
  });
});
