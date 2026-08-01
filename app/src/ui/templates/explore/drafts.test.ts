import { describe, expect, it } from "vitest";

import type { ProposalChange } from "@/lib/schemas/proposals";

import { draftsFrom, entityChange, relationshipChange } from "./drafts";

const B = "https://ont.bellbird.coffee/";
const W = "https://weave.io/ontology/";

const PUBLISHED = [
  { id: "cmp-square", iri: "bellbird:component/square-pos" },
  { id: "ev-order", iri: "bellbird:event/order-placed" },
];

const lit = (value: string) => ({ type: "literal" as const, value });

const staged = (change: ReturnType<typeof entityChange>): ProposalChange => ({
  ...change,
});

describe("entityChange", () => {
  it("states the whole entity, so nothing the drawer collected is lost", () => {
    const change = entityChange({
      name: "Gift card ledger",
      kind: "dataset",
      domain: "Front of House",
      description: "Balances by card.",
      values: { grain: "one row per card", stale: "" },
    });
    expect(change.tag).toBe("ADD");
    const subject = `${B}dataset/gift-card-ledger`;
    expect(change.triples?.every((t) => t.op === "add" && t.s === subject)).toBe(true);
    const by = new Map(change.triples?.map((t) => [t.p, t.o.value]));
    expect(by.get("http://www.w3.org/1999/02/22-rdf-syntax-ns#type")).toBe(`${W}Dataset`);
    expect(by.get(`${W}nodeId`)).toBe("draft-gift-card-ledger");
    expect(by.get(`${W}domain`)).toBe("Front of House");
    expect(by.get(`${B}grain`)).toBe("one row per card");
    // An empty custom-property value states nothing rather than an empty fact.
    expect(by.has(`${B}stale`)).toBe(false);
  });

  it("stages one weave:tag triple per tag and reads them back as a draft", () => {
    const change = entityChange({
      name: "Gift card ledger",
      kind: "dataset",
      domain: "Front of House",
      description: "Balances by card.",
      tags: ["loyalty", "back-office"],
    });
    const tagValues = change.triples
      ?.filter((t) => t.p === `${W}tag`)
      .map((t) => t.o.value);
    expect(tagValues).toEqual(["loyalty", "back-office"]);
    const { nodes } = draftsFrom([staged(change)], PUBLISHED);
    expect(nodes[0].tags).toEqual(["loyalty", "back-office"]);
  });
});

describe("relationshipChange", () => {
  it("states one triple: source, the connector's own property, target", () => {
    const change = relationshipChange(
      { source: "cmp-square", connector: "serving", target: "ev-order" },
      [
        { id: "cmp-square", name: "Square POS", iri: "bellbird:component/square-pos" },
        { id: "ev-order", name: "Order placed", iri: "bellbird:event/order-placed" },
      ],
      "Serving",
    );
    expect(change?.triples).toEqual([
      {
        op: "add",
        s: `${B}component/square-pos`,
        p: `${B}serving`,
        o: { type: "iri", value: `${B}event/order-placed` },
      },
    ]);
    expect(change?.note).toBe("Square POS — Serving → Order placed");
  });

  it("refuses an endpoint that is not on the canvas rather than inventing an IRI", () => {
    const change = relationshipChange(
      { source: "cmp-square", connector: "serving", target: "gone" },
      [{ id: "cmp-square", name: "Square POS", iri: "bellbird:component/square-pos" }],
      "Serving",
    );
    expect(change).toBeNull();
  });
});

