// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { SavedCompetencyQuestion } from "@/lib/schemas/competency";

const updateQuestion = vi.hoisted(() => vi.fn());
const deleteQuestion = vi.hoisted(() => vi.fn());
const enforceabilityOf = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/competency", () => ({
  updateQuestion,
  deleteQuestion,
  enforceabilityOf,
}));

import { DELETE, PATCH } from "./route";

const patchBody = {
  question: "Does every task have a named owner?",
  sparql: "ASK { ?s ?p ?o }",
  expectKind: "ask" as const,
  expectValue: "true",
  source: null,
  enabled: true,
};

describe("PATCH /api/v1/competency-questions/{id}", () => {
  it("saves an edit and returns the refreshed verdict, gated on graph:stage", async () => {
    updateQuestion.mockResolvedValueOnce({ id: "cq-1", ...patchBody });
    const saved: SavedCompetencyQuestion = {
      id: "cq-1",
      ...patchBody,
      enforceable: false,
      inertReason: "urn:weave:no-such-term",
    };
    enforceabilityOf.mockResolvedValueOnce(saved);
    const res = await PATCH(
      jsonReq(
        "/api/v1/competency-questions/cq-1",
        "PATCH",
        patchBody,
        asRole("contributor"),
      ),
      ctx({ id: "cq-1" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<SavedCompetencyQuestion>(res);
    expect(body.enforceable).toBe(false);
    expect(body.inertReason).toBe("urn:weave:no-such-term");
  });

  it("404s an unknown id", async () => {
    updateQuestion.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/competency-questions/nope",
          "PATCH",
          patchBody,
          asRole("contributor"),
        ),
        ctx({ id: "nope" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("403s Reader", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/competency-questions/cq-1",
          "PATCH",
          patchBody,
          asRole("reader"),
        ),
        ctx({ id: "cq-1" }),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });
});

describe("DELETE /api/v1/competency-questions/{id}", () => {
  it("deletes a question", async () => {
    deleteQuestion.mockResolvedValueOnce(true);
    const res = await DELETE(
      jsonReq(
        "/api/v1/competency-questions/cq-1",
        "DELETE",
        undefined,
        asRole("contributor"),
      ),
      ctx({ id: "cq-1" }),
    );
    expect(res.status).toBe(204);
  });

  it("404s an unknown id", async () => {
    deleteQuestion.mockResolvedValueOnce(false);
    const body = await expectProblem(
      await DELETE(
        jsonReq(
          "/api/v1/competency-questions/nope",
          "DELETE",
          undefined,
          asRole("contributor"),
        ),
        ctx({ id: "nope" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });
});
