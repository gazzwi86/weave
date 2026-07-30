// @vitest-environment node
import { randomUUID } from "node:crypto";

import { Store } from "oxigraph";
import type { Quad } from "oxigraph";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { getPool } from "../db/pool";
import { addQuads, removeQuads, type Triple } from "../db/quads";
import type { Term } from "../db/terms";
import {
  appliedVersion,
  bootstrap,
  settledBatch,
  tick,
  type TickResult,
} from "./projection";
import { query } from "./store";

describe("settledBatch", () => {
  const row = (
    version: string,
    settled: boolean,
  ): { version: string; settled: boolean } => ({
    version,
    settled,
  });

  it("takes the whole batch when every row has settled", () => {
    expect(settledBatch("4", [row("5", true), row("6", true)])).toEqual({
      apply: [row("5", true), row("6", true)],
      watermark: "6",
    });
  });

  it("steps over a burned version — a hole below settled rows is never filled", () => {
    // 6 was burned by a rolled-back transaction: it is simply absent, and a
    // contiguous-prefix rule would stall here forever.
    expect(settledBatch("4", [row("5", true), row("7", true)]).watermark).toBe("7");
  });

  it("stops at the first unsettled row rather than filtering it out", () => {
    // 7 must wait for 6: applying it now could reorder an add against its delete.
    const { apply, watermark } = settledBatch("4", [
      row("5", true),
      row("6", false),
      row("7", true),
    ]);
    expect(apply).toEqual([row("5", true)]);
    expect(watermark).toBe("5");
  });

  it("holds the watermark when the very first pending row is still in flight", () => {
    expect(settledBatch("4", [row("5", false)])).toEqual({ apply: [], watermark: "4" });
  });

  it("holds the watermark when nothing is pending", () => {
    expect(settledBatch("9", [])).toEqual({ apply: [], watermark: "9" });
  });
});

