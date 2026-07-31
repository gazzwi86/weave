// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { TypeRecord } from "@/lib/schemas/types";
// Relative, not `@/lib/store`: that alias points HERE at runtime but types as the real
// store, which has no reset — mirrors members/route.test.ts's own escape hatch.
import { resetTypes } from "../../../../../test/store-fixture";

import { PATCH } from "./[id]/route";
import { POST } from "./route";

beforeEach(() => {
  resetTypes();
});

const draft = {
  label: "Roastery machine",
  stratum: "technology" as const,
  solid: "cube" as const,
  description: "A machine in the roastery.",
  properties: [{ key: "serial", label: "Serial", kind: "text" as const, required: true }],
};

describe("POST /api/v1/types", () => {
  it("creates a custom type as a Steward", async () => {
    const res = await POST(jsonReq("/api/v1/types", "POST", draft, asRole("steward")));
    expect(res.status).toBe(201);
    const body = await jsonOf<TypeRecord>(res);
    expect(body).toMatchObject({
      id: "roasteryMachine",
      label: "Roastery machine",
      stratum: "technology",
      custom: true,
    });
  });

  it("403s a Contributor — type creation is a shape edit", async () => {
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/types", "POST", draft, asRole("contributor"))),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });

  it("400s on a missing label", async () => {
    const rest: Partial<typeof draft> = { ...draft };
    delete rest.label;
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/types", "POST", rest, asRole("steward"))),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });

  it("409s a name that collides with a built-in type's id", async () => {
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/types",
          "POST",
          { ...draft, label: "Domain" },
          asRole("steward"),
        ),
      ),
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(body.detail).toContain("Domain");
  });

  it("409s creating the same custom type twice", async () => {
    await POST(jsonReq("/api/v1/types", "POST", draft, asRole("steward")));
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/types", "POST", draft, asRole("steward"))),
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(body.detail).toContain("Roastery machine");
  });
});

describe("PATCH /api/v1/types/{id}", () => {
  it("extends a built-in type as an Owner", async () => {
    const res = await PATCH(
      jsonReq(
        "/api/v1/types/domain",
        "PATCH",
        {
          properties: [
            { key: "risk", label: "Risk tier", kind: "text", required: false },
          ],
        },
        asRole("owner"),
      ),
      ctx({ id: "domain" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<TypeRecord>(res);
    expect(body.properties?.some((p) => p.key === "risk")).toBe(true);
  });

  it("403s a Contributor", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/types/domain",
          "PATCH",
          { properties: [{ key: "risk", label: "Risk", kind: "text", required: false }] },
          asRole("contributor"),
        ),
        ctx({ id: "domain" }),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });

  it("404s an unknown type id", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/types/nope",
          "PATCH",
          { properties: [{ key: "risk", label: "Risk", kind: "text", required: false }] },
          asRole("owner"),
        ),
        ctx({ id: "nope" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("400s on an empty properties array", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq("/api/v1/types/domain", "PATCH", { properties: [] }, asRole("owner")),
        ctx({ id: "domain" }),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
