// @vitest-environment node
import type { PoolClient, QueryResult } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { getPool, type Executor } from "./pool";
import {
  datatypeIris,
  internTerm,
  internTerms,
  keyOf,
  lookupTermIds,
  termTuple,
  toTerm,
  tupleColumns,
  XSD_STRING,
  type Term,
} from "./terms";

const NONE = new Map<string, string>();

describe("termTuple", () => {
  it("flattens iris and bnodes with null datatype/lang", () => {
    expect(termTuple({ kind: "iri", value: "urn:a" }, NONE)).toEqual({
      kind: 0,
      lexical: "urn:a",
      datatypeId: null,
      lang: null,
    });
    expect(termTuple({ kind: "bnode", value: "b0" }, NONE)).toEqual({
      kind: 1,
      lexical: "b0",
      datatypeId: null,
      lang: null,
    });
  });

  it("canonicalises a plain literal and an explicit xsd:string to one row", () => {
    const plain = termTuple({ kind: "literal", value: "x" }, NONE);
    expect(
      termTuple({ kind: "literal", value: "x", datatype: XSD_STRING }, NONE),
    ).toEqual(plain);
    expect(keyOf(plain)).toBe(
      keyOf({ kind: 2, lexical: "x", datatypeId: null, lang: null }),
    );
  });

  it("prefers lang over datatype (rdf:langString) and resolves custom datatypes", () => {
    expect(
      termTuple({ kind: "literal", value: "x", lang: "en", datatype: "urn:d" }, NONE),
    ).toEqual({ kind: 2, lexical: "x", datatypeId: null, lang: "en" });
    expect(
      termTuple(
        { kind: "literal", value: "3", datatype: "urn:d" },
        new Map([["urn:d", "9"]]),
      ),
    ).toEqual({ kind: 2, lexical: "3", datatypeId: "9", lang: null });
  });
});

describe("keyOf", () => {
  it("treats NULL as a value, like the NULLS NOT DISTINCT constraint", () => {
    expect(keyOf({ kind: 2, lexical: "a", datatypeId: null, lang: null })).toBe(
      keyOf({ kind: 2, lexical: "a", datatypeId: null, lang: null }),
    );
    expect(keyOf({ kind: 2, lexical: "a", datatypeId: null, lang: "en" })).not.toBe(
      keyOf({ kind: 2, lexical: "a", datatypeId: null, lang: null }),
    );
  });

  it("does not collide across the field boundary", () => {
    expect(keyOf({ kind: 0, lexical: "a", datatypeId: null, lang: "b" })).not.toBe(
      keyOf({ kind: 0, lexical: "a b", datatypeId: null, lang: null }),
    );
  });
});

describe("datatypeIris", () => {
  it("collects custom datatypes only, deduplicated", () => {
    const terms: Term[] = [
      { kind: "literal", value: "1", datatype: "urn:d" },
      { kind: "literal", value: "2", datatype: "urn:d" },
      { kind: "literal", value: "3", datatype: XSD_STRING },
      { kind: "literal", value: "4", lang: "en" },
      { kind: "iri", value: "urn:a" },
    ];
    expect(datatypeIris(terms)).toEqual(["urn:d"]);
  });
});

describe("tupleColumns", () => {
  it("transposes tuples into four parallel arrays", () => {
    expect(
      tupleColumns([
        { kind: 0, lexical: "a", datatypeId: null, lang: null },
        { kind: 2, lexical: "b", datatypeId: "7", lang: null },
      ]),
    ).toEqual([
      [0, 2],
      ["a", "b"],
      [null, "7"],
      [null, null],
    ]);
  });
});

describe("toTerm", () => {
  it("round-trips every term kind", () => {
    expect(toTerm(0, "urn:a", null, null)).toEqual({ kind: "iri", value: "urn:a" });
    expect(toTerm(1, "b0", null, null)).toEqual({ kind: "bnode", value: "b0" });
    expect(toTerm(2, "x", null, null)).toEqual({ kind: "literal", value: "x" });
    expect(toTerm(2, "x", null, "en")).toEqual({
      kind: "literal",
      value: "x",
      lang: "en",
    });
    expect(toTerm(2, "3", "urn:d", null)).toEqual({
      kind: "literal",
      value: "3",
      datatype: "urn:d",
    });
  });
});

