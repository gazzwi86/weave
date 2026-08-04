// @vitest-environment node
import { Store, namedNode, quad } from "oxigraph";
import { describe, expect, it } from "vitest";

import { applicability } from "./applicability";
import type { PathSpec } from "./constraints";

const G = "urn:weave:graph:main";
const PATH: PathSpec = {
  predicate: "https://weave.io/ontology/classification",
  inverse: false,
};

function storeWith(predicate: string): Store {
  const store = new Store();
  store.add(
    quad(
      namedNode("https://ont.bellbird.coffee/dataset/x"),
      namedNode(predicate),
      namedNode("https://ont.bellbird.coffee/x"),
      namedNode(G),
    ),
  );
  return store;
}

describe("applicability", () => {
  it("returns false when the shape has no targets", () => {
    expect(applicability(storeWith(PATH.predicate), G, 0, PATH)).toBe(false);
  });

  it("returns false when a single-predicate path never occurs", () => {
    const store = storeWith("https://weave.io/ontology/somethingElse");
    expect(applicability(store, G, 5, PATH)).toBe(false);
  });

  it("returns true when a single-predicate path occurs", () => {
    const store = storeWith(PATH.predicate);
    expect(applicability(store, G, 5, PATH)).toBe(true);
  });

  it("returns null for a sequence/alternative path (null PathSpec)", () => {
    expect(applicability(new Store(), G, 5, null)).toBeNull();
  });
});
