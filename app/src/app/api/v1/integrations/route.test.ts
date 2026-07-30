// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";

import { GET } from "./route";

describe("GET /api/v1/integrations", () => {
  it("returns connectors + ingest sources", async () => {
    const body = await jsonOf<IntegrationsResponse>(
      await GET(req("/api/v1/integrations")),
    );
    expect(body.integrations).toHaveLength(13);
    expect(body.integrations.filter((i) => i.status === "connected")).toHaveLength(5);
    // every ingest source is a known integration
    const names = new Set(body.integrations.map((i) => i.name));
    expect(body.ingestSources.every((s) => names.has(s))).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/integrations")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=3539");
    expect(res.status).toBe(200);
  });
});
