// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import { NoModelKeyError } from "@/lib/ai/complete";
import type { AskResponse } from "@/lib/schemas/ask";

/*
 * The model and the ontology summary are mocked — a unit test asserts the LOOP
 * (generate → run → one repair → honest empty), not model quality; that is the
 * evals' job (prompts/evals). The store is the empty in-process one, so every
 * generated query legitimately returns zero rows — which is exactly what the
 * honest-empty contract needs.
 */
vi.mock("@/lib/store/ontology", () => ({
  ontologySummary: () => Promise.resolve("Classes: (none)"),
  PROMPT_PREFIXES: "PREFIX x: <http://x#>",
}));
const complete = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/complete", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/complete")>()),
  // The stub answers with the model TEXT; the router wraps that in usage,
  // which is pinned in ai/complete.test.ts rather than in every caller suite.
  complete: async (...args: unknown[]) => ({
    text: (await complete(...args)) as string,
    model: "test-model",
    provider: "Test",
    inputTokens: 0,
    outputTokens: 0,
  }),
}));

import { POST } from "./route";

const post = (question: unknown) => POST(jsonReq("/api/v1/ask", "POST", { question }));

describe("POST /api/v1/ask", () => {
  beforeEach(() => {
    complete.mockReset();
  });

  it("returns the generated query inspectably, with an honest-empty note", async () => {
    complete.mockResolvedValueOnce(
      "```sparql\nSELECT ?s WHERE { ?s ?p ?o } LIMIT 5\n```",
    );
    const res = await post("which systems have no owner?");
    expect(res.status).toBe(200);
    const body = await jsonOf<AskResponse>(res);
    expect(body.sparql).toBe("SELECT ?s WHERE { ?s ?p ?o } LIMIT 5");
    expect(body.repaired).toBe(false);
    expect(body.result?.form).toBe("SELECT");
    expect(body.note).toContain("coverage gap");
  });

  it("repairs once on an engine error, then stops", async () => {
    complete
      .mockResolvedValueOnce("SELECT ?s WHERE { broken (") // parse error
      .mockResolvedValueOnce("ASK { ?s ?p ?o }"); // the one repair
    const body = await jsonOf<AskResponse>(await post("anything"));
    expect(complete).toHaveBeenCalledTimes(2);
    expect(body.repaired).toBe(true);
    expect(body.result?.form).toBe("ASK");
  });

  it("shows the failure when the repair also fails", async () => {
    complete
      .mockResolvedValueOnce("SELECT ?s WHERE { broken (")
      .mockResolvedValueOnce("CANNOT_REPAIR");
    const body = await jsonOf<AskResponse>(await post("anything"));
    expect(body.repaired).toBe(true);
    expect(body.result).toBeUndefined();
    expect(body.note).toContain("could not run");
  });

  it("answers the degraded state with the connect-a-key detail", async () => {
    complete.mockRejectedValueOnce(new NoModelKeyError());
    const body = await expectProblem(
      await post("anything"),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("connect a key");
  });

  it("rejects a missing question", async () => {
    const body = await expectProblem(
      await post(""),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
