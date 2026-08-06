import { describe, expect, it } from "vitest";

import { OWL_RL_RULES } from "./owlrl";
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
    bodyHash: null,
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

describe("staleRule (T5, council-remediation.md)", () => {
  // subClassRule's WHERE needs c1/c2/x bound: buildNode resolves antecedents
  // even after computing staleRule, so every case below feeds it premises.
  const SCO_PREMISES = {
    c1: { type: "iri" as const, value: "ex:A" },
    c2: { type: "iri" as const, value: "ex:B" },
    x: { type: "iri" as const, value: "ex:ind" },
  };

  it("is false when the snapshot matches the rule's current body", () => {
    const target = row({ bodyHash: subClassRule.bodyHash, premises: SCO_PREMISES });
    const tree = proofTree(target, [target], RULES);
    expect(tree.staleRule).toBe(false);
  });

  it("is true when the rule's body has changed since the fact fired", () => {
    const target = row({
      bodyHash: "a-hash-from-before-the-edit",
      premises: SCO_PREMISES,
    });
    const tree = proofTree(target, [target], RULES);
    expect(tree.staleRule).toBe(true);
  });

  it("is false when there is no snapshot to compare (a pre-T5 row) — unknown, not alleged", () => {
    const target = row({ bodyHash: null, premises: SCO_PREMISES });
    const tree = proofTree(target, [target], RULES);
    expect(tree.staleRule).toBe(false);
  });

  it("is true for a snapshotted axiom the rule map no longer has — a vanished rule has changed", () => {
    const target = row({
      axiomIri: "urn:weave:axiom:unknown",
      bodyHash: "whatever-fired-it",
    });
    const tree = proofTree(target, [target], RULES);
    expect(tree.staleRule).toBe(true);
  });

  it("resolves a builtin OWL 2 RL rule's current hash from the fixed table, not the rule map", () => {
    const caxSco = OWL_RL_RULES.find((r) => r.iri === "owlrl:cax-sco");
    const target = row({ axiomIri: "owlrl:cax-sco", bodyHash: caxSco?.bodyHash });
    // RULES has no builtins in it (mirrors the real caller, which only loads
    // stored axioms), so this proves the builtin table is consulted directly.
    const tree = proofTree(target, [target], RULES);
    expect(tree.axiomIri).toBe("owlrl:cax-sco");
    expect(tree.staleRule).toBe(false);
  });

  it("is false for an asserted leaf — nothing fired, so nothing can be stale", () => {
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
    // Neither antecedent has its own derived_fact row: both children are
    // asserted leaves.
    const tree = proofTree(target, [target], RULES);
    for (const child of tree.children) expect(child.staleRule).toBe(false);
  });
});
