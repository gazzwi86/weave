// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { ctx, expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import type { ProofResponse } from "@/lib/schemas/reason";
import { MAIN_GRAPH } from "@/lib/store/triples";

const getRunWithFacts = vi.hoisted(() => vi.fn());
const loadRules = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/store", () => ({ getRunWithFacts, loadRules }));
const renderClaimSentence = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/readability", () => ({ renderClaimSentence }));

import { GET } from "./route";

/**
 * `premises` PINNED FORMAT TRIPWIRE (warning 2, §19.7): `derived_fact.premises`
 * is `Record<varName, {type, value, datatype?, lang?}>` — flattening it to
 * `Record<varName, string>`, renaming a key, or dropping `type` breaks every
 * consumer of a stored run, past and future, silently. This fixture is the
 * exact shape a real `insertFacts` row carries (store.ts `termToPremise`);
 * if this test needs editing to keep passing, the format changed and that
 * is the thing to stop and reconsider, not the fixture.
 */
const run = {
  id: "run-1",
  graph: MAIN_GRAPH,
  status: "done" as const,
  requestedBy: "Gareth Williams",
  startedAt: "2026-08-04T00:00:00Z",
  finishedAt: "2026-08-04T00:01:00Z",
  iterations: 2,
  derived: 2,
  detail: null,
  facts: [
    {
      runId: "run-1",
      seq: 0,
      axiomIri: "owlrl:cax-sco",
      iteration: 1,
      s: "urn:weave:e:barista",
      p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o: "urn:weave:t:employee",
      oKind: "NamedNode",
      oDatatype: "",
      oLang: "",
      premises: {
        s: { type: "iri" as const, value: "urn:weave:e:barista" },
        d: { type: "iri" as const, value: "urn:weave:t:barista" },
        c: { type: "iri" as const, value: "urn:weave:t:employee" },
      },
      status: "pending" as const,
    },
  ],
};

describe("GET /api/v1/derivations/runs/{id}/facts/{seq}/proof", () => {
  it("walks premises into a proof tree with rendered sentences, terminating in an asserted leaf", async () => {
    getRunWithFacts.mockResolvedValueOnce(run);
    loadRules.mockResolvedValueOnce({
      rules: [
        {
          iri: "owlrl:cax-sco",
          label: "Subclass typing",
          parts: {
            prologue: "",
            body: "?s a ?d . ?d <http://www.w3.org/2000/01/rdf-schema#subClassOf> ?c",
            template: "?s a ?c",
          },
          patterns: [],
        },
      ],
      skipped: [],
    });
    renderClaimSentence.mockImplementation(
      ({ s, p, o }: { s: string; p: string; o: string }) =>
        Promise.resolve(`${s} —${p}→ ${o}`),
    );
    const res = await GET(
      req("/api/v1/derivations/runs/run-1/facts/0/proof"),
      ctx({ id: "run-1", seq: "0" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<ProofResponse>(res);
    expect(body.proof.axiomIri).toBe("owlrl:cax-sco");
    expect(body.proof.axiomLabel).toBe("Subclass typing");
    // No matching derived_fact for either antecedent triple in this run's
    // fact list, so both children are asserted leaves — no cycle guard
    // needed or added (warning 3), the recursion simply stops.
    expect(body.proof.children).toHaveLength(2);
    for (const child of body.proof.children) {
      expect(child.axiomIri).toBeNull();
      expect(child.children).toEqual([]);
    }
  });

  it("finds a builtin OWL_RL_RULES rule even when loadRules returns none — the proof is not childless just because the rule is not user-authored", async () => {
    getRunWithFacts.mockResolvedValueOnce({
      ...run,
      facts: [
        {
          ...run.facts[0],
          axiomIri: "owlrl:cax-sco", // a real OWL_RL_RULES iri, not stored via loadRules
          s: "urn:weave:e:barista",
          p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
          o: "urn:weave:t:employee",
          premises: {
            c1: { type: "iri" as const, value: "urn:weave:t:barista" },
            c2: { type: "iri" as const, value: "urn:weave:t:employee" },
            x: { type: "iri" as const, value: "urn:weave:e:barista" },
          },
        },
      ],
    });
    // No custom rules stored — the builtin table is the only source for this iri.
    loadRules.mockResolvedValueOnce({ rules: [], skipped: [] });
    renderClaimSentence.mockImplementation(
      ({ s, p, o }: { s: string; p: string; o: string }) =>
        Promise.resolve(`${s} —${p}→ ${o}`),
    );
    const res = await GET(
      req("/api/v1/derivations/runs/run-1/facts/0/proof"),
      ctx({ id: "run-1", seq: "0" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<ProofResponse>(res);
    expect(body.proof.axiomIri).toBe("owlrl:cax-sco");
    // A builtin rule still has a human label, not a raw curie.
    expect(body.proof.axiomLabel).toBe("OWL 2 RL cax-sco");
    // Two antecedents in cax-sco's body: the rule is found and walked, not
    // treated as unknown.
    expect(body.proof.children).toHaveLength(2);
  });

  it("404s an unknown run", async () => {
    getRunWithFacts.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await GET(
        req("/api/v1/derivations/runs/nope/facts/0/proof"),
        ctx({ id: "nope", seq: "0" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("404s an unknown fact seq within a real run", async () => {
    getRunWithFacts.mockResolvedValueOnce(run);
    const body = await expectProblem(
      await GET(
        req("/api/v1/derivations/runs/run-1/facts/9/proof"),
        ctx({ id: "run-1", seq: "9" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("#9");
  });
});
