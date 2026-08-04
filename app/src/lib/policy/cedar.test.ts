import { describe, expect, it } from "vitest";

import type { CompiledShape } from "../shacl";

import { compileAxiom, type Provenance } from "./cedar";

const CARD_DATA_IRI = "https://ont.bellbird.coffee/CardDataShape";

const cardDataShape: CompiledShape = {
  id: CARD_DATA_IRI,
  targetKind: "field",
  path: { predicate: "https://ont.bellbird.coffee/classification", inverse: false },
  severity: "Violation",
  constraint: { component: "sh:HasValueConstraintComponent", hasValue: "restricted" },
  message: "a field holding cardholder data must be classified restricted.",
};

const cardDataProvenance: Provenance = {
  document: "PCI-DSS SAQ-A",
  section: "3.4",
  quote: "The PAN MUST be rendered unreadable anywhere it is stored or displayed.",
};

const cardDataAxiom = {
  iri: CARD_DATA_IRI,
  kind: "check" as const,
  label: "CardDataShape",
};

describe("compileAxiom", () => {
  it("compiles CardDataShape to one forbid covering both the missing and the wrong value", () => {
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, [cardDataShape]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.compiled.policy).toBe(
      [
        "// Compiled by Weave from axiom CardDataShape. Do not edit; recompile.",
        "// Document: PCI-DSS SAQ-A, section 3.4",
        '// Quote: "The PAN MUST be rendered unreadable anywhere it is stored or displayed."',
        "// Axiom: a field holding cardholder data must be classified restricted.",
        "forbid (principal, action, resource)",
        "when {",
        '  resource.weaveKind == "field" &&',
        '  (!(resource has classification) || resource.classification != "restricted")',
        "};",
      ].join("\n"),
    );
  });

  it("carries document, section and quote into the comment block verbatim", () => {
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, [cardDataShape]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.compiled.provenance).toEqual(cardDataProvenance);
    expect(result.compiled.policy).toContain("// Document: PCI-DSS SAQ-A, section 3.4");
    expect(result.compiled.policy).toContain(
      '// Quote: "The PAN MUST be rendered unreadable anywhere it is stored or displayed."',
    );
  });

  it("compiles a bare sh:minCount 1 as a presence-only check, no value comparison", () => {
    const minCountShape: CompiledShape = {
      ...cardDataShape,
      constraint: { component: "sh:MinCountConstraintComponent", minCount: 1 },
    };
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, [minCountShape]);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("unreachable");
    expect(result.compiled.policy).toContain("(!(resource has classification))");
    expect(result.compiled.policy).not.toContain("!=");
  });

  it("refuses sh:minCount at any value other than 1, by name", () => {
    const shape: CompiledShape = {
      ...cardDataShape,
      constraint: { component: "sh:MinCountConstraintComponent", minCount: 2 },
    };
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, [shape]);
    expect(result).toEqual({
      ok: false,
      refused: "Refused: sh:minCount only compiles to Cedar at 1, not 2",
    });
  });

  it("refuses sh:pattern by name", () => {
    const shape: CompiledShape = {
      ...cardDataShape,
      constraint: { component: "sh:PatternConstraintComponent", pattern: "^[A-Z]+$" },
    };
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, [shape]);
    expect(result).toEqual({
      ok: false,
      refused: "Refused: sh:pattern does not compile to Cedar yet",
    });
  });

  it("refuses every other constraint component this engine can parse, by its short name", () => {
    const cases: [CompiledShape["constraint"], string][] = [
      [{ component: "sh:MaxCountConstraintComponent", maxCount: 1 }, "sh:maxCount"],
      [
        { component: "sh:DatatypeConstraintComponent", datatype: "xsd:string" },
        "sh:datatype",
      ],
      [{ component: "sh:InConstraintComponent", in: ["a", "b"] }, "sh:in"],
      [
        { component: "sh:RangeConstraintComponent", min: 0, max: 10 },
        "sh:minInclusive/sh:maxInclusive",
      ],
      [{ component: "sh:ClassConstraintComponent", class: "bellbird:Kind" }, "sh:class"],
    ];
    for (const [constraint, expectedShort] of cases) {
      const shape: CompiledShape = { ...cardDataShape, constraint };
      const result = compileAxiom(cardDataAxiom, cardDataProvenance, [shape]);
      expect(result, JSON.stringify(constraint)).toEqual({
        ok: false,
        refused: `Refused: ${expectedShort} does not compile to Cedar yet`,
      });
    }
  });

  it("refuses a shape with two constraint components rather than compiling half of it", () => {
    const second: CompiledShape = {
      ...cardDataShape,
      path: { predicate: "https://ont.bellbird.coffee/owner", inverse: false },
      constraint: { component: "sh:MinCountConstraintComponent", minCount: 1 },
    };
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, [
      cardDataShape,
      second,
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.refused).toMatch(/more than one constraint component/);
  });

  it("refuses when no shape matches the axiom's iri", () => {
    const result = compileAxiom(cardDataAxiom, cardDataProvenance, []);
    expect(result).toEqual({
      ok: false,
      refused: `Refused: no SHACL shape found for axiom '${CARD_DATA_IRI}'`,
    });
  });

  it("refuses a derivation axiom: derivation axioms are not policies", () => {
    const result = compileAxiom(
      { iri: CARD_DATA_IRI, kind: "derivation", label: "SomeRule" },
      cardDataProvenance,
      [cardDataShape],
    );
    expect(result).toEqual({
      ok: false,
      refused: "Refused: derivation axioms are not policies",
    });
  });

  it("refuses a vocabulary axiom: vocabulary axioms are not policies", () => {
    const result = compileAxiom(
      { iri: CARD_DATA_IRI, kind: "vocabulary", label: "SomeTerm" },
      cardDataProvenance,
      [cardDataShape],
    );
    expect(result).toEqual({
      ok: false,
      refused: "Refused: vocabulary axioms are not policies",
    });
  });
});
