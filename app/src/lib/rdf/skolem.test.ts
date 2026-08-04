// @vitest-environment node
import { blankNode, namedNode, quad } from "oxigraph";
import { describe, expect, it } from "vitest";

import { SkolemError, skolemise } from "./skolem";

const BASE = "https://ont.bellbird.coffee/S";
const P = "https://ont.bellbird.coffee/p";
const Q = "https://ont.bellbird.coffee/q";
const G = "urn:weave:test:skolem";

describe("skolemise", () => {
  it("mints path IRIs for a nested property tree", () => {
    const b1 = blankNode("b1");
    const b2 = blankNode("b2");
    const quads = [
      quad(namedNode(BASE), namedNode(P), b1, namedNode(G)),
      quad(b1, namedNode(Q), b2, namedNode(G)),
    ];
    const out = skolemise(quads, BASE);
    expect(out[0].object.value).toBe(`${BASE}/p`);
    expect(out[1].subject.value).toBe(`${BASE}/p`);
    expect(out[1].object.value).toBe(`${BASE}/p/q`);
  });

  it("appends -2 on sibling collision", () => {
    const b1 = blankNode("b1");
    const b2 = blankNode("b2");
    const quads = [
      quad(namedNode(BASE), namedNode(P), b1, namedNode(G)),
      quad(namedNode(BASE), namedNode(P), b2, namedNode(G)),
    ];
    const out = skolemise(quads, BASE);
    const values = out.map((q) => q.object.value).sort((a, b) => a.localeCompare(b));
    expect(values).toEqual([`${BASE}/p`, `${BASE}/p-2`]);
  });

  it("throws on a blank node cycle", () => {
    const b1 = blankNode("b1");
    const b2 = blankNode("b2");
    const quads = [
      quad(namedNode(BASE), namedNode(P), b1, namedNode(G)),
      quad(b1, namedNode(Q), b2, namedNode(G)),
      quad(b2, namedNode(Q), b1, namedNode(G)),
    ];
    expect(() => skolemise(quads, BASE)).toThrow(SkolemError);
  });

  it("throws on a blank node shared between two parents", () => {
    // Same blank node reached via two different (parent, predicate) edges off
    // BASE — the tree-shape rule ("exactly one named subject via one
    // predicate") is violated even though both edges start at BASE itself.
    const shared = blankNode("shared");
    const quads = [
      quad(namedNode(BASE), namedNode(P), shared, namedNode(G)),
      quad(namedNode(BASE), namedNode(Q), shared, namedNode(G)),
    ];
    expect(() => skolemise(quads, BASE)).toThrow(SkolemError);
  });

  it("throws on an orphan blank node", () => {
    const orphan = blankNode("orphan");
    const quads = [quad(orphan, namedNode(P), namedNode(`${BASE}/x`), namedNode(G))];
    expect(() => skolemise(quads, BASE)).toThrow(SkolemError);
  });

  it("is a no-op over already-skolemised quads", () => {
    const quads = [
      quad(namedNode(BASE), namedNode(P), namedNode(`${BASE}/p`), namedNode(G)),
    ];
    const out = skolemise(quads, BASE);
    expect(out[0].object.value).toBe(`${BASE}/p`);
  });
});
