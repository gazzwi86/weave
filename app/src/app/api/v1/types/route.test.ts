// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { ProposalChange } from "@/lib/schemas/proposals";
// Relative, not `@/lib/store`: that alias points HERE at runtime but types as the real
// store, which has no reset — mirrors members/route.test.ts's own escape hatch.
import { resetTypes } from "../../../../../test/store-fixture";

import { POST } from "./route";

beforeEach(() => {
  resetTypes();
});

const draft = {
  label: "Roastery machine",
  stratum: "technology" as const,
  solid: "cube" as const,
  description: "A machine in the roastery.",
  properties: [{ key: "serial", label: "Serial", kind: "text" as const, required: true }],
};

describe("POST /api/v1/types", () => {
  it("stages a custom type as an ADD change, not a live TypeRecord, as a Steward", async () => {
    const res = await POST(jsonReq("/api/v1/types", "POST", draft, asRole("steward")));
    expect(res.status).toBe(201);
    const body = await jsonOf<ProposalChange>(res);
    expect(body).toMatchObject({
      entity: "Roastery machine",
      kind: "Type",
      tag: "ADD",
    });
    expect(body.triples?.some((t) => t.op === "add")).toBe(true);
  });

  it("403s a Contributor — type creation is a shape edit", async () => {
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/types", "POST", draft, asRole("contributor"))),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });

  it("400s on a missing label", async () => {
    const rest: Partial<typeof draft> = { ...draft };
    delete rest.label;
    const body = await expectProblem(
      await POST(jsonReq("/api/v1/types", "POST", rest, asRole("steward"))),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });

  it("409s a name that collides with a built-in type's id", async () => {
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/types",
          "POST",
          { ...draft, label: "Domain" },
          asRole("steward"),
        ),
      ),
      409,
      "https://weave.dev/problems/conflict",
    );
    expect(body.detail).toContain("Domain");
  });

  // Decision 7B changed this: the clash check reads MAIN_GRAPH, and a staged-but-
  // unmerged custom type never touches MAIN_GRAPH — so two POSTs of the same label
  // both stage (store/types.ts's header calls this out as a known, accepted race,
  // same ceiling `createTerm`'s natural-key check already has). The OLD 409-on-
  // repeat test asserted the pre-7B direct-write behaviour and is no longer true.
  it("stages the same custom type twice rather than 409ing (each is its own ADD change, MAIN_GRAPH untouched)", async () => {
    const first = await jsonOf<ProposalChange>(
      await POST(jsonReq("/api/v1/types", "POST", draft, asRole("steward"))),
    );
    const res2 = await POST(jsonReq("/api/v1/types", "POST", draft, asRole("steward")));
    expect(res2.status).toBe(201);
    const second = await jsonOf<ProposalChange>(res2);
    expect(first.tag).toBe("ADD");
    expect(second.tag).toBe("ADD");
  });
});