describe("draftsFrom", () => {
  /**
   * THE REGRESSION TEST. Drafts used to live in a `useState` and a reload threw
   * them away; now they are staged changes, so rebuilding the canvas from what
   * `GET /api/v1/proposals` answers with IS the reload.
   */
  it("rebuilds a drafted entity and its relationship from the staged changes alone", () => {
    const entity = staged(
      entityChange({
        name: "Gift card ledger",
        kind: "dataset",
        domain: "Front of House",
        description: "Balances by card.",
      }),
    );
    const link = relationshipChange(
      { source: "cmp-square", connector: "manages", target: "draft-gift-card-ledger" },
      [
        { id: "cmp-square", name: "Square POS", iri: "bellbird:component/square-pos" },
        {
          id: "draft-gift-card-ledger",
          name: "Gift card ledger",
          iri: "bellbird:dataset/gift-card-ledger",
        },
      ],
      "Manages",
    );
    if (link === null) throw new Error("both endpoints were supplied");

    const drafts = draftsFrom([entity, staged(link)], PUBLISHED);

    expect(drafts.nodes).toHaveLength(1);
    expect(drafts.nodes[0]).toMatchObject({
      id: "draft-gift-card-ledger",
      iri: "bellbird:dataset/gift-card-ledger",
      kind: "dataset",
      name: "Gift card ledger",
      status: "draft",
      domain: "Front of House",
      description: "Balances by card.",
    });
    // The edge resolves through BOTH the published nodes and the draft it names.
    expect(drafts.edges).toEqual([
      { source: "cmp-square", target: "draft-gift-card-ledger", connector: "manages" },
    ]);
  });

  it("ignores a change whose delta the store derived — there is nothing to draw", () => {
    const derived: ProposalChange = {
      entity: "Batch brew",
      kind: "Glossary term",
      tag: "ADD",
      note: "Coffee brewed in bulk.",
    };
    expect(draftsFrom([derived], PUBLISHED)).toEqual({ nodes: [], edges: [] });
  });

  it("drops an edge whose endpoint is not on the canvas rather than drawing to nowhere", () => {
    const orphan: ProposalChange = {
      entity: "Square POS",
      kind: "Manages",
      tag: "ADD",
      note: "Square POS — Manages → something unpublished",
      triples: [
        {
          op: "add",
          s: `${B}component/square-pos`,
          p: `${B}manages`,
          o: { type: "iri", value: `${B}fact/never-staged` },
        },
      ],
    };
    expect(draftsFrom([orphan], PUBLISHED).edges).toEqual([]);
  });

  it("reads a custom-property value back as a value, never as a relationship", () => {
    const entity = staged(
      entityChange({
        name: "Roast log",
        kind: "dataset",
        domain: "Roastery",
        description: "",
        values: { serial: "P25-0042" },
      }),
    );
    const drafts = draftsFrom([entity], PUBLISHED);
    expect(drafts.edges).toEqual([]);
    expect(drafts.nodes[0].values).toEqual({ serial: "P25-0042" });
  });

  it("draws the same relationship once, however many changes state it", () => {
    const link = (note: string): ProposalChange => ({
      entity: "Square POS",
      kind: "Serving",
      tag: "ADD",
      note,
      triples: [
        {
          op: "add",
          s: `${B}component/square-pos`,
          p: `${B}serving`,
          o: { type: "iri", value: `${B}event/order-placed` },
        },
      ],
    });
    expect(draftsFrom([link("once"), link("twice")], PUBLISHED).edges).toHaveLength(1);
  });

  it("leaves a subject outside the bellbird namespace as the IRI it is", () => {
    const foreign: ProposalChange = {
      entity: "Square POS",
      kind: "component",
      tag: "ADD",
      note: "Imported under someone else's namespace.",
      triples: [
        { op: "add", s: "https://example.org/thing", p: `${W}nodeId`, o: lit("draft-x") },
      ],
    };
    expect(draftsFrom([foreign], PUBLISHED).nodes[0].iri).toBe(
      "https://example.org/thing",
    );
  });

  it("does not stage a retraction as a draft — a `del` triple draws nothing", () => {
    const tombstone: ProposalChange = {
      entity: "Square POS",
      kind: "component",
      tag: "DEL",
      note: "Retire the till.",
      triples: [
        {
          op: "del",
          s: `${B}component/square-pos`,
          p: `${B}serving`,
          o: { type: "iri", value: `${B}event/order-placed` },
        },
      ],
    };
    expect(draftsFrom([tombstone], PUBLISHED)).toEqual({ nodes: [], edges: [] });
  });
});
