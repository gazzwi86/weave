// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { resetIdempotency } from "@/lib/api/idempotency";
import { asRole, ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { can } from "@/lib/auth/access";
import { firstChaosFault } from "@/lib/chaos/testing";
// Relative, not `@/lib/store`: that alias points HERE at runtime but types as the real
// store, which has no reset — the fixture's own escape hatch has to be named directly.
import { resetMembers } from "../../../../../test/store-fixture";
import type { Member } from "@/lib/schemas/members";

import { roleChanges } from "@/../test/store-fixture";

import { PATCH } from "./[id]/route";
import { GET } from "./route";

beforeEach(() => {
  resetIdempotency();
  // `setMemberRole` mutates the shared fixture, and roles now MEAN something —
  // a test that leaves Gareth demoted changes what the next test may do.
  resetMembers();
});

describe("GET /api/v1/members", () => {
  it("returns the members slice", async () => {
    const body = await jsonOf<Member[]>(await GET(req("/api/v1/members")));
    expect(body).toHaveLength(6);
    expect(body.find((m) => m.you)?.name).toBe("Gareth Williams");
    expect(body.some((m) => m.type === "agent")).toBe(true);
  });

  it("carries the caller's own permission role on the `you` entry", async () => {
    // THE CONTRACT the role-aware UI reads: `you: true` marks the caller and `role` is
    // the real `member.role`, so `can(role, cap)` on the client answers what the server
    // will answer. Not a display label — one vocabulary.
    const body = await jsonOf<Member[]>(await GET(req("/api/v1/members")));
    const me = body.find((m) => m.you);
    expect(me?.role).toBe("owner");
    expect(can(me?.role ?? null, "member:update")).toBe(true);
    expect(can(body.find((m) => m.id === "matty")?.role ?? null, "member:update")).toBe(
      false,
    );
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => GET(req("/api/v1/members")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=1912");
    expect(res.status).toBe(200);
  });
});

/**
 * `member:update` is Owner-only, and a request that says nothing about roles is a Reader
 * (test/auth-fixture.ts) — so every PATCH below has to grant it explicitly. That is the
 * point of the least-privileged default: the 200s in this block now prove the matrix
 * permits an Owner, rather than passing whatever the matrix said.
 */
const AS_OWNER = asRole("owner");

describe("PATCH /api/v1/members/{id}", () => {
  it("changes a member's role", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/liam", "PATCH", { role: "contributor" }, AS_OWNER),
      ctx({ id: "liam" }),
    );
    expect(res.status).toBe(200);
    expect((await jsonOf<Member>(res)).role).toBe("contributor");
    // The audit record is the compliance-relevant half of a role change (§4), so it is
    // asserted here rather than left to e2e: who changed it, and from what to what.
    const [change] = roleChanges();
    expect(change).toMatchObject({ id: "liam", from: "reader", to: "contributor" });
    expect(change.actor).toBeTruthy();
  });

  it("records nothing when the change is refused", async () => {
    const before = roleChanges().length;
    const res = await PATCH(
      jsonReq("/api/v1/members/nobody", "PATCH", { role: "reader" }, AS_OWNER),
      ctx({ id: "nobody" }),
    );
    expect(res.status).toBe(404);
    expect(roleChanges()).toHaveLength(before);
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
            { ...AS_OWNER, "Idempotency-Key": "abc-1" },
          ),
          ctx({ id: "jordan" }),
        ),
      );
    const first = await patch("contributor");
    expect(first.headers.get("idempotency-replayed")).toBeNull();
    const replay = await patch("owner"); // same key → stored response, not re-applied
    expect(replay.headers.get("idempotency-replayed")).toBe("true");
    expect((await jsonOf<Member>(replay)).role).toBe("contributor");
  });

  it("400 problem+json on an unknown role", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/liam", "PATCH", { role: "Emperor" }, AS_OWNER),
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
      jsonReq("/api/v1/members/nope", "PATCH", { role: "contributor" }, AS_OWNER),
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
      jsonReq("/api/v1/members/weave-agent", "PATCH", { role: "contributor" }, AS_OWNER),
      ctx({ id: "weave-agent" }),
    );
    const problemBody = await expectProblem(
      res,
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(problemBody.status).toBe(409);
  });

  it("409 problem+json rather than demote the deployment's last Owner", async () => {
    // Gareth holds `owner` and is the only Owner in the fixture.
    const res = await PATCH(
      jsonReq("/api/v1/members/gareth", "PATCH", { role: "steward" }, AS_OWNER),
      ctx({ id: "gareth" }),
    );
    const body = await expectProblem(res, 409, "https://weave.dev/problems/conflict");
    expect(body.detail).toContain("last Owner");
  });

  it("allows the demotion once a second Owner exists", async () => {
    const promote = await PATCH(
      jsonReq("/api/v1/members/shelley", "PATCH", { role: "owner" }, AS_OWNER),
      ctx({ id: "shelley" }),
    );
    expect(promote.status).toBe(200);
    const res = await PATCH(
      jsonReq("/api/v1/members/gareth", "PATCH", { role: "steward" }, AS_OWNER),
      ctx({ id: "gareth" }),
    );
    expect(res.status).toBe(200);
    expect((await jsonOf<Member>(res)).role).toBe("steward");
  });

  it("lets the last Owner change role as long as they stay an Owner", async () => {
    const res = await PATCH(
      jsonReq("/api/v1/members/gareth", "PATCH", { role: "owner" }, AS_OWNER),
      ctx({ id: "gareth" }),
    );
    expect(res.status).toBe(200);
  });
});

/**
 * `member:update` opens at Steward (base gate), but `canManageMember` (access.ts)
 * makes a SECOND, target-aware check: a Steward may only touch a member whose
 * current role AND newly-granted role both sit strictly below their own rank —
 * never a peer Steward, never an Owner, never a grant at or above their own.
 */
describe("RBAC on PATCH /api/v1/members/{id}", () => {
  const patchAs = (id: string, role: string, callerRole: string): Promise<Response> =>
    Promise.resolve(
      PATCH(
        jsonReq(`/api/v1/members/${id}`, "PATCH", { role }, asRole(callerRole)),
        ctx({ id }),
      ),
    );

  it("an Owner may change a member's role", async () => {
    expect((await patchAs("liam", "contributor", "owner")).status).toBe(200);
  });

  it("a Steward may promote a Reader/Contributor below them to Contributor", async () => {
    // liam is a reader in the fixture — strictly below steward on both ends.
    expect((await patchAs("liam", "contributor", "steward")).status).toBe(200);
  });

  it("a Steward may not grant Steward — the granted role is not below their own", async () => {
    const body = await expectProblem(
      await patchAs("liam", "steward", "steward"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("not below yours");
  });

  it("a Steward may not touch a peer Steward — shelley's CURRENT role is not below theirs", async () => {
    const body = await expectProblem(
      await patchAs("shelley", "contributor", "steward"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("not below yours");
  });

  it("a Steward may not touch an Owner", async () => {
    const body = await expectProblem(
      await patchAs("gareth", "steward", "steward"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("not below yours");
  });

  it.each(["contributor", "reader"])(
    "%s lacks the base member:update permission entirely",
    async (role) => {
      const body = await expectProblem(
        await patchAs("liam", "contributor", role),
        403,
        "https://weave.dev/problems/forbidden",
      );
      expect(body.detail).toContain("member:update");
      expect(body.status).toBe(403);
    },
  );

  it("a Reader may still READ the members list", async () => {
    const res = await GET(req("/api/v1/members", { headers: asRole("reader") }));
    expect(res.status).toBe(200);
  });
});
