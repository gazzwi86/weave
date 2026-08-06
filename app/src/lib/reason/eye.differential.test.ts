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
 *
 * WHAT THIS CAN AND CANNOT CATCH (read before trusting a green run here):
 *
 * CAN catch: a rule whose W3C RL semantics we got wrong for the 12
 * non-FILTER rules, PROVIDED the bug also survives `toN3Rule`'s mechanical
 * BGP translation — e.g. transitivity applied over the wrong property,
 * a swapped subject/object in a template, a missing join variable that
 * makes a rule over- or under-fire. EYE is a genuinely independent
 * implementation, so agreement on those rules over `differential.ttl` is
 * real evidence.
 *
 * CANNOT catch:
 *  - `prp-fp` and `prp-ifp`: never run through EYE at all (see above),
 *    are ENTIRELY exempt from this differential, and are additionally
 *    exercised only over a fixture engineered to avoid triggering them.
 *    Their only test coverage against a real conclusion is `w3c-rl.test.ts`.
 *  - A bug shared by both engines' inputs, because both start from the same
 *    `OWL_RL_RULES` bodies: an error in `owlrl.ts` itself (wrong predicate,
 *    wrong direction) is baked into what gets translated, so EYE faithfully
 *    reproduces our own mistake and the two sides still agree.
 *  - A bug in `toN3Rule`/`convertPrologue` that changes a rule's meaning in
 *    translation (not just fails to translate it) — that would make EYE
 *    "confirm" a DIFFERENT rule than the one we actually run in production.
 *  - Anything about `fixpoint.ts`'s own execution semantics: iteration
 *    order, the `maxIterations`/`maxDerived` caps, or how derived facts are
 *    persisted back into the store. This file runs `runFixpoint` to
 *    completion on a small fixture and only ever inspects the final set.
 *  - Anything about the fixed 14-rule table's fitness for OUR domain data
 *    (the seed graph) — `differential.ttl` is a synthetic fixture, not
 *    real graph content.
 *
 * In short: this is a translation-correctness check for 12 of 14 rules
 * against one hand-built fixture, not a soundness proof and not a
 * substitute for `w3c-rl.test.ts`'s exact-set assertions.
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
