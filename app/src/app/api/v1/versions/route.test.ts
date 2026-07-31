// @vitest-environment node
import { describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { ModelVersion } from "@/lib/schemas/graph";

import {
  addProposalChange,
  createProposal,
  createdNotifications,
  mergeProposal,
  resetNotifications,
  setChangeStatus,
} from "@/../test/store-fixture";

import { POST as postVersion } from "./route";

const AS_STEWARD = asRole("steward");

/**
 * "Review & publish draft" — the store-fixture stand-in mints the next version over
 * the (already-current) fixture graph; `pnpm e2e` covers the real `model_version`
 * insert + `is_current` flip against Postgres.
 */
describe("POST /api/v1/versions", () => {
  it("201, Location header, and the minted version on success", async () => {
    const res = await postVersion(
      jsonReq(
        "/api/v1/versions",
        "POST",
        { releaseNote: "Supplier onboarding, allergen matrix fixes." },
        AS_STEWARD,
      ),
    );
    expect(res.status).toBe(201);
    const body = await jsonOf<ModelVersion>(res);
    expect(body.current).toBe(true);
    expect(body.releaseNote).toBe("Supplier onboarding, allergen matrix fixes.");
    expect(res.headers.get("Location")).toBe("/api/v1/proposals");
  });

  it("400 problem+json when the release note is missing", async () => {
    const res = await postVersion(jsonReq("/api/v1/versions", "POST", {}, AS_STEWARD));
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });

  it("400 problem+json when the release note is empty", async () => {
    const res = await postVersion(
      jsonReq("/api/v1/versions", "POST", { releaseNote: "" }, AS_STEWARD),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.errors?.length).toBeGreaterThan(0);
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() =>
      postVersion(jsonReq("/api/v1/versions", "POST", { releaseNote: "n" }, AS_STEWARD)),
    );
    expect(res.status).toBeGreaterThanOrEqual(200);
  });

  it("notifies the author of a proposal stamped into this version, not the publisher", async () => {
    resetNotifications();
    const own = await createProposal("Stamped by publish", "Prove it.", "Priya Osei");
    await addProposalChange(own.id, {
      entity: "x",
      kind: "system",
      tag: "ADD",
      note: "n",
    });
    await setChangeStatus(own.id, 0, "accepted");
    await mergeProposal(own.id, "Priya Osei");
    expect(createdNotifications()).toHaveLength(0);
    const res = await postVersion(
      jsonReq(
        "/api/v1/versions",
        "POST",
        { releaseNote: "Publish notify test." },
        AS_STEWARD,
      ),
    );
    expect(res.status).toBe(201);
    expect(createdNotifications()).toHaveLength(1);
    expect(createdNotifications()[0].title).toContain("published");
    expect(createdNotifications()[0].body).toBe("Publish notify test.");
  });

  it("no self-notification when the publisher is also the stamped proposal's author", async () => {
    resetNotifications();
    const own = await createProposal("Self-published", "Prove it.", "Gareth Williams");
    await addProposalChange(own.id, {
      entity: "x",
      kind: "system",
      tag: "ADD",
      note: "n",
    });
    await setChangeStatus(own.id, 0, "accepted");
    await mergeProposal(own.id, "Gareth Williams");
    await postVersion(
      jsonReq("/api/v1/versions", "POST", { releaseNote: "Self publish." }, AS_STEWARD),
    );
    expect(createdNotifications()).toHaveLength(0);
  });
});

/*
 * .SPEC.md §2's matrix: publish is Steward-and-Owner-only, same rank as merge
 * (docs/standards/rbac-multi-tenancy.md). The matrix itself is table-tested in
 * src/lib/auth/access.test.ts; this asserts the wiring on this route.
 */
describe("RBAC on POST /api/v1/versions", () => {
  const publish = (role: string): Promise<Response> =>
    Promise.resolve(
      postVersion(
        jsonReq("/api/v1/versions", "POST", { releaseNote: "n" }, asRole(role)),
      ),
    );

  it.each(["owner", "steward", "owner,steward"])("%s may publish", async (role) => {
    expect((await publish(role)).status).toBe(201);
  });

  it.each(["contributor", "reader"])("%s may not publish", async (role) => {
    const body = await expectProblem(
      await publish(role),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.title).toBe("Permission denied");
    expect(body.detail).toContain("graph:publish");
  });
});
