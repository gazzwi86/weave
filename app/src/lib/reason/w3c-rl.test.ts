import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { namedNode, parse, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import { quadKey, runFixpoint } from "./fixpoint";
import { OWL_RL_RULES } from "./owlrl";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "__fixtures__", "w3c-rl");
const GRAPH = "urn:weave:test";

// One case per implemented OWL_RL_RULES id — see owlrl.test.ts for why this
// is 14, not the plan's "13".
const CASES = [
  "scm-sco",
  "scm-spo",
  "cax-sco",
  "cax-eqc1",
  "cax-eqc2",
  "prp-dom",
  "prp-rng",
  "prp-spo1",
  "prp-inv1",
  "prp-inv2",
  "prp-trp",
  "prp-symp",
  "prp-fp",
  "prp-ifp",
] as const;

describe("CASES coverage", () => {
  it("covers every OWL_RL_RULES id exactly", () => {
    expect(new Set(CASES)).toEqual(
      new Set(OWL_RL_RULES.map((r) => r.iri.replace(/^owlrl:/, ""))),
    );
    expect(CASES).toHaveLength(OWL_RL_RULES.length);
  });
});

describe.each(CASES)("W3C OWL 2 RL case %s", (name) => {
  it(`derives the expected conclusion for ${name}`, () => {
    const dir = path.join(FIXTURES, name);
    const premise = readFileSync(path.join(dir, "premise.ttl"), "utf8");
    const conclusion = readFileSync(path.join(dir, "conclusion.ttl"), "utf8");

    const store = new Store();
    store.load(premise, { format: "text/turtle", to_graph_name: namedNode(GRAPH) });
    const result = runFixpoint(store, GRAPH, OWL_RL_RULES);

    // Exact-set assertion: every case's fixture is minimal by design (one
    // axiom, just enough data to trigger it) so exactly the listed
    // conclusion(s) should fire and NOTHING else. A "present" check (the old
    // form of this test) cannot tell a correct rule from one that over-fires
    // — e.g. a body missing a join constraint that also derives unrelated
    // triples would still pass. quadKey ignores the graph component, so
    // expected quads need not carry GRAPH themselves.
    const expected = new Set(
      Array.from(parse(conclusion, { format: "text/turtle" })).map(quadKey),
    );
    const actual = new Set(result.fired.map((f) => quadKey(f.quad)));
    expect(actual).toEqual(expected);
  });
});
