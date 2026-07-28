// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { resetIdempotency } from "@/lib/api/idempotency";
import { asRole, ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { Member } from "@/lib/schemas/members";

import { PATCH } from "./[id]/route";
import { GET } from "./route";

beforeEach(() => {
  resetIdempotency();
});

describe("GET /api/v1/members", () => {
  it("returns the members slice", async () => {
    const body = await jsonOf<Member[]>(await GET(req("/api/v1/members")));
    expect(body).toHaveLength(6);
    expect(body.find((m) => m.you)?.name).toBe("Gareth Williams");
    expect(body.some((m) => m.type === "agent")).toBe(true);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/members")));
    expect(res.headers.get("x-chaos")).toBeTruthy();
  });
});

describe("PATCH /api/v1/members/{id}", () => {
  it("changes a member's role", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/liam", "PATCH", { role: "Modeller" }),
      ctx({ id: "liam" }),
    );
    expect(res.status).toBe(200);
    expect((await jsonOf<Member>(res)).role).toBe("Modeller");
  });

  it("replays the stored response for a repeated Idempotency-Key", async () => {
    // withChaos handlers may return Response or Promise<Response> — normalize.
    const patch = (role: string): Promise<Response> =>
      Promise.resolve(
        PATCH(
          jsonReq(
            "/api/v1/members/jordan",
            "PATCH",
            { role },
            { "Idempotency-Key": "abc-1" },
          ),
          ctx({ id: "jordan" }),
        ),
      );
    const first = await patch("Modeller");
    expect(first.headers.get("idempotency-replayed")).toBeNull();
    const replay = await patch("Workspace admin"); // same key → stored response, not re-applied
    expect(replay.headers.get("idempotency-replayed")).toBe("true");
    expect((await jsonOf<Member>(replay)).role).toBe("Modeller");
  });

  it("400 problem+json on an unknown role", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/liam", "PATCH", { role: "Emperor" }),
      ctx({ id: "liam" }),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.[0]?.path).toBe("role");
  });

  it("404 problem+json for an unknown member", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/nope", "PATCH", { role: "Modeller" }),
      ctx({ id: "nope" }),
    );
    const problemBody = await expectProblem(
      res,
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(problemBody.status).toBe(404);
  });

  it("409 problem+json for agent principals", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/weave-agent", "PATCH", { role: "Modeller" }),
      ctx({ id: "weave-agent" }),
    );
    const problemBody = await expectProblem(
      res,
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(problemBody.status).toBe(409);
  });
});

describe("RBAC on PATCH /api/v1/members/{id}", () => {
  const patch = (role: string): Promise<Response> =>
    Promise.resolve(
      PATCH(
        jsonReq("/api/v1/members/liam", "PATCH", { role: "Modeller" }, asRole(role)),
        ctx({ id: "liam" }),
      ),
    );

  it("an Owner may change a member's role", async () => {
    expect((await patch("owner")).status).toBe(200);
  });

  it.each(["steward", "contributor", "reader"])("%s may not", async (role) => {
    const body = await expectProblem(
      await patch(role),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("member:update");
    expect(body.status).toBe(403);
  });

  it("a Reader may still READ the members list", async () => {
    const res = await GET(req("/api/v1/members", { headers: asRole("reader") }));
    expect(res.status).toBe(200);
  });
});
