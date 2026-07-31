// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { ModelVersion } from "@/lib/schemas/graph";

import { POST as postVersion } from "./route";

const AS_STEWARD = asRole("steward");

/**
 * "Review & publish draft" — the store-fixture stand-in mints the next version over
 * the (already-current) fixture graph; `pnpm e2e` covers the real `model_version`
 * insert + `is_current` flip against Postgres.
 */
describe("POST /api/v1/versions", () => {
  it("201, Location header, and the minted version on success", async () => {
    const res = await postVersion(
      jsonReq(
        "/api/v1/versions",
        "POST",
        { releaseNote: "Supplier onboarding, allergen matrix fixes." },
        AS_STEWARD,
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<ModelVersion>(res);
    expect(body.current).toBe(true);
    expect(body.releaseNote).toBe("Supplier onboarding, allergen matrix fixes.");
    expect(res.headers.get("Location")).toBe("/api/v1/proposals");
  });

  it("400 problem+json when the release note is missing", async () => {
    const res = await postVersion(jsonReq("/api/v1/versions", "POST", {}, AS_STEWARD));
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });

  it("400 problem+json when the release note is empty", async () => {
    const res = await postVersion(
      jsonReq("/api/v1/versions", "POST", { releaseNote: "" }, AS_STEWARD),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() =>
      postVersion(jsonReq("/api/v1/versions", "POST", { releaseNote: "n" }, AS_STEWARD)),
    );
    expect(res.status).toBeGreaterThanOrEqual(200);
  });
});

/*
 * .SPEC.md §2's matrix: publish is Steward-and-Owner-only, same rank as merge
 * (docs/standards/rbac-multi-tenancy.md). The matrix itself is table-tested in
 * src/lib/auth/access.test.ts; this asserts the wiring on this route.
 */
describe("RBAC on POST /api/v1/versions", () => {
  const publish = (role: string): Promise<Response> =>
    Promise.resolve(
      postVersion(
        jsonReq("/api/v1/versions", "POST", { releaseNote: "n" }, asRole(role)),
      ),
    );

  it.each(["owner", "steward", "owner,steward"])("%s may publish", async (role) => {
    expect((await publish(role)).status).toBe(201);
  });

  it.each(["contributor", "reader"])("%s may not publish", async (role) => {
    const body = await expectProblem(
      await publish(role),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.title).toBe("Permission denied");
    expect(body.detail).toContain("graph:publish");
  });
});
