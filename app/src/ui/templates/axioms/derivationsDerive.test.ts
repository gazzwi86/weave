import { describe, expect, it } from "vitest";

import { MAIN_GRAPH } from "@/lib/store/triples";
import type { DerivationRunDetailView, DerivationRunRow } from "@/lib/schemas/reason";

import {
  cardHeadline,
  deriveCards,
  factObjectTerm,
  latestRun,
  pendingAfterTicks,
} from "./derivationsDerive";

const RUN: DerivationRunDetailView = {
  id: "run-1",
  graph: MAIN_GRAPH,
  status: "done",
  requestedBy: "reasoner",
  startedAt: "2026-08-04T00:00:00Z",
  finishedAt: "2026-08-04T00:01:00Z",
  iterations: 2,
  derived: 3,
  detail: null,
  facts: [
    {
      runId: "run-1",
      seq: 0,
      axiomIri: "urn:weave:policy:axiom:owned-governed",
      iteration: 1,
      s: "urn:weave:e:payments-api",
      p: "urn:weave:governed",
      o: "true",
      oKind: "Literal",
      oDatatype: "http://www.w3.org/2001/XMLSchema#boolean",
      oLang: "",
      premises: {},
      bodyHash: null,
      status: "pending",
      sentence: "Payments API is governed",
      monotonic: true,
      monotonicDetail: null,
    },
    {
      runId: "run-1",
      seq: 1,
      axiomIri: "urn:weave:policy:axiom:owned-governed",
      iteration: 1,
      s: "urn:weave:e:roastery-scada",
      p: "urn:weave:governed",
      o: "true",
      oKind: "Literal",
      oDatatype: "http://www.w3.org/2001/XMLSchema#boolean",
      oLang: "",
      premises: {},
      bodyHash: null,
      status: "excluded",
      sentence: "Roastery SCADA is governed",
      monotonic: true,
      monotonicDetail: null,
    },
    {
      runId: "run-1",
      seq: 2,
      axiomIri: "urn:weave:policy:axiom:site-of-region",
      iteration: 2,
      s: "urn:weave:e:fitzroy",
      p: "urn:weave:inRegion",
      o: "urn:weave:e:inner-north",
      oKind: "NamedNode",
      oDatatype: "",
      oLang: "",
      premises: {},
      bodyHash: null,
      status: "pending",
      sentence: "Fitzroy sits in region Inner North",
      monotonic: false,
      monotonicDetail: "rule body uses 'NOT EXISTS', which is not monotone",
    },
  ],
};

describe("factObjectTerm", () => {
  it("reads a named-node object as an iri term", () => {
    expect(factObjectTerm(RUN.facts[2])).toEqual({
      type: "iri",
      value: "urn:weave:e:inner-north",
    });
  });

  it("reads a literal object with its datatype", () => {
    expect(factObjectTerm(RUN.facts[0])).toEqual({
      type: "literal",
      value: "true",
      datatype: "http://www.w3.org/2001/XMLSchema#boolean",
      lang: undefined,
    });
  });
});

describe("deriveCards", () => {
  it("groups pending facts into one card per axiom with entity counts", () => {
    const cards = deriveCards(RUN);
    expect(cards.map((c) => c.axiomIri)).toEqual([
      "urn:weave:policy:axiom:owned-governed",
      "urn:weave:policy:axiom:site-of-region",
    ]);
    const [owned] = cards;
    // Excluded fact stays in `facts` for display but drops out of the count.
    expect(owned.facts).toHaveLength(2);
    expect(owned.factCount).toBe(1);
    expect(owned.entityCount).toBe(1);
  });

  it("headlines a card as fires on N facts across M entities", () => {
    const [owned] = deriveCards(RUN);
    expect(cardHeadline(owned)).toBe("fires on 1 fact across 1 entity");
  });

  it("carries the monotonicity verdict from its facts", () => {
    const [owned, siteOfRegion] = deriveCards(RUN);
    expect(owned.monotonic).toBe(true);
    expect(siteOfRegion.monotonic).toBe(false);
    expect(siteOfRegion.monotonicDetail).toContain("NOT EXISTS");
  });
});

describe("pendingAfterTicks", () => {
  it("filters ticked facts out of the pending batch", () => {
    const [owned] = deriveCards(RUN);
    // seq 0 is the only non-excluded fact on this card; ticking it excludes it.
    expect(pendingAfterTicks(owned, new Set([0]))).toEqual([]);
    expect(pendingAfterTicks(owned, new Set())).toHaveLength(1);
  });

  it("keeps an already-persisted exclusion out regardless of ticks", () => {
    const [owned] = deriveCards(RUN);
    const pending = pendingAfterTicks(owned, new Set());
    expect(pending.every((f) => f.seq !== 1)).toBe(true);
  });
});

describe("latestRun", () => {
  const runs: DerivationRunRow[] = [
    { ...RUN, id: "r-failed", status: "failed", startedAt: "2026-08-04T02:00:00Z" },
    { ...RUN, id: "r-done", status: "done", startedAt: "2026-08-04T01:00:00Z" },
  ];

  it("prefers the latest done run over a more recent failed one", () => {
    expect(latestRun(runs)?.id).toBe("r-done");
  });

  it("falls back to the most recent run when none is done", () => {
    expect(latestRun(runs.filter((r) => r.status !== "done"))?.id).toBe("r-failed");
  });

  it("returns null with no runs", () => {
    expect(latestRun([])).toBeNull();
  });
});
