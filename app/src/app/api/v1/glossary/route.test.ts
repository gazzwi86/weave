// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { GlossaryResponse, Term } from "@/lib/schemas/terms";

import { GET } from "./route";
import { POST } from "./terms/route";

describe("GET /api/v1/glossary", () => {
  it("returns terms + derived coverage gaps", async () => {
    const res = await GET(req("/api/v1/glossary"));
    const body = await jsonOf<GlossaryResponse>(res);
    expect(body.terms.length).toBeGreaterThanOrEqual(22);
    expect(body.gaps.length).toBeGreaterThan(0);
    const linked = new Set(body.terms.flatMap((t) => t.entities));
    expect(body.gaps.every((g) => !linked.has(g.id))).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/glossary")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=3546");
    expect(res.status).toBe(200);
  });
});

/**
 * `glossary:create` starts at Contributor, and a request that names no role is a Reader
 * (test/auth-fixture.ts) — so the drafting tests grant exactly Contributor. The RBAC
 * block below is what asserts where the line is.
 */
const AS_CONTRIBUTOR = asRole("contributor");

describe("POST /api/v1/glossary/terms", () => {
  it("creates an unconfirmed term (201)", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/glossary/terms",
        "POST",
        {
          term: "Cold brew",
          definition: "Coffee steeped cold for 12+ hours.",
          entities: ["dim-menu"],
        },
        AS_CONTRIBUTOR,
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<Term>(res);
    expect(body.status).toBe("unconfirmed");
    expect(body.aka).toEqual([]);
  });

  it("400 problem+json with field errors on an invalid draft", async () => {
    const res = await POST(
      jsonReq("/api/v1/glossary/terms", "POST", { term: "" }, AS_CONTRIBUTOR),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.some((e) => e.path === "definition")).toBe(true);
  });

  it("409 problem+json on a duplicate term", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/glossary/terms",
        "POST",
        { term: "fifo", definition: "dupe" },
        AS_CONTRIBUTOR,
      ),
    );
    const problemBody = await expectProblem(
      res,
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(problemBody.status).toBe(409);
  });
});

describe("RBAC on POST /api/v1/glossary/terms", () => {
  const draft = (role: string): Promise<Response> =>
    Promise.resolve(
      POST(
        jsonReq(
          "/api/v1/glossary/terms",
          "POST",
          { term: `Term ${role}`, definition: "A definition long enough to pass." },
          asRole(role),
        ),
      ),
    );

  it("a Contributor may create a term — contributing stays open (§3)", async () => {
    expect((await draft("contributor")).status).toBe(201);
  });

  it("a Reader may not", async () => {
    const body = await expectProblem(
      await draft("reader"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("glossary:create");
  });
});
