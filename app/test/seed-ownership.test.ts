import { describe, expect, it } from "vitest";

import graphJson from "@seed/data/graph.json";
import governanceJson from "@seed/data/governance.json";

import { OWL, RDF, RDFS, graphTriples } from "../scripts/graph-triples.mjs";

/**
 * T6 (.claude/plans/council-remediation.md): the seed shipped exactly one
 * actor-owns-domain edge (act-gm -> dom-foh), so the flagship "accountable for"
 * derivation reached one person. `dom-admin` and `dom-kitchen` had no owner at
 * all, goals had no owner and nothing checked for it, and the seed had no
 * subPropertyOf/equivalentClass/transitive/symmetric/functional/inverse-functional
 * axiom, so 8 of 14 OWL RL builtins could never fire on demo data.
 */

const nodesById = new Map(graphJson.nodes.map((n) => [n.id, n]));
const ownersOf = (targetId: string) =>
  graphJson.edges.filter((e) => e.connector === "owns" && e.target === targetId);

describe("seed: domain accountability reaches more than one person (T6)", () => {
  it("gives every domain an owning actor", () => {
    const domains = graphJson.nodes.filter((n) => n.kind === "domain");
    expect(domains.length).toBeGreaterThan(0);
    for (const domain of domains) {
      const owners = ownersOf(domain.id).filter(
        (e) => nodesById.get(e.source)?.kind === "actor",
      );
      expect(owners.length, `${domain.name} should have an owning actor`).toBeGreaterThan(
        0,
      );
    }
  });

  it("reaches more than one actor through the owns-a-domain chain", () => {
    const domainOwners = new Set(
      graphJson.edges
        .filter(
          (e) => e.connector === "owns" && nodesById.get(e.target)?.kind === "domain",
        )
        .map((e) => e.source),
    );
    expect(domainOwners.size).toBeGreaterThan(1);
  });
});

describe("seed: unowned goals and domains are checkable (T6)", () => {
  it("declares GoalOwnerShape and DomainOwnerShape", () => {
    const ids = governanceJson.rules.map((r) => r.id);
    expect(ids).toContain("GoalOwnerShape");
    expect(ids).toContain("DomainOwnerShape");
  });

  it("leaves at least one goal genuinely unowned, for GoalOwnerShape to find", () => {
    const goals = graphJson.nodes.filter((n) => n.kind === "goal");
    const unowned = goals.filter((g) => ownersOf(g.id).length === 0);
    expect(unowned.length).toBeGreaterThan(0);
  });
});

describe("seed: OWL RL vocabulary the builtin rules need (T6)", () => {
  const triples = graphTriples(graphJson);
  const has = (p: string, o?: string) =>
    triples.some((t) => t.p.value === p && (o === undefined || t.o.value === o));

  it("declares a subPropertyOf axiom", () => {
    expect(has(`${RDFS}subPropertyOf`)).toBe(true);
  });
  it("declares an equivalentClass axiom", () => {
    expect(has(`${OWL}equivalentClass`)).toBe(true);
  });
  it("declares a transitive property", () => {
    expect(has(`${RDF}type`, `${OWL}TransitiveProperty`)).toBe(true);
  });
  it("declares a symmetric property", () => {
    expect(has(`${RDF}type`, `${OWL}SymmetricProperty`)).toBe(true);
  });
  it("declares a functional property", () => {
    expect(has(`${RDF}type`, `${OWL}FunctionalProperty`)).toBe(true);
  });
  it("declares an inverse-functional property", () => {
    expect(has(`${RDF}type`, `${OWL}InverseFunctionalProperty`)).toBe(true);
  });
});
