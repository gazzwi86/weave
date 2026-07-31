// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, req } from "@/lib/api/test-utils";
import { resetGovernance } from "../../../../../../../test/store-fixture";

import { DELETE } from "./route";

beforeEach(() => {
  resetGovernance();
});

describe("DELETE /api/v1/governance/rule/{id}", () => {
  it("retires an existing shape as a Steward", async () => {
    const res = await DELETE(
      req("/api/v1/governance/rule/DatasetClassificationShape", {
        method: "DELETE",
        headers: asRole("steward"),
      }),
      ctx({ id: "DatasetClassificationShape" }),
    );
    expect(res.status).toBe(204);
  });

  it("404s an id that doesn't exist", async () => {
    const body = await expectProblem(
      await DELETE(
        req("/api/v1/governance/rule/NoSuchShape", {
          method: "DELETE",
          headers: asRole("steward"),
        }),
        ctx({ id: "NoSuchShape" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("NoSuchShape");
  });

  it("403s a Contributor — retiring a shape is Steward-and-up", async () => {
    const body = await expectProblem(
      await DELETE(
        req("/api/v1/governance/rule/DatasetClassificationShape", {
          method: "DELETE",
          headers: asRole("contributor"),
        }),
        ctx({ id: "DatasetClassificationShape" }),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });
});
