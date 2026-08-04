import { describe, expect, it } from "vitest";

import {
  axiomInert,
  groupVocab,
  resolveVocabTerm,
  vocabDeleteChange,
  vocabSentence,
  vocabToChange,
  type VocabResolutionSets,
  type VocabularyAxiom,
} from "./vocabularyDerive";

const BELLBIRD = "https://ont.bellbird.coffee/";

const disjoint: VocabularyAxiom = {
  type: "disjointWith",
  sIri: `${BELLBIRD}Roastery`,
  sLabel: "Roastery",
  oIri: `${BELLBIRD}Cafe`,
  oLabel: "Cafe",
  catches: 4,
};

const inverse: VocabularyAxiom = {
  type: "inverseOf",
  sIri: "bellbird:supplies",
  sLabel: "supplies",
  oIri: "bellbird:suppliedBy",
  oLabel: "suppliedBy",
  catches: 2,
};

const functional: VocabularyAxiom = {
  type: "functionalProperty",
  sIri: "bellbird:hasOwner",
  sLabel: "hasOwner",
  oIri: null,
  oLabel: null,
  catches: 3,
};

describe("vocabSentence", () => {
  it("renders each owl axiom type as a sentence", () => {
    expect(vocabSentence(disjoint)).toBe("Nothing is both Roastery and Cafe.");
    expect(vocabSentence(inverse)).toBe("supplies is the inverse of suppliedBy.");
    expect(vocabSentence(functional)).toBe("hasOwner has at most one value.");
  });
});

describe("groupVocab", () => {
  it("groups axioms by type with counts", () => {
    const groups = groupVocab([disjoint, inverse, functional]);
    expect(groups.map((g) => [g.type, g.items.length])).toEqual([
      ["disjointWith", 1],
      ["inverseOf", 1],
      ["functionalProperty", 1],
    ]);
  });

  it("omits empty groups", () => {
    const groups = groupVocab([disjoint]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.type).toBe("disjointWith");
  });
});

const B = "https://ont.bellbird.coffee/";
const SETS: VocabResolutionSets = {
  types: [`${B}Roastery`, `${B}Cafe`],
  properties: [`${B}supplies`],
  entities: [`${B}Roastery/riverside`],
};

describe("resolveVocabTerm", () => {
  it("resolves a term found in its expected tier", () => {
    const v = resolveVocabTerm("Roastery", "type", SETS);
    expect(v).toEqual({ ok: true, kind: "type", term: "Roastery", iri: `${B}Roastery` });
  });

  it("matches by local name, case-insensitively", () => {
    const v = resolveVocabTerm("roastery", "type", SETS);
    expect(v.ok).toBe(true);
    expect(v.iri).toBe(`${B}Roastery`);
  });

  it("falls back through the other two tiers, in order, before failing", () => {
    // "supplies" is a property, but asked for as a type — still resolves.
    const v = resolveVocabTerm("supplies", "type", SETS);
    expect(v).toEqual({
      ok: true,
      kind: "property",
      term: "supplies",
      iri: `${B}supplies`,
    });
  });

  it("names which tier it expected and could not find", () => {
    const v = resolveVocabTerm("nope", "property", SETS);
    expect(v).toEqual({ ok: false, kind: "property", term: "nope", iri: null });
  });

  it("resolves an entity — sameAs/differentFrom/class-assertion name individuals (§8.6)", () => {
    const v = resolveVocabTerm("riverside", "entity", SETS);
    expect(v.ok).toBe(true);
    expect(v.iri).toBe(`${B}Roastery/riverside`);
  });
});

describe("axiomInert", () => {
  it("is not inert when both terms resolve", () => {
    expect(axiomInert(disjoint, SETS)).toBe(false);
  });

  it("is inert when a term the axiom names is missing from the model", () => {
    const orphan: VocabularyAxiom = {
      ...disjoint,
      sIri: "bellbird:Ghost",
      sLabel: "Ghost",
    };
    expect(axiomInert(orphan, SETS)).toBe(true);
  });
});

describe("vocabToChange", () => {
  it("stages an ADD with no delete triple for a new axiom", () => {
    const change = vocabToChange(
      {
        type: "subClassOf",
        sIri: "bellbird:Cafe",
        oIri: "bellbird:Roastery",
        sLabel: "Cafe",
        oLabel: "Roastery",
      },
      null,
    );
    expect(change.tag).toBe("ADD");
    expect(change.triples).toEqual([
      {
        op: "add",
        s: "bellbird:Cafe",
        p: "http://www.w3.org/2000/01/rdf-schema#subClassOf",
        o: { type: "iri", value: "bellbird:Roastery" },
      },
    ]);
  });

  it("stages a del+add pair for an edit", () => {
    const change = vocabToChange(
      {
        type: "disjointWith",
        sIri: disjoint.sIri,
        oIri: "bellbird:Kiosk",
        sLabel: "Roastery",
        oLabel: "Kiosk",
      },
      disjoint,
    );
    expect(change.tag).toBe("MOD");
    const triples = change.triples ?? [];
    expect(triples).toHaveLength(2);
    expect(triples[0]?.op).toBe("del");
    expect(triples[1]?.op).toBe("add");
  });
});

describe("vocabDeleteChange", () => {
  it("stages a DEL of the exact triple", () => {
    const change = vocabDeleteChange(functional);
    expect(change.tag).toBe("DEL");
    expect(change.triples).toEqual([
      {
        op: "del",
        s: "bellbird:hasOwner",
        p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
        o: { type: "iri", value: "http://www.w3.org/2002/07/owl#FunctionalProperty" },
      },
    ]);
  });
});
