// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { RunCompetencyQuestionsResponse } from "@/lib/schemas/competency";

const runQuestions = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/competency", () => ({ runQuestions }));

import { POST } from "./route";

describe("POST /api/v1/competency-questions/run", () => {
  it("runs every enabled question and returns the score plus results", async () => {
    runQuestions.mockResolvedValueOnce({
      passed: 1,
      total: 2,
      results: [
        {
          id: "cq-1",
          question: "Does every task have an owner?",
          passed: true,
          inert: false,
          expected: "true",
          got: "true",
        },
        {
          id: "cq-2",
          question: "Does the invented term hold?",
          passed: false,
          inert: true,
          expected: "true",
          got: "cannot run: no type, property or entity named 'urn:weave:invented'",
        },
      ],
    });
    const res = await POST(
      jsonReq("/api/v1/competency-questions/run", "POST", {}, asRole("contributor")),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<RunCompetencyQuestionsResponse>(res);
    expect(body).toEqual({
      passed: 1,
      total: 2,
      results: [
        {
          id: "cq-1",
          question: "Does every task have an owner?",
          passed: true,
          inert: false,
          expected: "true",
          got: "true",
        },
        {
          id: "cq-2",
          question: "Does the invented term hold?",
          passed: false,
          inert: true,
          expected: "true",
          got: "cannot run: no type, property or entity named 'urn:weave:invented'",
        },
      ],
    });
  });
});
