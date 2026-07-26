// @vitest-environment node
import { describe, expect, it } from "vitest";

import { changeTriples } from "./proposals";
import { iri } from "./triples";

const S = iri("https://ont.bellbird.coffee/dimension/menu-items");
const CLS = "https://weave.io/ontology/Dimension";
const change = {
  entity: "Menu items",
  kind: "Dimension",
  note: "allergen link now required",
} as const;

const shape = (tag: "ADD" | "MOD" | "DEL" | "PAGE", cls: string | null = CLS): string[] =>
  changeTriples({ ...change, tag }, S, cls).map((t) => `${t.p.value} ${t.o.value}`);

describe("changeTriples", () => {
  it("asserts type, label and the note as a comment for an ADD", () => {
    expect(shape("ADD")).toEqual([
      `http://www.w3.org/1999/02/22-rdf-syntax-ns#type ${CLS}`,
      "http://www.w3.org/2000/01/rdf-schema#label Menu items",
      "http://www.w3.org/2000/01/rdf-schema#comment allergen link now required",
    ]);
  });

  it("stages only the note for a MOD — the entity already has its type", () => {
    expect(shape("MOD")).toEqual([
      "http://www.w3.org/2000/01/rdf-schema#comment allergen link now required",
    ]);
  });

  it("skips rdf:type when main defines no class for the kind", () => {
    expect(shape("ADD", null)).toHaveLength(2);
  });

  it("emits no quads for DEL (tombstones) or PAGE (not a triple)", () => {
    expect(shape("DEL")).toEqual([]);
    expect(shape("PAGE")).toEqual([]);
  });
});
