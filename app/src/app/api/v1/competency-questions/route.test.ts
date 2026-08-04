// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type {
  CompetencyQuestionsResponse,
  SavedCompetencyQuestion,
} from "@/lib/schemas/competency";

const listWithEnforceability = vi.hoisted(() => vi.fn());
const createQuestion = vi.hoisted(() => vi.fn());
const enforceabilityOf = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/competency", () => ({
  listWithEnforceability,
  createQuestion,
  enforceabilityOf,
}));

import { GET, POST } from "./route";

const saved = (over: Partial<SavedCompetencyQuestion> = {}): SavedCompetencyQuestion => ({
  id: "cq-1",
  question: "Does every task have an owner?",
  sparql: "ASK { ?s ?p ?o }",
  expectKind: "ask",
  expectValue: "true",
  enabled: true,
  source: null,
  enforceable: true,
  inertReason: null,
  ...over,
});

describe("GET /api/v1/competency-questions", () => {
  it("lists every question with its enforceability verdict", async () => {
    listWithEnforceability.mockResolvedValueOnce([saved()]);
    const res = await GET(req("/api/v1/competency-questions"));
    const body = await jsonOf<CompetencyQuestionsResponse>(res);
    expect(body.questions).toEqual([saved()]);
  });
});

describe("POST /api/v1/competency-questions", () => {
  it("creates a question and returns it with a save-time verdict, gated on graph:stage", async () => {
    createQuestion.mockResolvedValueOnce({
      id: "cq-1",
      question: "Does every task have an owner?",
      sparql: "ASK { ?s ?p ?o }",
      expectKind: "ask",
      expectValue: "true",
      enabled: true,
      source: null,
    });
    enforceabilityOf.mockResolvedValueOnce(saved());
    const res = await POST(
      jsonReq(
        "/api/v1/competency-questions",
        "POST",
        {
          question: "Does every task have an owner?",
          sparql: "ASK { ?s ?p ?o }",
          expectKind: "ask",
          expectValue: "true",
        },
        asRole("contributor"),
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<SavedCompetencyQuestion>(res);
    expect(body.id).toBe("cq-1");
  });

  it("400s an empty question", async () => {
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/competency-questions",
          "POST",
          { question: "", sparql: "", expectKind: "ask", expectValue: "" },
          asRole("contributor"),
        ),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });

  it("403s Reader", async () => {
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/competency-questions",
          "POST",
          {
            question: "Does every task have an owner?",
            sparql: "ASK { ?s ?p ?o }",
            expectKind: "ask",
            expectValue: "true",
          },
          asRole("reader"),
        ),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });
});
