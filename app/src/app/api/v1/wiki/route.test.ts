// @vitest-environment node
import { describe, expect, it } from "vitest";

import { ctx, expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { WikiListResponse, WikiPage } from "@/lib/schemas/wiki";

import { GET as getPage } from "./[...path]/route";
import { GET as getIndex } from "./route";

describe("GET /api/v1/wiki", () => {
  it("returns nav metadata without page bodies", async () => {
    const body = await jsonOf<WikiListResponse>(await getIndex(req("/api/v1/wiki")));
    expect(body.pages.length).toBeGreaterThanOrEqual(16);
    expect(body.sections.governance).toBe("Governance documents");
    expect(body.pages.every((p) => !("body" in p))).toBe(true);
    // policy-doc pages carry their governance document name (W2 dual-surface)
    expect(
      body.pages
        .filter((p) => p.type === "policy-doc")
        .every((p) => p.governanceDoc !== undefined),
    ).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => getIndex(req("/api/v1/wiki")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=631");
    expect(res.status).toBe(200);
  });
});

describe("GET /api/v1/wiki/{...path}", () => {
  it("returns a full page with body and revisions", async () => {
    const path = ["capabilities", "inventory", "par-levels-rationale"];
    const res = await getPage(req(`/api/v1/wiki/${path.join("/")}`), ctx({ path }));
    const body = await jsonOf<WikiPage>(res);
    expect(body.title).toBe("Par levels — why they exist");
    expect(body.body.length).toBeGreaterThan(0);
    expect(body.revisions?.length).toBeGreaterThanOrEqual(3);
  });

  it("404 problem+json for a missing page", async () => {
    const res = await getPage(
      req("/api/v1/wiki/nope/nope"),
      ctx({ path: ["nope", "nope"] }),
    );
    const problemBody = await expectProblem(
      res,
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(problemBody.status).toBe(404);
  });
});
