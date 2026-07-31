// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { NewStatement, Statement } from "@/lib/schemas/governance";
import { resetGovernance } from "../../../../../../test/store-fixture";

import { POST } from "./route";

beforeEach(() => {
  resetGovernance();
});

const draft: NewStatement = {
  name: "Menu change window",
  document: "Food Safety Manual v2",
  section: "§4.2",
  quote: "Menus MUST be reviewed within 48 hours of a supplier change.",
  rfc: "MUST",
};

const post = (body: unknown, role = "contributor") =>
  POST(jsonReq("/api/v1/governance/statement", "POST", body, asRole(role)));

describe("POST /api/v1/governance/statement", () => {
  it("creates a statement as a Contributor — not Steward-only", async () => {
    const res = await post(draft);
    expect(res.status).toBe(201);
    const body = await jsonOf<Statement>(res);
    expect(body).toEqual({ ...draft, shape: null });
  });

  it("403s a Reader — statements are Contributor-and-up", async () => {
    const body = await expectProblem(
      await post(draft, "reader"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });

  it("409s a name that already exists", async () => {
    await post(draft);
    const body = await expectProblem(
      await post(draft),
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(body.detail).toContain("already exists");
  });

  it("400s a missing quote", async () => {
    const rest: Partial<NewStatement> = { ...draft };
    delete rest.quote;
    const body = await expectProblem(
      await post(rest),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
