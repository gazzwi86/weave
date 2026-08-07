// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { NewRule, Rule } from "@/lib/schemas/governance";
// Relative, not `@/lib/store`: that alias points HERE at runtime but types as the
// real store, which has no reset — mirrors types/route.test.ts's own escape hatch.
import { resetGovernance } from "../../../../../../test/store-fixture";

import { POST } from "./route";

beforeEach(() => {
  resetGovernance();
});

const draft: NewRule = {
  id: "FieldOwnerShape",
  targetKindId: "field",
  targetLabel: "Field",
  path: "owner",
  constraintType: "required",
  severity: "Violation",
  message: "Every field must name an owner.",
};

const post = (body: unknown, role = "steward") =>
  POST(jsonReq("/api/v1/governance/rule", "POST", body, asRole(role)));

describe("POST /api/v1/governance/rule", () => {
  it("commits a new rule as a Steward", async () => {
    const res = await post(draft);
    expect(res.status).toBe(201);
    const body = await jsonOf<Rule>(res);
    expect(body).toMatchObject({
      id: "FieldOwnerShape",
      targetKind: "field",
      targetLabel: "Field",
      path: "owner",
      severity: "violation",
      constraint: "sh:path bellbird:owner · sh:minCount 1",
      message: "Every field must name an owner.",
      targets: 0,
      fails: [],
    });
  });

  it("overwrites an existing shape in place (edit == commit with the same id)", async () => {
    await post(draft);
    const res = await post({ ...draft, message: "Every field needs a named owner." });
    expect(res.status).toBe(201);
    const body = await jsonOf<Rule>(res);
    expect(body.message).toBe("Every field needs a named owner.");
  });

  it("403s a Contributor — committing a shape is Steward-and-up", async () => {
    const body = await expectProblem(
      await post(draft, "contributor"),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("governance:shape");
  });

  it("400s a missing message", async () => {
    const rest: Partial<NewRule> = { ...draft };
    delete rest.message;
    const body = await expectProblem(
      await post(rest),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });

  it("commits a non-'required' constraint type — T12 closed the gap, the engine executes every type the drawer offers", async () => {
    const res = await post({ ...draft, constraintType: "datatype" });
    expect(res.status).toBe(201);
    const body = await jsonOf<Rule>(res);
    expect(body.constraint).toBe("sh:path bellbird:owner · sh:datatype xsd:string");
  });

  // `sparql` used to reach `constraintClause` and throw there, naming its
  // missing component. It is no longer a constraint type at all: the drawer may
  // only offer what the engine runs, so the schema refuses the word before any
  // SHACL is rendered. A caller sending it looks like a caller sending nonsense,
  // which is what it now is.
  it("400s an unknown constraint type at the schema, sh:sparql included", async () => {
    const body = await expectProblem(
      await post({ ...draft, constraintType: "sparql" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("did not validate");
  });

  it("400s sh:Info — shacl_shape has no lane to persist it", async () => {
    const body = await expectProblem(
      await post({ ...draft, severity: "Info" }),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("Info");
  });
});
