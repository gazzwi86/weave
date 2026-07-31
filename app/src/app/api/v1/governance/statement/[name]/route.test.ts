// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type { Statement } from "@/lib/schemas/governance";
import { resetGovernance } from "../../../../../../../test/store-fixture";

import { DELETE, PATCH } from "./route";

beforeEach(() => {
  resetGovernance();
});

const NAME = "Allergen availability";

describe("PATCH /api/v1/governance/statement/{name}", () => {
  it("edits a statement's fields as a Contributor", async () => {
    const res = await PATCH(
      jsonReq(
        `/api/v1/governance/statement/${NAME}`,
        "PATCH",
        { section: "§4.2" },
        asRole("contributor"),
      ),
      ctx({ name: NAME }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<Statement>(res);
    expect(body.section).toBe("§4.2");
    expect(body.quote).toContain("Allergen information");
  });

  it("404s a name that doesn't exist", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/governance/statement/No%20Such",
          "PATCH",
          { section: "§1" },
          asRole("contributor"),
        ),
        ctx({ name: "No Such" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("No Such");
  });

  it("403s a Reader", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          `/api/v1/governance/statement/${NAME}`,
          "PATCH",
          { section: "§4.2" },
          asRole("reader"),
        ),
        ctx({ name: NAME }),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });
});

describe("DELETE /api/v1/governance/statement/{name}", () => {
  it("deletes a statement as a Contributor", async () => {
    const res = await DELETE(
      req(`/api/v1/governance/statement/${NAME}`, {
        method: "DELETE",
        headers: asRole("contributor"),
      }),
      ctx({ name: NAME }),
    );
    expect(res.status).toBe(204);
  });

  it("404s a name that doesn't exist", async () => {
    const body = await expectProblem(
      await DELETE(
        req("/api/v1/governance/statement/No%20Such", {
          method: "DELETE",
          headers: asRole("contributor"),
        }),
        ctx({ name: "No Such" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("No Such");
  });
});
