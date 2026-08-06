// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import {
  anonReq,
  asRole,
  expectProblem,
  jsonOf,
  jsonReq,
  req,
} from "@/lib/api/test-utils";
import type { NotificationPreferences } from "@/lib/schemas/notification-preferences";

import { resetNotificationPreferences } from "@/../test/store-fixture";

import { GET, PATCH } from "./route";

beforeEach(() => {
  resetNotificationPreferences();
});

describe("GET /api/v1/settings/notification-preferences", () => {
  it("is empty until a preference is set — absence means the UI default applies", async () => {
    const body = await jsonOf<NotificationPreferences>(
      await GET(req("/api/v1/settings/notification-preferences")),
    );
    expect(body).toEqual({});
  });

  it("401s an anonymous request", async () => {
    const body = await expectProblem(
      await GET(anonReq("/api/v1/settings/notification-preferences")),
      401,
      "https://weave.dev/problems/unauthorized",
    );
    expect(body.status).toBe(401);
  });
});

describe("PATCH /api/v1/settings/notification-preferences", () => {
  it("persists a toggle and returns the caller's full preference map", async () => {
    const res = await PATCH(
      jsonReq(
        "/api/v1/settings/notification-preferences",
        "PATCH",
        { id: "rule-violations", enabled: true },
        asRole("reader"),
      ),
    );
    expect(res.status).toBe(200);
    expect(await jsonOf<NotificationPreferences>(res)).toEqual({
      "rule-violations": true,
    });

    // The write persists — a second GET sees it.
    const after = await jsonOf<NotificationPreferences>(
      await GET(req("/api/v1/settings/notification-preferences")),
    );
    expect(after).toEqual({ "rule-violations": true });
  });

  it("self-service: even a Reader may set their own preferences (settings:read)", async () => {
    const res = await PATCH(
      jsonReq(
        "/api/v1/settings/notification-preferences",
        "PATCH",
        { id: "rule-violations", enabled: false },
        asRole("reader"),
      ),
    );
    expect(res.status).toBe(200);
  });

  it("400 problem+json on a malformed body", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/settings/notification-preferences",
          "PATCH",
          { id: "", enabled: "yes" },
          asRole("reader"),
        ),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });
});
