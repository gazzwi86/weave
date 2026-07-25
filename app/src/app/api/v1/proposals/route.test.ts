// @vitest-environment node
import { describe, expect, it } from "vitest";

import { ctx, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type {
  Proposal,
  ProposalChange,
  ProposalsResponse,
} from "@/lib/schemas/proposals";

import { POST as postChange } from "./[id]/changes/route";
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
