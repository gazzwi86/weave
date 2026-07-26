// @vitest-environment node
import { describe, expect, it } from "vitest";

import { expectProblem, jsonOf, jsonReq } from "@/lib/api/test-utils";
import type { QueryResponse } from "@/lib/schemas/query";

import { POST } from "./route";

const post = (sparql: unknown) => POST(jsonReq("/api/v1/query", "POST", { sparql }));

/*
 * The store these run against is the empty in-process one — no projection from
 * Postgres in a unit test — so the assertions are about the CONTRACT (guards,
 * problem documents, result shape), not about Bellbird's data. The data path is
 * covered by driving the running stack.
 */
describe("POST /api/v1/query", () => {
  it("runs a read-only query and tags the result with its form", async () => {
    const res = await post("ASK { ?s ?p ?o }");
    expect(res.status).toBe(200);
    const body = await jsonOf<QueryResponse>(res);
    expect(body.form).toBe("ASK");
    expect(body.boolean).toBe(false);
    expect(body.truncated).toBe(false);
  });

  it("returns SELECT bindings as JSON, not empty objects", async () => {
    const body = await jsonOf<QueryResponse>(await post("SELECT ?s WHERE { ?s ?p ?o }"));
    expect(body.form).toBe("SELECT");
    expect(body.rows).toEqual([]);
    expect(body.vars).toEqual([]);
  });

  it.each(["INSERT DATA { <a:b> <a:c> <a:d> }", "DROP GRAPH <urn:weave:graph:main>"])(
    "refuses to run %s — the read-only path is the whole point",
    async (update) => {
      const body = await expectProblem(
        await post(update),
        400,
        "https://weave.dev/problems/validation-failed",
      );
      expect(body.detail).toContain("proposal grammar");
    },
  );

  it("returns the parser's own message on a syntax error", async () => {
    // `/` is not legal in a prefixed name's local part — the mistake the old
    // canned examples shipped with.
    const body = await expectProblem(
      await post("PREFIX b: <a:> SELECT ?t WHERE { b:x/y b:r ?t }"),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toMatch(/could not run this query/);
  });

  it("400s on a body that is not a query at all", async () => {
    const empty = await expectProblem(
      await post(""),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(empty.errors?.[0]?.path).toBe("sparql");
    const wrongType = await expectProblem(
      await post(42),
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(wrongType.errors?.[0]?.path).toBe("sparql");
  });
});
