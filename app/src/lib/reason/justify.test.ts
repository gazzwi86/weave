import { describe, expect, it } from "vitest";

import { compileRule, type Rule } from "./rules";
import type { DerivedFactRow } from "./store";

import { proofTree } from "./justify";

const PREFIXES = `PREFIX ex: <http://example.org/>\n`;

const subClassRule = compileRule(
  "urn:weave:axiom:sco",
  "subclass",
  `${PREFIXES}CONSTRUCT { ?x a ?c2 } WHERE { ?c1 ex:subClassOf ?c2 . ?x a ?c1 . }`,
);

// Two antecedents, neither derived from the other — for the branching case.
const bothParentsRule = compileRule(
  "urn:weave:axiom:bothParents",
  "both parents present",
  `${PREFIXES}CONSTRUCT { ?x ex:hasBothParents ?y } WHERE { ?x ex:father ?f . ?x ex:mother ?m . ?y ex:placeholder ?x . }`,
);

const fpRule = compileRule(
  "urn:weave:axiom:fp",
  "functional property",
  `${PREFIXES}CONSTRUCT { ?y1 <http://www.w3.org/2002/07/owl#sameAs> ?y2 }
   WHERE { ?p a <http://www.w3.org/2002/07/owl#FunctionalProperty> . ?x ?p ?y1 . ?x ?p ?y2 . FILTER(?y1 != ?y2) }`,
);

const RULES = new Map<string, Rule>([
  [subClassRule.iri, subClassRule],
  [bothParentsRule.iri, bothParentsRule],
  [fpRule.iri, fpRule],
]);

function row(over: Partial<DerivedFactRow>): DerivedFactRow {
  return {
    runId: "run-1",
    seq: 0,
    axiomIri: subClassRule.iri,
    iteration: 1,
    s: "ex:s",
    p: "ex:p",
    o: "ex:o",
    oKind: "NamedNode",
    oDatatype: "",
    oLang: "",
    premises: {},
    status: "pending",
    ...over,
  };
}

describe("proofTree", () => {
  it("builds an asserted leaf when no derived_fact row backs an antecedent", () => {
    const target = row({
      s: "ex:ind",
      p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o: "ex:B",
      iteration: 1,
      premises: {
        c1: { type: "iri", value: "ex:A" },
        c2: { type: "iri", value: "ex:B" },
        x: { type: "iri", value: "ex:ind" },
      },
    });
    const tree = proofTree(target, [target], RULES);
    expect(tree.axiomIri).toBe(subClassRule.iri);
    expect(tree.children).toHaveLength(2);
    // Neither antecedent (ex:A subClassOf ex:B, ex:ind a ex:A) has its own
    // derived_fact row in `facts`, so both are asserted leaves.
    for (const c of tree.children) expect(c.axiomIri).toBeNull();
    expect(tree.partial).toBeUndefined();
  });

  it("recurses through a linear chain, depth bound equal to the iteration count", () => {
    // ex:A -sco-> ex:B -sco-> ex:C, ex:ind a ex:A. Two derivation steps:
    // iteration 1 derives "ex:ind a ex:B", iteration 2 derives "ex:ind a ex:C".
    const step1 = row({
      s: "ex:ind",
      p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o: "ex:B",
      iteration: 1,
      premises: {
        c1: { type: "iri", value: "ex:A" },
        c2: { type: "iri", value: "ex:B" },
        x: { type: "iri", value: "ex:ind" },
      },
    });
    const step2 = row({
      s: "ex:ind",
      p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o: "ex:C",
      iteration: 2,
      premises: {
        c1: { type: "iri", value: "ex:B" },
        c2: { type: "iri", value: "ex:C" },
        x: { type: "iri", value: "ex:ind" },
      },
    });
    const tree = proofTree(step2, [step1, step2], RULES);
    expect(tree.axiomIri).toBe(subClassRule.iri);
    // Antecedent "ex:B subClassOf ex:C" is asserted (no such fact); antecedent
    // "ex:ind a ex:B" is step1, which recurses one level deeper.
    const recursedChild = tree.children.find((c) => c.axiomIri !== null);
    expect(recursedChild?.axiomIri).toBe(subClassRule.iri);
    expect(recursedChild?.children.every((c) => c.axiomIri === null)).toBe(true);
  });

  it("builds a branching proof from two independent premises", () => {
    const parentFact = row({
      axiomIri: bothParentsRule.iri,
      s: "ex:child",
      p: "ex:hasBothParents",
      o: "ex:root",
      iteration: 1,
      premises: {
        x: { type: "iri", value: "ex:child" },
        f: { type: "iri", value: "ex:dad" },
        m: { type: "iri", value: "ex:mum" },
        y: { type: "iri", value: "ex:root" },
      },
    });
    const tree = proofTree(parentFact, [parentFact], RULES);
    expect(tree.children).toHaveLength(3);
    expect(tree.children.every((c) => c.axiomIri === null)).toBe(true);
  });

  it("marks the tree partial and falls back to premise leaves for a FILTER-bodied rule", () => {
    const target = row({
      axiomIri: fpRule.iri,
      s: "ex:a",
      p: "http://www.w3.org/2002/07/owl#sameAs",
      o: "ex:b",
      iteration: 1,
      premises: {
        p: { type: "iri", value: "ex:prop" },
        x: { type: "iri", value: "ex:subj" },
        y1: { type: "iri", value: "ex:a" },
        y2: { type: "iri", value: "ex:b" },
      },
    });
    const tree = proofTree(target, [target], RULES);
    expect(tree.partial).toBe(true);
    expect(tree.children).toHaveLength(4);
    expect(tree.children.every((c) => c.axiomIri === null)).toBe(true);
  });

  it("stops at an axiomIri the rule map does not have, without throwing", () => {
    const target = row({ axiomIri: "urn:weave:axiom:unknown" });
    const tree = proofTree(target, [target], RULES);
    expect(tree.axiomIri).toBe("urn:weave:axiom:unknown");
    expect(tree.children).toEqual([]);
  });
});
