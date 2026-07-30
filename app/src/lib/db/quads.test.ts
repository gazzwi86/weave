// @vitest-environment node
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { getPool } from "./pool";
import {
  addQuads,
  matchQuads,
  quadColumns,
  quadWhere,
  removeQuads,
  rowToQuad,
  type Triple,
} from "./quads";
import type { Term } from "./terms";

describe("quadColumns", () => {
  it("interleaves flat triple ids into four parallel arrays", () => {
    expect(quadColumns("9", ["1", "2", "3", "4", "5", "6"])).toEqual([
      ["9", "9"],
      ["1", "4"],
      ["2", "5"],
      ["3", "6"],
    ]);
    expect(quadColumns("9", [])).toEqual([[], [], [], []]);
  });
});

describe("quadWhere", () => {
  it("emits one equality per bound position and nothing for wildcards", () => {
    expect(quadWhere(["7", undefined, "8", undefined])).toEqual({
      sql: "WHERE q.g = $1 AND q.p = $2",
      params: ["7", "8"],
    });
  });

  it("emits no WHERE at all for a fully open pattern", () => {
    expect(quadWhere([undefined, undefined, undefined, undefined])).toEqual({
      sql: "",
      params: [],
    });
  });

  it("numbers placeholders from 1 in clause order", () => {
    expect(quadWhere([undefined, undefined, undefined, "3"]).sql).toBe("WHERE q.o = $1");
  });
});

describe("rowToQuad", () => {
  it("resolves each position, carrying datatype and lang on the object only", () => {
    expect(
      rowToQuad({
        g_kind: 0,
        g_lexical: "urn:g",
        s_kind: 0,
        s_lexical: "urn:s",
        p_kind: 0,
        p_lexical: "urn:p",
        o_kind: 2,
        o_lexical: "3",
        o_datatype: "urn:d",
        o_lang: null,
      }),
    ).toEqual({
      g: { kind: "iri", value: "urn:g" },
      s: { kind: "iri", value: "urn:s" },
      p: { kind: "iri", value: "urn:p" },
      o: { kind: "literal", value: "3", datatype: "urn:d" },
    });
  });
});

