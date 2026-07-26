// @vitest-environment node
import { describe, expect, it } from "vitest";

import { ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type {
  MergeResponse,
  Proposal,
  ProposalChange,
  ProposalsResponse,
} from "@/lib/schemas/proposals";

import { POST as postChange } from "./[id]/changes/route";
import { POST as postMerge } from "./[id]/merge/route";
import { GET as getOne } from "./[id]/route";
import { GET as getAll } from "./route";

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
    expect(res.headers.get("x-chaos")).toBeTruthy();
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

describe("POST /api/v1/proposals/{id}/changes", () => {
  it("stages a change on an open proposal (201)", async () => {
    const res = await postChange(
      jsonReq("/api/v1/proposals/menu/changes", "POST", {
        entity: "Oat milk supplier",
        kind: "Component",
        tag: "ADD",
        note: "new supplier portal",
      }),
      ctx({ id: "menu" }),
    );
    expect(res.status).toBe(201);
    expect((await jsonOf<ProposalChange>(res)).reviewed).toBe(false);
  });

  it("409 problem+json when the proposal is merged", async () => {
    const res = await postChange(
      jsonReq("/api/v1/proposals/supplier/changes", "POST", {
        entity: "X",
        kind: "Task",
        tag: "MOD",
        note: "n",
      }),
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
      jsonReq("/api/v1/proposals/menu/changes", "POST", { tag: "NOPE" }),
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

/*
 * The gate itself needs a database (post-merge view + shapes) and is covered by
 * `pnpm e2e`; `test/store-fixture.ts` stands an unresolved conflict in for a blocking
 * violation so the route's own four branches are exercised here.
 */
describe("POST /api/v1/proposals/{id}/merge", () => {
  const mergeReq = (id: string): Promise<Response> =>
    postMerge(req(`/api/v1/proposals/${id}/merge`, { method: "POST" }), ctx({ id }));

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

  it("200 with merged:true when the gate passes", async () => {
    const body = await jsonOf<MergeResponse>(await mergeReq("loyalty"));
    expect(body.merged).toBe(true);
    expect(body.blocking).toEqual([]);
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
    expect(res.headers.get("x-chaos")).toBeTruthy();
  });
});
