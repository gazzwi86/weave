// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type {
  MergeResponse,
  Proposal,
  ProposalChange,
  ProposalsResponse,
} from "@/lib/schemas/proposals";

import {
  addProposalChange,
  createProposal,
  createdNotifications,
  resetNotifications,
  setChangeStatus,
} from "@/../test/store-fixture";

import { POST as postChange } from "./[id]/changes/route";
import { POST as postMerge } from "./[id]/merge/route";
import { GET as getOne } from "./[id]/route";
import { GET as getAll, POST as postProposal } from "./route";

describe("GET /api/v1/proposals", () => {
  it("returns the Versions & changes slice", async () => {
    const body = await jsonOf<ProposalsResponse>(await getAll(req("/api/v1/proposals")));
    expect(body.currentVersion).toBe("v14");
    expect(body.versions.some((v) => v.current)).toBe(true);
    expect(body.proposals.map((p) => p.id)).toEqual(["menu", "loyalty", "supplier"]);
    expect(Object.keys(body.tripleDiffs)).toContain("draft");
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => getAll(req("/api/v1/proposals")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=1342");
    expect(res.status).toBe(200);
  });
});

describe("GET /api/v1/proposals/{id}", () => {
  it("returns one proposal with conflicts", async () => {
    const body = await jsonOf<Proposal>(
      await getOne(req("/api/v1/proposals/menu"), ctx({ id: "menu" })),
    );
    expect(body.name).toBe("Menu refresh Q3");
    expect(body.conflicts).toHaveLength(2);
  });

  it("404 problem+json for an unknown id", async () => {
    const res = await getOne(req("/api/v1/proposals/nope"), ctx({ id: "nope" }));
    const problemBody = await expectProblem(
      res,
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(problemBody.status).toBe(404);
  });
});

/**
 * The roles these two routes need, granted explicitly: a request that names no role is a
 * Reader (test/auth-fixture.ts), so a 201 here is evidence `graph:stage` reaches
 * Contributor and a 200 below is evidence `graph:merge` reaches Steward — which is what
 * an Owner-by-default fixture could never show.
 */
const AS_CONTRIBUTOR = asRole("contributor");
const AS_STEWARD = asRole("steward");

describe("POST /api/v1/proposals/{id}/changes", () => {
  it("stages a change on an open proposal (201)", async () => {
    const res = await postChange(
      jsonReq(
        "/api/v1/proposals/menu/changes",
        "POST",
        {
          entity: "Oat milk supplier",
          kind: "Component",
          tag: "ADD",
          note: "new supplier portal",
        },
        AS_CONTRIBUTOR,
      ),
      ctx({ id: "menu" }),
    );
    expect(res.status).toBe(201);
    expect((await jsonOf<ProposalChange>(res)).status).toBe("pending");
  });

  it("409 problem+json when the proposal is merged", async () => {
    const res = await postChange(
      jsonReq(
        "/api/v1/proposals/supplier/changes",
        "POST",
        {
          entity: "X",
          kind: "Task",
          tag: "MOD",
          note: "n",
        },
        AS_CONTRIBUTOR,
      ),
      ctx({ id: "supplier" }),
    );
    const problemBody = await expectProblem(
      res,
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(problemBody.status).toBe(409);
  });

  it("400 problem+json on an invalid change body", async () => {
    const res = await postChange(
      jsonReq("/api/v1/proposals/menu/changes", "POST", { tag: "NOPE" }, AS_CONTRIBUTOR),
      ctx({ id: "menu" }),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });
});

describe("POST /api/v1/proposals", () => {
  it("201, Location header, and the created branch on success", async () => {
    const res = await postProposal(
      jsonReq(
        "/api/v1/proposals",
        "POST",
        { name: "Summer menu 2027", intent: "Seasonal refresh" },
        AS_CONTRIBUTOR,
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<Proposal>(res);
    expect(body.name).toBe("Summer menu 2027");
    expect(body.status).toBe("open");
    expect(body.changes).toEqual([]);
    expect(res.headers.get("Location")).toBe(`/api/v1/proposals/${body.id}`);
  });

  it("defaults an empty intent to the placeholder", async () => {
    const body = await jsonOf<Proposal>(
      await postProposal(
        jsonReq(
          "/api/v1/proposals",
          "POST",
          { name: "No-intent proposal" },
          AS_CONTRIBUTOR,
        ),
      ),
    );
    expect(body.intent).toBe("No intent recorded yet.");
  });

  it("400 problem+json on an invalid body", async () => {
    const res = await postProposal(
      jsonReq("/api/v1/proposals", "POST", { name: "" }, AS_CONTRIBUTOR),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });
});

/*
 * The gate itself needs a database (post-merge view + shapes) and is covered by
 * `pnpm e2e`; `test/store-fixture.ts` stands an unresolved conflict in for a blocking
 * violation so the route's own four branches are exercised here.
 */
describe("POST /api/v1/proposals/{id}/merge", () => {
  const mergeReq = async (id: string): Promise<Response> =>
    postMerge(
      req(`/api/v1/proposals/${id}/merge`, { method: "POST", headers: AS_STEWARD }),
      ctx({ id }),
    );

  it("200 with merged:false and the blocking violations when the gate refuses", async () => {
    const res = await mergeReq("menu");
    expect(res.status).toBe(200);
    const body = await jsonOf<MergeResponse>(res);
    expect(body.merged).toBe(false);
    expect(body.blocking.length).toBeGreaterThan(0);
    expect(body.blocking[0].resultSeverity).toBe("Violation");
    expect(body.blocking[0].resultMessage).toBeTruthy();
    expect(body.added + body.removed).toBe(0);
  });

  it("200 with merged:true when the gate passes, carrying the rest to a follow-up", async () => {
    const body = await jsonOf<MergeResponse>(await mergeReq("loyalty"));
    expect(body.merged).toBe(true);
    expect(body.blocking).toEqual([]);
    // "Loyalty tier rework" seeds 1 accepted, 1 rejected and 2 pending. Only the
    // accepted one merges; the other three are carried, since the body named none
    // to reject — nothing is dropped by default (store/merge.ts `disposition`).
    expect(body.movedToFollowUp).toBe(3);
    expect(body.rejected).toBe(0);
    expect(body.followUpId).toBeTruthy();
  });

  it("notifies the proposal's author (not the merging actor) once merged", async () => {
    resetNotifications();
    const own = await createProposal("Own to merge", "Prove it.", "Priya Osei");
    await addProposalChange(own.id, {
      entity: "x",
      kind: "system",
      tag: "ADD",
      note: "n",
    });
    await setChangeStatus(own.id, 0, "accepted");
    expect(createdNotifications()).toHaveLength(0);
    const body = await jsonOf<MergeResponse>(await mergeReq(own.id));
    expect(body.merged).toBe(true);
    expect(createdNotifications()).toHaveLength(1);
    expect(createdNotifications()[0].title).toContain("merged into main");
  });

  it("names the follow-up proposal in the notification when changes are carried", async () => {
    resetNotifications();
    const own = await createProposal("Own with leftovers", "Prove it.", "Priya Osei");
    await addProposalChange(own.id, {
      entity: "x",
      kind: "system",
      tag: "ADD",
      note: "n",
    });
    await addProposalChange(own.id, {
      entity: "y",
      kind: "system",
      tag: "ADD",
      note: "n2",
    });
    await setChangeStatus(own.id, 0, "accepted");
    const body = await jsonOf<MergeResponse>(await mergeReq(own.id));
    expect(body.followUpId).toBeTruthy();
    expect(createdNotifications()[0].body).toContain("follow-up");
  });

  it("no self-notification when the merging actor is the proposal's own author", async () => {
    resetNotifications();
    const own = await createProposal(
      "Merged by its own author",
      "Prove it.",
      "Gareth Williams",
    );
    await addProposalChange(own.id, {
      entity: "x",
      kind: "system",
      tag: "ADD",
      note: "n",
    });
    await setChangeStatus(own.id, 0, "accepted");
    await mergeReq(own.id);
    expect(createdNotifications()).toHaveLength(0);
  });

  it("409 problem+json when no change has been accepted — nothing to merge", async () => {
    // A brand-new proposal has no changes at all, so it certainly has no accepted
    // one. A merge merges accepted changes; with none, the state refuses the request.
    const created = await jsonOf<Proposal>(
      await postProposal(
        jsonReq(
          "/api/v1/proposals",
          "POST",
          { name: "Nothing accepted yet" },
          AS_CONTRIBUTOR,
        ),
      ),
    );
    const problemBody = await expectProblem(
      await mergeReq(created.id),
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(problemBody.detail).toContain("no accepted changes");
  });

  it("409 problem+json when the proposal is already merged", async () => {
    const problemBody = await expectProblem(
      await mergeReq("supplier"),
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(problemBody.detail).toContain("already merged");
  });

  it("404 problem+json for an unknown id", async () => {
    const problemBody = await expectProblem(
      await mergeReq("nope"),
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(problemBody.status).toBe(404);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => mergeReq("menu"));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a latency fault, which delays the REAL response and annotates it with the
    // exact delay. Asserting the value is what makes this fail if injection breaks.
    expect(res.headers.get("x-chaos")).toBe("latency;ms=1507");
    expect(res.status).toBe(200);
  });
});

/*
 * .SPEC.md §2's matrix, at the two routes that split it: staging is open to a
 * Contributor and merging is not. The matrix itself is table-tested in
 * src/lib/auth/access.test.ts; these assert the wiring — `withChaos` →
 * `requirePermission` — and the shape of the 403 document.
 */
describe("RBAC on the proposal routes", () => {
  const stage = (role: string): Promise<Response> =>
    Promise.resolve(
      postChange(
        jsonReq(
          "/api/v1/proposals/menu/changes",
          "POST",
          { entity: "Oat milk", kind: "Component", tag: "ADD", note: "n" },
          asRole(role),
        ),
        ctx({ id: "menu" }),
      ),
    );
  const merge = (role: string): Promise<Response> =>
    Promise.resolve(
      postMerge(
        req("/api/v1/proposals/menu/merge", { method: "POST", headers: asRole(role) }),
        ctx({ id: "menu" }),
      ),
    );
  const create = (role: string): Promise<Response> =>
    Promise.resolve(
      postProposal(jsonReq("/api/v1/proposals", "POST", { name: "n" }, asRole(role))),
    );

  it("a Contributor may stage a change — contributing stays open (§3)", async () => {
    expect((await stage("contributor")).status).toBe(201);
  });

  it("a Contributor may open a proposal — same rank as staging (§3)", async () => {
    expect((await create("contributor")).status).toBe(201);
  });

  it("a Reader may not open a proposal", async () => {
    const body = await expectProblem(
      await create("reader"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });

  it("a Reader may not stage a change", async () => {
    const body = await expectProblem(
      await stage("reader"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
    expect(body.instance).toBe("/api/v1/proposals/menu/changes");
  });

  it.each(["owner", "steward", "owner,steward"])("%s may merge", async (role) => {
    expect((await merge(role)).status).toBe(200);
  });

  it.each(["contributor", "reader"])("%s may not merge", async (role) => {
    const body = await expectProblem(
      await merge(role),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.title).toBe("Permission denied");
    expect(body.detail).toContain("graph:merge");
  });
});
