// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it, vi } from "vitest";

import { getPool } from "../db/pool";
import { addQuads, type Triple } from "../db/quads";
import type { Term } from "../db/terms";
import { PROV, PROV_GRAPH } from "../store/provenance";
import { dropStore, getStore, query } from "./store";
import { bootState, projectBoot, projectWrite } from "./sync";

/**
 * THE WRITE PATH into the SPARQL cache. `projection.test.ts` covers `projection.ts` —
 * the rules `tick`/`bootstrap` apply — but nothing covered the module every caller
 * actually goes through, which is where a silent failure means SPARQL answers diverge
 * from Postgres (docs/risks.md item 3; the class of bug that shipped twice).
 *
 * Two halves, deliberately gated the opposite way round:
 *  - "degrades" runs with NO database, because degrading rather than throwing is what
 *    `swallow` exists for and that is the branch the default `env -u DATABASE_URL`
 *    developer command can actually reach.
 *  - "(Postgres)" needs a real database, in the style of the other DB-gated suites: it
 *    is the only way to prove a committed quad becomes visible to SPARQL.
 *
 * The store here is the process-global one (`getStore()`), not a fresh `new Store()` the
 * way projection.test.ts can afford — `sync.ts` reaches for the global by design, so
 * isolation is by graph IRI instead.
 */
describe.skipIf(process.env.DATABASE_URL)(
  "projection write path degrades (no database)",
  () => {
    it("projectWrite warns and resolves when the pool refuses", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      // No rejection: a failed projection must cost freshness, never the write that
      // triggered it — that write has already committed by the time this is called.
      await expect(projectWrite()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        "[sparql] projection step failed, answers may be stale:",
        "tick",
        expect.anything(),
      );
      warn.mockRestore();
    });

    it("projectBoot gives up rather than blocking the server, and says so", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      await expect(projectBoot()).resolves.toBeUndefined();
      // Both steps failed, and each is reported separately: a ledger that cannot be
      // projected is a different diagnosis from a store that cannot be loaded.
      expect(warn.mock.calls.map((c) => String(c[1]))).toEqual([
        "provenance projection",
        "bootstrap",
      ]);
      // "failed", not "loading": the difference is whether it will resolve itself.
      expect(bootState()).toBe("failed");
      warn.mockRestore();
    });
  },
);

describe.skipIf(!process.env.DATABASE_URL)("projection write path (Postgres)", () => {
  const PREFIX = "urn:weave:test:sync:";
  const GRAPH = `${PREFIX}${randomUUID()}`;
  const iri = (v: string): Term => ({ kind: "iri", value: v });
  const triple = (s: string, p: string, o: Term): Triple => ({ s: iri(s), p: iri(p), o });
  const ask = (pattern: string, graph = GRAPH): boolean =>
    query(`ASK { GRAPH <${graph}> { ${pattern} } }`, getStore()) === true;

  afterAll(async () => {
    const pool = getPool();
    // Scoped to this file's own prefix. `urn:weave:graph:prov` is deliberately NOT
    // touched: projectLedger backfills real seeded provenance there and the app reads it.
    const g = `(SELECT id FROM term WHERE kind = 0 AND lexical LIKE $1)`;
    await pool.query(`DELETE FROM change_log WHERE g IN ${g}`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM quad WHERE g IN ${g}`, [`${PREFIX}%`]);
    await pool.end();
  });

  it("projectWrite makes a committed quad visible to SPARQL", async () => {
    await addQuads(getPool(), GRAPH, [triple("urn:sw1", "urn:pw1", iri("urn:ow1"))]);
    expect(ask("<urn:sw1> <urn:pw1> <urn:ow1>")).toBe(false); // not projected yet

    // A projector polls: the settled rule can legitimately need another pass while an
    // unrelated transaction is open, so converge rather than assert on one call.
    await vi.waitFor(
      async () => {
        await projectWrite();
        expect(ask("<urn:sw1> <urn:pw1> <urn:ow1>")).toBe(true);
      },
      { timeout: 10_000, interval: 50 },
    );
  });

  it("projectBoot cold-loads a dropped store and reports ready", async () => {
    await addQuads(getPool(), GRAPH, [triple("urn:sw2", "urn:pw2", iri("urn:ow2"))]);
    // The "a corrupted cache can always be thrown away" path, which is also what a
    // fresh process sees: an empty store, so projectBoot's cold load is a full load.
    dropStore();
    expect(ask("<urn:sw2> <urn:pw2> <urn:ow2>")).toBe(false);

    await projectBoot();
    // `Promise.race` against the 10s boot budget means projectBoot may return while the
    // load is still running — asserting immediately would be a flake, not a test.
    await vi.waitFor(() => {
      expect(bootState()).toBe("ready");
    }, 10_000);
    expect(ask("<urn:sw2> <urn:pw2> <urn:ow2>")).toBe(true);
  });

  it("projectBoot projects the whole ledger into the prov graph first", async () => {
    // projectLedger runs BEFORE the cold load so one pass picks the PROV-O twin up.
    // Every provenance row must therefore be a prov:Activity in SPARQL — an off-by-one
    // here is the ledger/graph divergence the projection exists to prevent.
    const { rows } = await getPool().query<{ n: string }>(
      `SELECT count(*)::text AS n FROM provenance`,
    );
    const activities = query(
      `SELECT (COUNT(DISTINCT ?a) AS ?n) WHERE {
         GRAPH <${PROV_GRAPH}> { ?a a <${PROV}Activity> } }`,
      getStore(),
    ) as Map<string, { value: string }>[];
    expect(Number(rows[0].n)).toBeGreaterThan(0);
    expect(activities[0].get("n")?.value).toBe(rows[0].n);
  });
});
