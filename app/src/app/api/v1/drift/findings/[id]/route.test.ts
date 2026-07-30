// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { DriftFinding } from "@/lib/schemas/drift";

// See runs/route.test.ts — ROUTE_PERMISSIONS is outside this surface's ownership.
vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, path: string) =>
      method === "PATCH" && path.startsWith("/api/v1/drift/findings/")
        ? "governance:shape"
        : actual.routePermission(method, path),
  };
});

const dismissFinding = vi.hoisted(() => vi.fn());
vi.mock("@/lib/drift/store", () => ({ dismissFinding }));

import { PATCH } from "./route";

const patch = (id: string, body: unknown) =>
  PATCH(
    jsonReq(`/api/v1/drift/findings/${id}`, "PATCH", body, asRole("steward")),
    ctx({ id }),
  );

describe("PATCH /api/v1/drift/findings/{id}", () => {
  it("dismisses a finding", async () => {
    const finding: DriftFinding = {
      id: "f1",
      kind: "orphaned-term",
      subjectIri: "https://ont.bellbird.coffee/term/cupping",
      detail: "cupping describes nothing",
      quote: null,
      wikiPath: null,
      sentence: "Cupping is a glossary term nothing in the model points to.",
      dismissedAt: "2026-07-30T00:00:00Z",
    };
    dismissFinding.mockResolvedValueOnce(finding);
    const res = await patch("f1", { dismissed: true });
    expect(res.status).toBe(200);
    expect(await jsonOf<DriftFinding>(res)).toEqual(finding);
  });

  it("404s an unknown finding", async () => {
    dismissFinding.mockResolvedValueOnce(null);
    const body = await expectProblem(
      await patch("nope", { dismissed: true }),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("rejects a body that isn't {dismissed: true}", async () => {
    const body = await expectProblem(
      await patch("f1", { dismissed: false }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });

  it("403s a Contributor", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/drift/findings/f1",
          "PATCH",
          { dismissed: true },
          asRole("contributor"),
        ),
        ctx({ id: "f1" }),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });
});