describe("internTerms insert order", () => {
  /*
   * Two transactions that insert overlapping new terms in different orders
   * deadlock on each other's uncommitted unique keys. Inserting in one canonical
   * order (by `keyOf`) gives every writer the same lock order, which is what
   * Postgres needs to avoid the cycle. Observed as "deadlock detected" when the
   * DB-backed suites ran in parallel in CI.
   */
  it("inserts missing terms sorted by key, whatever the input order", async () => {
    const inserted: string[][] = [];
    const x: Executor = {
      query: (sql: string, params?: readonly unknown[]) => {
        const lexicals = (params?.[1] ?? []) as string[];
        if (sql.includes("INSERT INTO term")) {
          inserted.push([...lexicals]);
          const rows = lexicals.map((lexical, i) => ({
            id: String(i + 1),
            kind: 0,
            lexical,
            datatype_id: null,
            lang: null,
          }));
          return Promise.resolve({ rows } as unknown as QueryResult<never>);
        }
        return Promise.resolve({ rows: [] } as unknown as QueryResult<never>);
      },
    };
    const iris = ["urn:c", "urn:a", "urn:b"].map((value): Term => ({
      kind: "iri",
      value,
    }));
    const ids = await internTerms(x, iris);
    expect(inserted).toEqual([["urn:a", "urn:b", "urn:c"]]);
    // Ids still come back in input order.
    expect(ids).toEqual(["3", "1", "2"]);
  });
});

// Integration — skipped (not failed) when there is no database, e.g. in CI.
describe.skipIf(!process.env.DATABASE_URL)("term interning (Postgres)", () => {
  let tx: PoolClient;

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

  it("is get-or-create: the same term interns to the same id", async () => {
    const a = await internTerm(tx, { kind: "iri", value: "urn:weave:test:a" });
    const b = await internTerm(tx, { kind: "iri", value: "urn:weave:test:a" });
    expect(b).toBe(a);
  });

  it("interns a batch in input order, with duplicates collapsed", async () => {
    const terms: Term[] = [
      { kind: "iri", value: "urn:weave:test:x" },
      { kind: "literal", value: "hello" },
      { kind: "iri", value: "urn:weave:test:x" },
      { kind: "bnode", value: "bn1" },
    ];
    const ids = await internTerms(tx, terms);
    expect(ids).toHaveLength(4);
    expect(ids[0]).toBe(ids[2]);
    expect(new Set(ids).size).toBe(3);
  });

  it("distinguishes plain, lang-tagged and typed literals of one lexical form", async () => {
    const [plain, tagged, typed, xsd] = await internTerms(tx, [
      { kind: "literal", value: "42" },
      { kind: "literal", value: "42", lang: "en" },
      {
        kind: "literal",
        value: "42",
        datatype: "http://www.w3.org/2001/XMLSchema#integer",
      },
      { kind: "literal", value: "42", datatype: XSD_STRING },
    ]);
    expect(new Set([plain, tagged, typed]).size).toBe(3);
    // xsd:string canonicalises onto the plain literal.
    expect(xsd).toBe(plain);
  });

  it("stores a typed literal's datatype as a term row", async () => {
    const id = await internTerm(tx, {
      kind: "literal",
      value: "1",
      datatype: "urn:weave:test:dt",
    });
    const { rows } = await tx.query<{ lexical: string }>(
      "SELECT d.lexical FROM term t JOIN term d ON d.id = t.datatype_id WHERE t.id = $1",
      [id],
    );
    expect(rows[0].lexical).toBe("urn:weave:test:dt");
  });

  it("lookupTermIds returns null for unknown terms and does not create them", async () => {
    const known = await internTerm(tx, { kind: "iri", value: "urn:weave:test:known" });
    const ids = await lookupTermIds(tx, [
      { kind: "iri", value: "urn:weave:test:known" },
      { kind: "iri", value: "urn:weave:test:never-seen" },
      { kind: "literal", value: "1", datatype: "urn:weave:test:never-seen-dt" },
    ]);
    expect(ids).toEqual([known, null, null]);
  });

  it("returns [] without touching the database for an empty batch", async () => {
    expect(await internTerms(tx, [])).toEqual([]);
    expect(await lookupTermIds(tx, [])).toEqual([]);
  });
});
