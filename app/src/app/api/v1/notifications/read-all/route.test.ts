// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asMember, jsonOf, req } from "@/lib/api/test-utils";
import type { NotificationsResponse } from "@/lib/schemas/notifications";

import { resetNotificationReads } from "@/../test/store-fixture";

import { GET } from "../route";
import { POST } from "./route";

beforeEach(() => {
  resetNotificationReads();
});

describe("POST /api/v1/notifications/read-all", () => {
  it("marks every notification read and persists it — a reload sees it read", async () => {
    const res = await POST(req("/api/v1/notifications/read-all", { method: "POST" }));
    expect(res.status).toBe(200);
    const body = await jsonOf<NotificationsResponse>(res);
    expect(body.unread).toBe(0);
    expect(body.items.every((n) => n.read)).toBe(true);

    // "Reload" — a fresh GET — is the regression this task fixes: the old UI-local
    // "Mark all read" reset to unread the moment the page reloaded.
    const after = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications")),
    );
    expect(after.unread).toBe(0);
    expect(after.items.every((n) => n.read)).toBe(true);
  });

  it("PER MEMBER: marking all read for one member leaves another member's unread count untouched", async () => {
    const before = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications", { headers: asMember("gareth") })),
    );
    expect(before.unread).toBeGreaterThan(0);

    await POST(
      req("/api/v1/notifications/read-all", {
        method: "POST",
        headers: asMember("gareth"),
      }),
    );

    const matty = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications", { headers: asMember("matty") })),
    );
    expect(matty.unread).toBe(before.unread);
  });
});
