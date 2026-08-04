// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import { MAIN_GRAPH } from "@/lib/store/triples";
import type { DerivationRunDetail } from "@/lib/schemas/reason";

const getRunWithFacts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/store", () => ({ getRunWithFacts }));

import { GET } from "./route";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("GET /api/v1/derivations/runs/{id}", () => {
  it("returns the run with its derived facts", async () => {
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
    getRunWithFacts.mockResolvedValueOnce(detail);
    const res = await GET(req("/api/v1/derivations/runs/run-1"), ctx("run-1"));
    const body = await jsonOf<DerivationRunDetail>(res);
    expect(body).toEqual(detail);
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
