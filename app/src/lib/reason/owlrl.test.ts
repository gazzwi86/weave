import { describe, expect, it } from "vitest";

import { assertMonotonic } from "./monotonic";
import { EXCLUDED_RL_FAMILIES, OWL_RL_RULES } from "./owlrl";

/** Reassembles a full CONSTRUCT query from a compiled rule's parts, the way
 *  the stored axiom text would read, so `assertMonotonic` re-parses it. */
function toSparql(rule: (typeof OWL_RL_RULES)[number]): string {
  return `${rule.parts.prologue}\nCONSTRUCT { ${rule.parts.template} } WHERE { ${rule.parts.body} }`;
}

describe("OWL_RL_RULES", () => {
  it("every fixed rule passes the monotonicity gate and the query limits", () => {
    // The plan's prose says "13 named CONSTRUCT constants" but its own SPARQL
    // rule table (§19.3 task 4) lists 14 distinct rule ids (cax-eqc1 AND
    // cax-eqc2, prp-inv1 AND prp-inv2 both count separately). This test
    // follows the concrete table, the source of truth, not the prose count —
    // see the final report's "plan wrong/underspecified" section.
    expect(OWL_RL_RULES).toHaveLength(14);
    for (const rule of OWL_RL_RULES) {
      expect(() => assertMonotonic(toSparql(rule))).not.toThrow();
    }
  });

  it("lists the excluded rule families exactly", () => {
    expect(EXCLUDED_RL_FAMILIES.map((f) => f.family)).toEqual([
      "eq-*",
      "cls-* beyond cax-*",
      "dt-*",
    ]);
    for (const f of EXCLUDED_RL_FAMILIES) expect(f.reason.length).toBeGreaterThan(0);
  });

  it("names every rule with the owlrl: prefix", () => {
    for (const rule of OWL_RL_RULES) expect(rule.iri).toMatch(/^owlrl:/);
  });
});
