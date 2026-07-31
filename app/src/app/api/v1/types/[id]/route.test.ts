// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { ProposalChange } from "@/lib/schemas/proposals";
// Relative, not `@/lib/store`: that alias points HERE at runtime but types as the real
// store, which has no reset — mirrors members/route.test.ts's own escape hatch.
import { resetTypes } from "../../../../../../test/store-fixture";

import { DELETE, PATCH } from "./route";

beforeEach(() => {
  resetTypes();
});

describe("PATCH /api/v1/types/{id} — extend (properties-only body)", () => {
  it("stages an additive property change on a built-in type as an Owner", async () => {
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
    const body = await jsonOf<ProposalChange>(res);
    expect(body.tag).toBe("MOD");
    expect(body.triples?.some((t) => t.op === "add")).toBe(true);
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

describe("PATCH /api/v1/types/{id} — full edit", () => {
  it("stages a label edit as a MOD change (TypeFormDrawer edit mode)", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/types/domain", "PATCH", { label: "Domains" }, asRole("owner")),
      ctx({ id: "domain" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<ProposalChange>(res);
    expect(body.tag).toBe("MOD");
    expect(body.triples?.some((t) => t.op === "del")).toBe(true);
    expect(body.triples?.some((t) => t.op === "add")).toBe(true);
  });

  it("404s when nothing about the edit actually changed", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq("/api/v1/types/domain", "PATCH", { label: "Domain" }, asRole("owner")),
        ctx({ id: "domain" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("domain");
  });

  it("400s on an empty edit body (UpdateTypeSchema.refine)", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq("/api/v1/types/domain", "PATCH", {}, asRole("owner")),
        ctx({ id: "domain" }),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});

describe("DELETE /api/v1/types/{id}", () => {
  it("stages a DEL change with the delete resolution as a Steward", async () => {
    const res = await DELETE(
      jsonReq(
        "/api/v1/types/dataset",
        "DELETE",
        { entities: "delete" },
        asRole("steward"),
      ),
      ctx({ id: "dataset" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<ProposalChange>(res);
    expect(body.tag).toBe("DEL");
    expect(body.triples?.every((t) => t.op === "del")).toBe(true);
  });

  it("stages the reassign resolution as del+add rdf:type triples per entity", async () => {
    const res = await DELETE(
      jsonReq(
        "/api/v1/types/dataset",
        "DELETE",
        { entities: "reassign", reassignTo: "domain" },
        asRole("steward"),
      ),
      ctx({ id: "dataset" }),
    );
    expect(res.status).toBe(200);
    const body = await jsonOf<ProposalChange>(res);
    expect(body.tag).toBe("DEL");
    expect(body.triples?.some((t) => t.op === "add")).toBe(true);
  });

  it("403s a Contributor — delete is a shape edit too", async () => {
    const body = await expectProblem(
      await DELETE(
        jsonReq(
          "/api/v1/types/dataset",
          "DELETE",
          { entities: "delete" },
          asRole("contributor"),
        ),
        ctx({ id: "dataset" }),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });

  it("404s an unknown type id", async () => {
    const body = await expectProblem(
      await DELETE(
        jsonReq(
          "/api/v1/types/nope",
          "DELETE",
          { entities: "delete" },
          asRole("steward"),
        ),
        ctx({ id: "nope" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("nope");
  });

  it("404s a reassign whose target type doesn't exist", async () => {
    const body = await expectProblem(
      await DELETE(
        jsonReq(
          "/api/v1/types/dataset",
          "DELETE",
          { entities: "reassign", reassignTo: "gone" },
          asRole("steward"),
        ),
        ctx({ id: "dataset" }),
      ),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(body.detail).toContain("dataset");
  });

  it("400s on an invalid resolution body", async () => {
    const body = await expectProblem(
      await DELETE(
        jsonReq(
          "/api/v1/types/dataset",
          "DELETE",
          { entities: "reassign" },
          asRole("steward"),
        ),
        ctx({ id: "dataset" }),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });
});
