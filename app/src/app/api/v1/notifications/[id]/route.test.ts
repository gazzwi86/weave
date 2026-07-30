// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asMember, ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type { Notification, NotificationsResponse } from "@/lib/schemas/notifications";

// Relative-via-alias, not `@/lib/store`: that alias points HERE at runtime but types
// as the real store, which has no reset — same pattern as members/route.test.ts.
import { resetNotificationReads } from "@/../test/store-fixture";

import { PATCH } from "./route";
import { GET } from "../route";

beforeEach(() => {
  resetNotificationReads();
});

describe("PATCH /api/v1/notifications/{id}", () => {
  it("marks a notification read and persists it — a reload sees it read", async () => {
    const before = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications")),
    );
    const target = before.items.find((n) => !n.read);
    expect(target).toBeDefined();
    const id = target?.id ?? "";

    const patched = await PATCH(
      jsonReq(`/api/v1/notifications/${id}`, "PATCH", { read: true }),
      ctx({ id }),
    );
    expect(patched.status).toBe(200);
    expect((await jsonOf<Notification>(patched)).read).toBe(true);

    // "Reload" — a fresh GET, not the response just returned — is the regression
    // this whole task exists to fix: UI-local state used to reset here.
    const after = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications")),
    );
    expect(after.items.find((n) => n.id === id)?.read).toBe(true);
    expect(after.unread).toBe(before.unread - 1);
  });

  it("PER MEMBER: one member reading a notification does not mark it read for another", async () => {
    const before = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications", { headers: asMember("gareth") })),
    );
    const target = before.items.find((n) => !n.read);
    expect(target).toBeDefined();
    const id = target?.id ?? "";

    const patched = await PATCH(
      jsonReq(`/api/v1/notifications/${id}`, "PATCH", { read: true }, asMember("gareth")),
      ctx({ id }),
    );
    expect(patched.status).toBe(200);

    // Gareth's own view now shows it read.
    const gareth = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications", { headers: asMember("gareth") })),
    );
    expect(gareth.items.find((n) => n.id === id)?.read).toBe(true);

    // Matty's view — same notification, a different member — is untouched.
    const matty = await jsonOf<NotificationsResponse>(
      await GET(req("/api/v1/notifications", { headers: asMember("matty") })),
    );
    expect(matty.items.find((n) => n.id === id)?.read).toBe(false);
    expect(matty.unread).toBe(before.unread);
  });

  it("404 problem+json for an unknown notification", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/notifications/nope", "PATCH", { read: true }),
      ctx({ id: "nope" }),
    );
    const body = await expectProblem(res, 404, "https://weave.dev/problems/not-found");
    expect(body.status).toBe(404);
  });

  it("400 problem+json when the body is not { read: true }", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/notifications/n-budget-80", "PATCH", { read: false }),
      ctx({ id: "n-budget-80" }),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.status).toBe(400);
  });
});
