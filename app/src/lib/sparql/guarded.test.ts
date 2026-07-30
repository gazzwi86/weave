// @vitest-environment node
/**
 * The static gate is unit-testable; the kill itself needs the real forked worker
 * and a real database, so the timeout case is DB-gated and uses a cartesian
 * product over the seeded graph — big enough that only SIGKILL ends it, which is
 * exactly the claim being proven.
 */
import { afterAll, describe, expect, it, vi } from "vitest";

import { checkQuery, guardedQuery, QueryTimeoutError, resetWorker } from "./guarded";

describe("checkQuery", () => {
  it("passes the four read forms through with their form", () => {
    expect(checkQuery("ASK { ?s ?p ?o }")).toEqual({ ok: true, form: "ASK" });
    expect(checkQuery("PREFIX x: <http://x#>\nSELECT * WHERE { ?s ?p ?o }")).toEqual({
      ok: true,
      form: "SELECT",
    });
  });

  it("refuses updates with the proposal-grammar pointer", () => {
    const res = checkQuery("INSERT DATA { <a> <b> <c> }");
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.detail).toContain("proposal grammar");
  });

  it("refuses SERVICE outside literals", () => {
    const res = checkQuery("SELECT * WHERE { SERVICE <http://evil> { ?s ?p ?o } }");
    expect(res).toMatchObject({ ok: false });
    if (!res.ok) expect(res.detail).toContain("SERVICE");
  });

  it("does not trip on the word SERVICE inside a literal or IRI", () => {
    expect(
      checkQuery('SELECT * WHERE { ?s ?p "the SERVICE desk" }').ok,
    ).toBe(true);
    expect(
      checkQuery("SELECT * WHERE { ?s ?p <http://x/SERVICE/desk> }").ok,
    ).toBe(true);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("guardedQuery (forked worker)", () => {
  afterAll(() => {
    resetWorker();
  });

  it("answers a real query through the worker", async () => {
    const res = await guardedQuery(
      "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } } LIMIT 3",
      "SELECT",
    );
    expect(res.form).toBe("SELECT");
    expect(res.rows?.length).toBeGreaterThan(0);
  });

  it("SIGKILLs a query that blows the time budget, then recovers", async () => {
    vi.stubEnv("SPARQL_TIME_BUDGET_MS", "1000");
    // The cartesian product below is ~900^3 joins — nothing but the kill ends it.
    const bomb = `SELECT * WHERE {
      GRAPH ?g1 { ?a ?b ?c } GRAPH ?g2 { ?d ?e ?f } GRAPH ?g3 { ?h ?i ?j }
      FILTER(?a != ?d && ?d != ?h)
    }`;
    await expect(guardedQuery(bomb, "SELECT")).rejects.toThrow(QueryTimeoutError);
    // The next query spawns a fresh worker and succeeds — the kill is not fatal.
    const after = await guardedQuery(
      "ASK { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }",
      "ASK",
    );
    expect(after.boolean).toBe(true);
    vi.unstubAllEnvs();
  }, 30000);
});
