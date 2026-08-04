// @vitest-environment node
/**
 * POST /api/v1/import/rdf (axioms-and-reasoner.md §19.11, Phase 8 task 2 named
 * tests). `@/lib/import/rdf` is mocked — its own logic is covered DB-free in
 * `src/lib/import/rdf.test.ts`; this route test only owns request validation,
 * the permission gate and error-to-problem mapping.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { RdfImportResult } from "@/lib/schemas/import";

const importRdfMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/import/rdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/import/rdf")>();
  return { ...actual, importRdf: importRdfMock };
});
vi.mock("@/lib/db/pool", () => ({ getPool: () => ({}) }));

const { POST } = await import("./route");

describe("POST /api/v1/import/rdf", () => {
  beforeEach(() => {
    importRdfMock.mockClear();
  });

  it("requires graph:stage", async () => {
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/import/rdf",
          "POST",
          { filename: "doc.ttl", text: "<urn:x:a> <urn:x:b> <urn:x:c> ." },
          asRole("reader"),
        ),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
    expect(importRdfMock).not.toHaveBeenCalled();
  });

  it("stages the file and returns the result", async () => {
    const result: RdfImportResult = {
      proposalId: "p1",
      staged: 3,
      changes: 1,
      skolemised: 0,
    };
    importRdfMock.mockResolvedValueOnce(result);
    const res = await POST(
      jsonReq(
        "/api/v1/import/rdf",
        "POST",
        { filename: "doc.ttl", text: "<urn:x:a> <urn:x:b> <urn:x:c> ." },
        asRole("contributor"),
      ),
    );
    expect(res.status).toBe(201);
    expect(await jsonOf<RdfImportResult>(res)).toEqual(result);
  });

  it("returns problem+json for unparseable turtle", async () => {
    importRdfMock.mockRejectedValueOnce(new Error("expected end of input at line 1"));
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/import/rdf",
          "POST",
          { filename: "bad.ttl", text: "not turtle {{{" },
          asRole("contributor"),
        ),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("bad.ttl");
  });

  it("returns problem+json for a missing body field", async () => {
    await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/import/rdf",
          "POST",
          { filename: "doc.ttl" },
          asRole("contributor"),
        ),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(importRdfMock).not.toHaveBeenCalled();
  });
});
