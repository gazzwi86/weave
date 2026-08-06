import { describe, expect, it } from "vitest";

import type { ProofNodeView } from "@/lib/schemas/reason";

import { flattenProof } from "./whyDerive";

const leaf = (sentence: string): ProofNodeView => ({
  sentence,
  axiomIri: null,
  axiomLabel: null,
  staleRule: false,
  children: [],
});

describe("flattenProof", () => {
  it("flattens a branching proof preorder with depths intact", () => {
    const root: ProofNodeView = {
      sentence: "Payments API is governed",
      axiomIri: "urn:weave:policy:owned-governed",
      axiomLabel: "Owned components are governed",
      staleRule: false,
      children: [
        leaf("Payments API is owned by Platform Team"),
        {
          sentence: "Platform Team governs Gateway",
          axiomIri: "urn:weave:policy:transitive-governance",
          axiomLabel: "Governance is transitive",
          staleRule: false,
          children: [leaf("Platform Team governs Payments API")],
        },
      ],
    };

    const rows = flattenProof(root);

    // Preorder: root, then each child subtree fully, in order.
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 1, 2]);
    expect(rows[0].sentence).toBe(
      'Payments API is governed because the rule "Owned components are governed" ' +
        "fired on: Payments API is owned by Platform Team; Platform Team governs Gateway",
    );
    expect(rows[2].sentence).toBe(
      'Platform Team governs Gateway because the rule "Governance is transitive" ' +
        "fired on: Platform Team governs Payments API",
    );
  });

  it("marks asserted leaves distinct from derived nodes", () => {
    const root: ProofNodeView = {
      sentence: "Payments API is governed",
      axiomIri: "urn:weave:policy:owned-governed",
      axiomLabel: "Owned components are governed",
      staleRule: false,
      children: [leaf("Payments API is owned by Platform Team")],
    };

    const rows = flattenProof(root);

    expect(rows[0]).toMatchObject({
      derived: true,
      axiomLabel: "Owned components are governed",
    });
    expect(rows[1]).toMatchObject({ derived: false, axiomLabel: null });
    // An asserted leaf's sentence is its plain fact — no "because the rule" clause.
    expect(rows[1].sentence).toBe("Payments API is owned by Platform Team");
  });

  it("falls back to the axiom iri when no label is recorded", () => {
    const root: ProofNodeView = {
      sentence: "Gateway is a Service",
      axiomIri: "urn:weave:policy:unlabelled",
      axiomLabel: null,
      staleRule: false,
      children: [],
    };

    expect(flattenProof(root)[0].sentence).toBe(
      'Gateway is a Service because the rule "urn:weave:policy:unlabelled" fired on: (no premises recorded)',
    );
  });
});
