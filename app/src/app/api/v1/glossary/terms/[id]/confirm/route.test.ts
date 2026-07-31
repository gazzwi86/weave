// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { Term } from "@/lib/schemas/terms";

import { PATCH } from "./route";

const AS_STEWARD = asRole("steward");

/** `Allergen matrix` is a seeded unconfirmed term (test/store-fixture.ts). */
const confirm = (role: string) =>
  PATCH(
    jsonReq(
      "/api/v1/glossary/terms/Allergen matrix/confirm",
      "PATCH",
      undefined,
      asRole(role),
    ),
    ctx({ id: "Allergen matrix" }),
  );

describe("PATCH /api/v1/glossary/terms/[id]/confirm", () => {
  it("flips an unconfirmed term to published (200)", async () => {
    const res = await confirm("steward");
    expect(res.status).toBe(200);
    const body = await jsonOf<Term>(res);
    expect(body.status).toBe("published");
    expect(body.term).toBe("Allergen matrix");
  });

  it("404 problem+json for a term that does not exist", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/glossary/terms/nope/confirm", "PATCH", undefined, AS_STEWARD),
      ctx({ id: "nope" }),
    );
    const body = await expectProblem(res, 404, "https://weave.dev/problems/not-found");
    expect(body.detail).toContain("nope");
  });

  it("an Owner may confirm a term", async () => {
    expect((await confirm("owner")).status).toBe(200);
  });

  it.each(["contributor", "reader"])(
    "%s may not confirm a term — this is Steward-and-up, above glossary:create",
    async (role) => {
      const body = await expectProblem(
        await confirm(role),
        403,
        "https://weave.dev/problems/forbidden",
      );
      expect(body.detail).toContain("glossary:confirm");
    },
  );
});
