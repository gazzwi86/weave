/**
 * Regression test for the seeder writing `sh:construct` rule bodies straight
 * into the policy graph with no gate at all — see scripts/seed.mjs
 * `seedGovernance`'s derivation loop. `loadRules` (reason/store.ts) now
 * refuses a non-monotone rule at load time, but the seeder could still write
 * one: this pins that `seedGovernance` runs `assertMonotonic` over a
 * derivation rule's `construct` BEFORE it writes anything, so a bad seed
 * fixture fails the seed loudly instead of landing in the policy graph.
 */
import { describe, expect, it } from "vitest";

import { seedGovernance } from "../scripts/seed.mjs";

/** A fake Executor that throws if queried — proves the gate rejects the bad
 *  rule before any write is attempted. */
function noWritesExecutor() {
  return {
    query: async () => {
      throw new Error("seedGovernance must not write before the gate runs");
    },
  };
}

describe("seedGovernance — monotonicity gate at write time", () => {
  it("refuses a non-monotone derivation rule before writing anything", async () => {
    const gov = {
      documents: [],
      statements: [],
      rules: [],
      derivations: [
        {
          id: "BadRule",
          label: "bad rule",
          document: "Data Governance Policy v2",
          construct: "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o . MINUS { ?s ?p ?o } }",
        },
      ],
    };
    await expect(seedGovernance(noWritesExecutor(), gov)).rejects.toThrow(
      /BadRule.*MINUS|monotonicity gate/,
    );
  });
});
