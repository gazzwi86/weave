/**
 * Cross-checks our hand-rolled fixed-point loop (`fixpoint.ts` +
 * `owlrl.ts`) against a real, independent OWL/N3 reasoner (EYE, via the
 * `eyereasoner` dev dependency) over one shared fixture
 * (`__fixtures__/differential.ttl`). This is the ONLY file in the repo
 * allowed to import `eyereasoner` — it is a dev-only oracle, never a
 * production dependency (axioms-and-reasoner.md, ruling G1, 2026-08-04).
 *
 * Translation is mechanical because every OWL_RL_RULES body is a pure BGP:
 * `CONSTRUCT { T } WHERE { B }` becomes N3 `{ B } => { T } .`. Two rules
 * (`prp-fp`, `prp-ifp`) have FILTER bodies with no clean N3 translation;
 * `toN3Rule` returns null for those and EYE simply never runs them. The
 * fixture (see its own header) deliberately carries no data that would
 * trigger them, so both engines' output sets should still match exactly.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { n3reasoner } from "eyereasoner";
import { namedNode, parse, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import { quadKey, runFixpoint } from "./fixpoint";
import { OWL_RL_RULES } from "./owlrl";
import type { Rule } from "./rules";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = readFileSync(path.join(HERE, "__fixtures__", "differential.ttl"), "utf8");
const GRAPH = "urn:weave:test";

export const EXPECTED_SKIPPED = ["owlrl:prp-fp", "owlrl:prp-ifp"];

/** `PREFIX px: <iri>` (SPARQL) becomes `@prefix px: <iri> .` (N3/Turtle).
 *  Lines that don't match a PREFIX declaration pass through unchanged. */
function convertPrologue(prologue: string): string {
  return prologue
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = /^PREFIX\s+([^\s:]*):\s*<([^>]*)>$/i.exec(line);
      return m ? `@prefix ${m[1]}: <${m[2]}> .` : line;
    })
    .join("\n");
}

/** Returns null for a rule whose body is not a pure BGP (FILTER, UNION,
 *  paths). Null means SKIPPED, and the skip list is itself asserted. */
export function toN3Rule(rule: Rule): string | null {
  if (/\bFILTER\b/i.test(rule.parts.body)) return null;
  return `${convertPrologue(rule.parts.prologue)}\n{ ${rule.parts.body} } => { ${rule.parts.template} } .`;
}

describe("EYE differential", () => {
  it("skips exactly the rules with FILTER bodies", () => {
    const skipped = OWL_RL_RULES.filter((r) => toN3Rule(r) === null).map((r) => r.iri);
    expect(new Set(skipped)).toEqual(new Set(EXPECTED_SKIPPED));
  });

  it("derives the same fact set as EYE for every non-skipped rule", async () => {
    const store = new Store();
    store.load(FIXTURE, { format: "text/turtle", to_graph_name: namedNode(GRAPH) });
    const result = runFixpoint(store, GRAPH, OWL_RL_RULES);
    expect(result.status).toBe("done");
    const ours = new Set(result.fired.map((f) => quadKey(f.quad)));

    const n3Rules = OWL_RL_RULES.map(toN3Rule).filter((r): r is string => r !== null);
    const data = `${FIXTURE}\n\n${n3Rules.join("\n\n")}`;
    const derivedText = await n3reasoner(data, undefined, {
      output: "derivations",
      outputType: "string",
    });
    const derivedQuads = parse(derivedText, { format: "text/turtle" });
    const theirs = new Set(Array.from(derivedQuads).map((q) => quadKey(q)));

    expect(ours).toEqual(theirs);
  }, 20_000);
});
