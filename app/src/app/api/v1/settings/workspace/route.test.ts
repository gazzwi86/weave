// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type { Workspace } from "@/lib/schemas/workspace";

// `updateWorkspace` mutates the shared fixture, so a suite that edits the workspace
// must undo it — same reasoning as `resetMembers` in ../../members/route.test.ts.
import { resetWorkspace } from "@/../test/store-fixture";

import { GET, PATCH } from "./route";

beforeEach(() => {
  resetWorkspace();
});

describe("GET /api/v1/settings/workspace", () => {
  it("returns the seeded workspace identity — not the deleted hardcode", async () => {
    const body = await jsonOf<Workspace>(await GET(req("/api/v1/settings/workspace")));
    expect(body).toEqual({
      name: "Bellbird Coffee",
      description: "Specialty coffee & kitchen — three sites across Melbourne, AU.",
      region: "Australia (ap-southeast-2)",
    });
  });
});

describe("PATCH /api/v1/settings/workspace", () => {
  const AS_OWNER = asRole("owner");

  it("an Owner can edit the workspace's name/description/region", async () => {
    const next = {
      name: "Bellbird Coffee Co.",
      description: "New description.",
      region: "Australia (ap-southeast-2)",
    };
    const res = await PATCH(
      jsonReq("/api/v1/settings/workspace", "PATCH", next, AS_OWNER),
    );
    expect(res.status).toBe(200);
    expect(await jsonOf<Workspace>(res)).toEqual(next);

    // The write persists — a second GET sees it, not the old value.
    const after = await jsonOf<Workspace>(await GET(req("/api/v1/settings/workspace")));
    expect(after).toEqual(next);
  });

  it("400 problem+json on an empty name", async () => {
    const body = await expectProblem(
      await PATCH(
        jsonReq(
          "/api/v1/settings/workspace",
          "PATCH",
          { name: "", description: "x", region: "Australia (ap-southeast-2)" },
          AS_OWNER,
        ),
      ),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.[0]?.path).toBe("name");
  });

  it.each(["steward", "contributor", "reader"])(
    "%s may not edit workspace identity",
    async (role) => {
      const body = await expectProblem(
        await PATCH(
          jsonReq(
            "/api/v1/settings/workspace",
            "PATCH",
            { name: "Nope", description: "", region: "" },
            asRole(role),
          ),
        ),
        403,
        "https://weave.dev/problems/forbidden",
      );
      expect(body.detail).toContain("settings:manage");
    },
  );
});
