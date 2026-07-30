// @vitest-environment node
import { describe, expect, it } from "vitest";

import { termTriples } from "./glossary";

const SKOS = "http://www.w3.org/2004/02/skos/core#";
const B = "https://ont.bellbird.coffee/";

const term = {
  term: "Batch brew",
  definition: "Filter coffee brewed in bulk.",
  aka: ["Filter"],
  broader: "Coffee",
  narrower: ["Cold brew"],
  related: ["86'd"],
  entities: ["cmp-square"],
  status: "unconfirmed" as const,
};

describe("termTriples", () => {
  it("writes the same SKOS shape the seeder does, at the same slugged IRI", () => {
    const triples = termTriples(term);
    const subjects = new Set(triples.map((t) => t.s.value));
    expect([...subjects]).toEqual([`${B}term/batch-brew`]);
    const by = (p: string): string[] =>
      triples.filter((t) => t.p.value === p).map((t) => t.o.value);
    expect(by(`${SKOS}prefLabel`)).toEqual(["Batch brew"]);
    expect(by(`${SKOS}altLabel`)).toEqual(["Filter"]);
    expect(by(`${SKOS}broader`)).toEqual([`${B}term/coffee`]);
    expect(by(`${SKOS}narrower`)).toEqual([`${B}term/cold-brew`]);
    // punctuation-free, stable slugs: "86'd" -> "86-d"
    expect(by(`${SKOS}related`)).toEqual([`${B}term/86-d`]);
  });

  it("omits broader entirely when there is none — no empty-string fact", () => {
    const triples = termTriples({
      ...term,
      broader: "",
      aka: [],
      narrower: [],
      related: [],
    });
    expect(triples.some((t) => t.p.value === `${SKOS}broader`)).toBe(false);
    expect(triples).toHaveLength(4);
  });
});
