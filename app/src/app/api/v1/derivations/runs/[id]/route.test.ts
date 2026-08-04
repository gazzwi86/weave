// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import { MAIN_GRAPH } from "@/lib/store/triples";
import type { DerivationRunDetail, DerivationRunDetailView } from "@/lib/schemas/reason";

const getRunWithFacts = vi.hoisted(() => vi.fn());
const ruleBodies = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/store", () => ({ getRunWithFacts, ruleBodies }));
const renderClaimSentence = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/readability", () => ({ renderClaimSentence }));

import { GET, ruleVerdict } from "./route";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const detail: DerivationRunDetail = {
  id: "run-1",
  graph: MAIN_GRAPH,
  status: "done",
  requestedBy: "Gareth Williams",
  startedAt: "2026-08-04T00:00:00Z",
  finishedAt: "2026-08-04T00:01:00Z",
  iterations: 3,
  derived: 1,
  detail: null,
  facts: [
    {
      runId: "run-1",
      seq: 0,
      axiomIri: "owlrl:cax-sco",
      iteration: 1,
      s: "urn:weave:e:1",
      p: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
      o: "urn:weave:e:2",
      oKind: "NamedNode",
      oDatatype: "",
      oLang: "",
      premises: {},
      status: "pending",
    },
  ],
};

describe("GET /api/v1/derivations/runs/{id}", () => {
  it("adds a rendered sentence and monotonicity verdict per fact", async () => {
    getRunWithFacts.mockResolvedValueOnce(detail);
    ruleBodies.mockResolvedValueOnce(
      new Map([
        [
          "owlrl:cax-sco",
          "CONSTRUCT { ?s a ?c } WHERE { ?s a ?d . ?d rdfs:subClassOf ?c }",
        ],
      ]),
    );
    renderClaimSentence.mockResolvedValueOnce("urn:weave:e:1 is a urn:weave:e:2");
    const res = await GET(req("/api/v1/derivations/runs/run-1"), ctx("run-1"));
    const body = await jsonOf<DerivationRunDetailView>(res);
    expect(body).toEqual({
      ...detail,
      facts: [
        {
          ...detail.facts[0],
          sentence: "urn:weave:e:1 is a urn:weave:e:2",
          monotonic: true,
          monotonicDetail: null,
        },
      ],
    });
  });

  it("flags a fact whose rule body is missing as not monotonic", async () => {
    getRunWithFacts.mockResolvedValueOnce(detail);
    ruleBodies.mockResolvedValueOnce(new Map());
    renderClaimSentence.mockResolvedValueOnce("urn:weave:e:1 is a urn:weave:e:2");
    const res = await GET(req("/api/v1/derivations/runs/run-1"), ctx("run-1"));
    const body = await jsonOf<DerivationRunDetailView>(res);
    expect(body.facts[0]).toMatchObject({
      monotonic: false,
      monotonicDetail: "no sh:rule/sh:construct body in the policy store",
    });
  });

  it("404s an unknown run id", async () => {
    getRunWithFacts.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await GET(req("/api/v1/derivations/runs/nope"), ctx("nope")),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });
});

describe("ruleVerdict", () => {
  it("passes a monotone CONSTRUCT rule", () => {
    expect(
      ruleVerdict("CONSTRUCT { ?s a ?c } WHERE { ?s a ?d . ?d rdfs:subClassOf ?c }"),
    ).toEqual({ monotonic: true, monotonicDetail: null });
  });

  it("names the banned construct in a non-monotone rule", () => {
    const verdict = ruleVerdict(
      "CONSTRUCT { ?s a ?c } WHERE { ?s a ?d . NOT EXISTS { ?s a ?c } }",
    );
    expect(verdict.monotonic).toBe(false);
    expect(verdict.monotonicDetail).toContain("EXISTS");
  });

  it("refuses with no body at all", () => {
    expect(ruleVerdict(undefined)).toEqual({
      monotonic: false,
      monotonicDetail: "no sh:rule/sh:construct body in the policy store",
    });
  });
});
