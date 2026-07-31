// @vitest-environment node
import { describe, expect, it } from "vitest";

import { propertyTriples, typeId, typeTriples } from "./types";

const W = "https://weave.io/ontology/";
const B = "https://ont.bellbird.coffee/";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const OWL = "http://www.w3.org/2002/07/owl#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";

describe("typeId", () => {
  it("camelCases a multi-word label", () => {
    expect(typeId("Roastery machine")).toBe("roasteryMachine");
  });

  it("lowercases a single word", () => {
    expect(typeId("Widget")).toBe("widget");
  });
});

describe("typeTriples", () => {
  const input = {
    label: "Roastery machine",
    stratum: "technology" as const,
    solid: "cube" as const,
    description: "A machine in the roastery.",
    properties: [
      { key: "serial", label: "Serial", kind: "text" as const, required: true },
    ],
  };

  it("writes the owl:Class / skos:Concept punning pattern kindTriples uses", () => {
    const id = typeId(input.label);
    const triples = typeTriples(id, input);
    const s = `${W}RoasteryMachine`;
    const by = (subject: string, p: string): string[] =>
      triples
        .filter((t) => t.s.value === subject && t.p.value === p)
        .map((t) => t.o.value);
    expect(by(s, `${RDF}type`)).toEqual([`${OWL}Class`, `${SKOS}Concept`]);
    expect(by(s, `${SKOS}prefLabel`)).toEqual(["Roastery machine"]);
    expect(by(s, `${W}kindId`)).toEqual(["roasteryMachine"]);
    expect(by(s, `${W}stratum`)).toEqual([`${W}TechnologyElement`]);
    expect(by(s, `${W}custom`)).toEqual(["true"]);
  });

  it("includes the property triples for its own custom properties", () => {
    const id = typeId(input.label);
    const triples = typeTriples(id, input);
    expect(
      triples.some(
        (t) => t.s.value === `${B}serial` && t.o.value === `${OWL}DatatypeProperty`,
      ),
    ).toBe(true);
  });
});

describe("propertyTriples", () => {
  it("domains a property on the kind's own IRI", () => {
    const triples = propertyTriples("widget", [
      { key: "sla", label: "SLA", kind: "number", required: false },
    ]);
    const domain = triples.find(
      (t) => t.p.value === "http://www.w3.org/2000/01/rdf-schema#domain",
    );
    expect(domain?.o.value).toBe(`${W}Widget`);
  });

  it("emits one weave:option triple per enum choice", () => {
    const triples = propertyTriples("widget", [
      {
        key: "tier",
        label: "Tier",
        kind: "enum",
        required: false,
        options: ["gold", "silver"],
      },
    ]);
    const options = triples
      .filter((t) => t.p.value === `${W}option`)
      .map((t) => t.o.value);
    expect(options).toEqual(["gold", "silver"]);
  });
});
