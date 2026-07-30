// @vitest-environment node
import { describe, expect, it } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { NotificationsResponse } from "@/lib/schemas/notifications";

import { GET } from "./route";

describe("GET /api/v1/notifications", () => {
  it("returns items with a derived unread count and real link targets", async () => {
    const body = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications")),
    );
    expect(body.items).toHaveLength(7);
    expect(body.unread).toBe(body.items.filter((n) => !n.read).length);
    expect(
      body.items.every((n) => n.link.section.length > 0 && n.link.sub.length > 0),
    ).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/notifications")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=1312");
    expect(res.status).toBe(200);
  });
});
