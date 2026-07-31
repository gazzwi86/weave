// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { Term } from "@/lib/schemas/terms";

import { DELETE, PATCH } from "./route";

const AS_CONTRIBUTOR = asRole("contributor");

/** `FIFO` is a seeded term (test/store-fixture.ts) — real enough to edit/delete. */
const patchFifo = (body: unknown) =>
  PATCH(
    jsonReq("/api/v1/glossary/terms/FIFO", "PATCH", body, AS_CONTRIBUTOR),
    ctx({ id: "FIFO" }),
  );

describe("PATCH /api/v1/glossary/terms/[id]", () => {
  it("updates the term's editable fields (200)", async () => {
    const res = await patchFifo({
      definition: "First in, first out — updated.",
      aka: ["FIFO rule"],
      broader: "",
      narrower: [],
      related: [],
      entities: [],
    });
    expect(res.status).toBe(200);
    const body = await jsonOf<Term>(res);
    expect(body.definition).toBe("First in, first out — updated.");
    expect(body.aka).toEqual(["FIFO rule"]);
    // `term` and `status` are not editable through this route.
    expect(body.term).toBe("FIFO");
  });

  it("404 problem+json for a term that does not exist", async () => {
    const res = await PATCH(
      jsonReq(
        "/api/v1/glossary/terms/nope",
        "PATCH",
        {
          definition: "x",
          aka: [],
          broader: "",
          narrower: [],
          related: [],
          entities: [],
        },
        AS_CONTRIBUTOR,
      ),
      ctx({ id: "nope" }),
    );
    const body = await expectProblem(res, 404, "https://weave.dev/problems/not-found");
    expect(body.detail).toContain("nope");
  });

  it("400 problem+json on an invalid edit", async () => {
    const res = await patchFifo({ definition: "" });
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.some((e) => e.path === "definition")).toBe(true);
  });

  it("a Reader may not edit a term", async () => {
    const res = await PATCH(
      jsonReq(
        "/api/v1/glossary/terms/FIFO",
        "PATCH",
        {
          definition: "x",
          aka: [],
          broader: "",
          narrower: [],
          related: [],
          entities: [],
        },
        asRole("reader"),
      ),
      ctx({ id: "FIFO" }),
    );
    const body = await expectProblem(res, 403, "https://weave.dev/problems/forbidden");
    expect(body.detail).toContain("glossary:create");
  });
});

describe("DELETE /api/v1/glossary/terms/[id]", () => {
  it("removes the term (204)", async () => {
    const res = await DELETE(
      jsonReq("/api/v1/glossary/terms/FIFO", "DELETE", undefined, AS_CONTRIBUTOR),
      ctx({ id: "FIFO" }),
    );
    expect(res.status).toBe(204);
    // Deleting it again finds nothing — proves the first delete really removed it.
    const again = await DELETE(
      jsonReq("/api/v1/glossary/terms/FIFO", "DELETE", undefined, AS_CONTRIBUTOR),
      ctx({ id: "FIFO" }),
    );
    await expectProblem(again, 404, "https://weave.dev/problems/not-found");
  });

  it("a Reader may not delete a term", async () => {
    const res = await DELETE(
      jsonReq("/api/v1/glossary/terms/other-term", "DELETE", undefined, asRole("reader")),
      ctx({ id: "other-term" }),
    );
    const body = await expectProblem(res, 403, "https://weave.dev/problems/forbidden");
    expect(body.detail).toContain("glossary:create");
  });
});
