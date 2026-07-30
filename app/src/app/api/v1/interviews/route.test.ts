// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { InterviewsResponse } from "@/lib/schemas/interviews";

import { GET } from "./route";

describe("GET /api/v1/interviews", () => {
  it("returns requests, the live session and results", async () => {
    const body = await jsonOf<InterviewsResponse>(await GET(req("/api/v1/interviews")));
    expect(body.requests.length).toBeGreaterThan(0);
    expect(body.session.transcript.length).toBeGreaterThan(0);
    expect(body.results.transcript.length).toBeGreaterThan(0);
    expect(body.results.claims.length).toBeGreaterThan(0);
  });

  it("every claim and conflict option's utterance ref resolves in the results transcript", async () => {
    const body = await jsonOf<InterviewsResponse>(await GET(req("/api/v1/interviews")));
    const utteranceIds = new Set(body.results.transcript.map((u) => u.id));
    for (const claim of body.results.claims) {
      expect(utteranceIds.has(claim.utterance)).toBe(true);
    }
    for (const option of body.results.conflict.options) {
      expect(utteranceIds.has(option.utterance)).toBe(true);
    }
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/interviews")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=2766");
    expect(res.status).toBe(200);
  });
});