// Integration — skipped (not failed) when there is no database, e.g. in CI.
describe.skipIf(!process.env.DATABASE_URL)("quads (Postgres)", () => {
  let tx: PoolClient;
  const GRAPH = "urn:weave:test:graph";
  const iri = (v: string): Term => ({ kind: "iri", value: v });
  const triple = (s: string, p: string, o: Term): Triple => ({ s: iri(s), p: iri(p), o });
  const page = { limit: 50, offset: 0 };

  const changeLogFor = async (op: number): Promise<{ s: string; o: string }[]> => {
    const { rows } = await tx.query<{ s: string; o: string }>(
      `SELECT st.lexical AS s, ot.lexical AS o
       FROM change_log c
       JOIN term gt ON gt.id = c.g
       JOIN term st ON st.id = c.s
       JOIN term ot ON ot.id = c.o
       WHERE gt.lexical = $1 AND c.op = $2
       ORDER BY c.version`,
      [GRAPH, op],
    );
    return rows;
  };

  beforeEach(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
  });
  afterEach(async () => {
    await tx.query("ROLLBACK");
    tx.release();
  });
  afterAll(async () => {
    await getPool().end();
  });

  it("appends a change_log row in the same transaction as the quad", async () => {
    const added = await addQuads(tx, GRAPH, [
      triple("urn:s1", "urn:p1", { kind: "literal", value: "v1" }),
    ]);
    expect(added).toBe(1);
    expect(await changeLogFor(0)).toEqual([{ s: "urn:s1", o: "v1" }]);
  });

  it("logs nothing when re-adding a quad that already exists", async () => {
    const t = triple("urn:s1", "urn:p1", iri("urn:o1"));
    await addQuads(tx, GRAPH, [t]);
    expect(await addQuads(tx, GRAPH, [t])).toBe(0);
    expect(await changeLogFor(0)).toHaveLength(1);
  });

  it("logs a delete with op = 1 and removes the quad", async () => {
    const t = triple("urn:s1", "urn:p1", iri("urn:o1"));
    await addQuads(tx, GRAPH, [t]);
    expect(await removeQuads(tx, GRAPH, [t])).toBe(1);
    expect(await changeLogFor(1)).toEqual([{ s: "urn:s1", o: "urn:o1" }]);
    const found = await matchQuads(tx, { g: iri(GRAPH) }, page);
    expect(found.rows).toEqual([]);
  });

  it("logs nothing when deleting a quad that is not there", async () => {
    expect(
      await removeQuads(tx, GRAPH, [triple("urn:s9", "urn:p9", iri("urn:o9"))]),
    ).toBe(0);
    expect(await changeLogFor(1)).toEqual([]);
  });

  it("is a no-op for an empty batch", async () => {
    expect(await addQuads(tx, GRAPH, [])).toBe(0);
    expect(await removeQuads(tx, GRAPH, [])).toBe(0);
  });

  it("matches on any combination of bound positions, resolving terms", async () => {
    await addQuads(tx, GRAPH, [
      triple("urn:s1", "urn:p1", iri("urn:o1")),
      triple("urn:s1", "urn:p2", { kind: "literal", value: "hi", lang: "en" }),
      triple("urn:s2", "urn:p1", iri("urn:o1")),
    ]);
    expect((await matchQuads(tx, { g: iri(GRAPH) }, page)).total).toBe(3);
    expect((await matchQuads(tx, { g: iri(GRAPH), s: iri("urn:s1") }, page)).total).toBe(
      2,
    );
    expect(
      (await matchQuads(tx, { g: iri(GRAPH), p: iri("urn:p1"), o: iri("urn:o1") }, page))
        .total,
    ).toBe(2);

    const byObject = await matchQuads(tx, { o: iri("urn:o1"), s: iri("urn:s2") }, page);
    expect(byObject.rows).toEqual([
      {
        g: iri(GRAPH),
        s: iri("urn:s2"),
        p: iri("urn:p1"),
        o: iri("urn:o1"),
      },
    ]);

    const lit = await matchQuads(tx, { g: iri(GRAPH), p: iri("urn:p2") }, page);
    expect(lit.rows[0].o).toEqual({ kind: "literal", value: "hi", lang: "en" });
  });

  it("returns nothing for a pattern term that is not in the dictionary", async () => {
    const r = await matchQuads(tx, { s: iri("urn:weave:test:absent") }, page);
    expect(r).toEqual({ rows: [], total: 0 });
  });

  it("returns the FULL total alongside a single page, from one scan", async () => {
    await addQuads(
      tx,
      GRAPH,
      Array.from({ length: 5 }, (_, i) =>
        triple(`urn:s${String(i)}`, "urn:p", iri("urn:o")),
      ),
    );
    const first = await matchQuads(tx, { g: iri(GRAPH) }, { limit: 2, offset: 0 });
    expect(first.rows).toHaveLength(2);
    expect(first.total).toBe(5);

    // Total order on the PK: paging the whole set neither overlaps nor skips.
    const all = [...first.rows];
    for (const offset of [2, 4]) {
      const nextPage = await matchQuads(tx, { g: iri(GRAPH) }, { limit: 2, offset });
      expect(nextPage.total).toBe(5);
      all.push(...nextPage.rows);
    }
    expect(new Set(all.map((q) => q.s.value)).size).toBe(5);
  });

  it("matches a fully open pattern, run straight off the Pool", async () => {
    const r = await matchQuads(getPool(), {}, { limit: 1, offset: 0 });
    expect(r.total).toBeGreaterThanOrEqual(0);
    expect(r.rows.length).toBeLessThanOrEqual(1);
  });
});