// Integration — skipped (not failed) when there is no database, e.g. in CI.
describe.skipIf(!process.env.DATABASE_URL)("projection (Postgres)", () => {
  // Committed writes throughout, not a rolled-back transaction: the watermark rule
  // deliberately ignores rows whose inserting transaction is still open, so a test that
  // never commits would project nothing and every assertion would pass vacuously.
  //
  // One graph PER TEST. The watermark is per-store now, so a fresh `new Store()` starts
  // at 0 and replays the whole log — which is correct, and means a test that asserts
  // "this graph is empty" has to own a graph no other test wrote to.
  const PREFIX = "urn:weave:test:sparql:";
  let GRAPH = PREFIX;
  beforeEach(() => {
    GRAPH = `${PREFIX}${randomUUID()}`;
  });

  const iri = (v: string): Term => ({ kind: "iri", value: v });
  const triple = (s: string, p: string, o: Term): Triple => ({ s: iri(s), p: iri(p), o });

  const ask = (pattern: string, store: Store): boolean =>
    query(`ASK { GRAPH <${GRAPH}> { ${pattern} } }`, store) === true;

  const watermark = (store: Store): bigint => BigInt(appliedVersion(store));

  // A projector polls; the settled rule can legitimately need another pass while some
  // unrelated transaction is still open, so converge rather than assert on one tick.
  const tickUntil = (store: Store, ready: () => boolean): Promise<TickResult> =>
    vi.waitFor(
      async () => {
        const result = await tick(getPool(), store);
        if (!ready()) throw new Error("not projected yet");
        return result;
      },
      { timeout: 10_000, interval: 50 },
    );

  afterAll(async () => {
    const pool = getPool();
    const g = `(SELECT id FROM term WHERE kind = 0 AND lexical LIKE $1)`;
    await pool.query(`DELETE FROM change_log WHERE g IN ${g}`, [`${PREFIX}%`]);
    await pool.query(`DELETE FROM quad WHERE g IN ${g}`, [`${PREFIX}%`]);
    await pool.end();
  });

  it("makes a committed quad visible to SPARQL and advances the watermark", async () => {
    await addQuads(getPool(), GRAPH, [triple("urn:s1", "urn:p1", iri("urn:o1"))]);

    const store = new Store();
    expect(watermark(store)).toBe(0n); // never projected into
    const result = await tickUntil(store, () => ask("<urn:s1> <urn:p1> <urn:o1>", store));
    expect(watermark(store)).toBe(BigInt(result.watermark));

    // A second tick is a no-op: nothing left above the watermark.
    const again = await tick(getPool(), store);
    expect(again).toEqual({ applied: 0, watermark: result.watermark });
  });

  // THE multi-process regression. Two stores stand in for two app containers: with a
  // shared watermark row, A's tick advanced it past a change B never applied, and B
  // served that gap as a 200 OK for the rest of its life.
  it("never lets one store's progress skip work another store has not done", async () => {
    const a = new Store();
    const b = new Store();
    await bootstrap(getPool(), a);
    await bootstrap(getPool(), b);

    await addQuads(getPool(), GRAPH, [triple("urn:s8", "urn:p8", iri("urn:o8"))]);
    await tickUntil(a, () => ask("<urn:s8> <urn:p8> <urn:o8>", a));
    expect(ask("<urn:s8> <urn:p8> <urn:o8>", b)).toBe(false); // b has not ticked yet

    await tickUntil(b, () => ask("<urn:s8> <urn:p8> <urn:o8>", b));
  });

  it("steps over a version burned by a rolled-back transaction", async () => {
    // nextval outside any insert is exactly what a rollback leaves behind: a version
    // handed out for a row that will never exist.
    const { rows } = await getPool().query<{ v: string }>(
      `SELECT nextval(pg_get_serial_sequence('change_log', 'version'))::text AS v`,
    );
    const burned = BigInt(rows[0].v);
    await addQuads(getPool(), GRAPH, [triple("urn:s2", "urn:p2", iri("urn:o2"))]);

    const store = new Store();
    const result = await tickUntil(store, () => ask("<urn:s2> <urn:p2> <urn:o2>", store));
    expect(BigInt(result.watermark)).toBeGreaterThan(burned);
  });

  it("holds back a version that may still be in flight, then releases it", async () => {
    // The other half of the rule, and the only test that sees `settled = false`: with
    // an older transaction still open, snapshot xmin sits at or below its xid, so a row
    // committed after it is NOT yet safe to step over. Deterministic — no polling —
    // because the holder's xid is always lower than the committing writer's.
    // Cold FIRST, so the store's watermark is the frontier and the tick below is the
    // single held-back row rather than a replay of the whole log.
    const store = new Store();
    await bootstrap(getPool(), store);

    const holder = await getPool().connect();
    try {
      await holder.query("BEGIN");
      // A read-only transaction has no xid and does not hold snapshot xmin down; without
      // this the test would silently prove nothing.
      await holder.query("SELECT pg_current_xact_id()");
      await addQuads(getPool(), GRAPH, [triple("urn:s7", "urn:p7", iri("urn:o7"))]);

      const held = await tick(getPool(), store);
      expect(ask("<urn:s7> <urn:p7> <urn:o7>", store)).toBe(false);
      expect(held.applied).toBe(0);
    } finally {
      // In a `finally`: a failed assertion above used to leave this transaction open,
      // which pins snapshot xmin and makes every LATER test in the file time out.
      await holder.query("ROLLBACK");
      holder.release();
    }
    await tickUntil(store, () => ask("<urn:s7> <urn:p7> <urn:o7>", store));
  });

  it("projects a delete, and re-applying it is harmless", async () => {
    const t = triple("urn:s3", "urn:p3", iri("urn:o3"));
    await addQuads(getPool(), GRAPH, [t]);
    const store = new Store();
    await tickUntil(store, () => ask("<urn:s3> <urn:p3> <urn:o3>", store));

    await removeQuads(getPool(), GRAPH, [t]);
    await tickUntil(store, () => !ask("<urn:s3> <urn:p3> <urn:o3>", store));
    expect(ask("?s ?p ?o", store)).toBe(false);
  });

  it("carries datatype and language through the projection", async () => {
    await addQuads(getPool(), GRAPH, [
      triple("urn:s4", "urn:p4", { kind: "literal", value: "hi", lang: "en" }),
      triple("urn:s4", "urn:p5", { kind: "literal", value: "3", datatype: "urn:int" }),
    ]);
    const store = new Store();
    await tickUntil(store, () => ask(`<urn:s4> <urn:p5> "3"^^<urn:int>`, store));
    expect(ask(`<urn:s4> <urn:p4> "hi"@en`, store)).toBe(true);

    // CONSTRUCT over the same projected data, so all four read forms are exercised.
    const built = query(
      `CONSTRUCT { ?s ?p ?o } WHERE { GRAPH <${GRAPH}> { ?s <urn:p4> ?o BIND(<urn:p4> AS ?p) } }`,
      store,
    ) as Quad[];
    expect(built.map((q) => q.object.value)).toEqual(["hi"]);
    expect(query(`DESCRIBE <urn:s4>`, store)).toEqual([]);
  });

  it("cold-starts an empty store with a full load, and warm-restarts with a tick", async () => {
    await addQuads(getPool(), GRAPH, [triple("urn:s5", "urn:p5", iri("urn:o5"))]);
    const store = new Store();
    // Cold: the store is empty, so the state comes from `quad`, not from replaying
    // all of history — and the quad is there whatever the watermark already said.
    const cold = await bootstrap(getPool(), store);
    expect(cold.applied).toBeGreaterThan(0);
    expect(ask("<urn:s5> <urn:p5> <urn:o5>", store)).toBe(true);

    await addQuads(getPool(), GRAPH, [triple("urn:s6", "urn:p6", iri("urn:o6"))]);
    // Warm: non-empty store, so bootstrap is just the pending tail.
    await vi.waitFor(
      async () => {
        await bootstrap(getPool(), store);
        expect(ask("<urn:s6> <urn:p6> <urn:o6>", store)).toBe(true);
      },
      { timeout: 10_000, interval: 50 },
    );
  });
});
