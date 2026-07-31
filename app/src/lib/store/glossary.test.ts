// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { Term } from "../schemas/terms";

const withTransaction = vi.hoisted(() => vi.fn());
const projectWrite = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../db/pool", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../db/pool")>();
  return { ...actual, getPool: () => ({}), withTransaction };
});
vi.mock("../sparql/sync", () => ({ projectWrite }));

const { createTerm, deleteTerm, findTerm, glossarySlice, termTriples, updateTerm } =
  await import("./glossary");

const SKOS = "http://www.w3.org/2004/02/skos/core#";
const B = "https://ont.bellbird.coffee/";

const term = {
  term: "Batch brew",
  definition: "Filter coffee brewed in bulk.",
  aka: ["Filter"],
  broader: "Coffee",
  narrower: ["Cold brew"],
  related: ["86'd"],
  entities: ["cmp-square"],
  status: "unconfirmed" as const,
};

beforeEach(() => {
  projectWrite.mockClear();
});

describe("termTriples", () => {
  it("writes the same SKOS shape the seeder does, at the same slugged IRI", () => {
    const triples = termTriples(term);
    const subjects = new Set(triples.map((t) => t.s.value));
    expect([...subjects]).toEqual([`${B}term/batch-brew`]);
    const by = (p: string): string[] =>
      triples.filter((t) => t.p.value === p).map((t) => t.o.value);
    expect(by(`${SKOS}prefLabel`)).toEqual(["Batch brew"]);
    expect(by(`${SKOS}altLabel`)).toEqual(["Filter"]);
    expect(by(`${SKOS}broader`)).toEqual([`${B}term/coffee`]);
    expect(by(`${SKOS}narrower`)).toEqual([`${B}term/cold-brew`]);
    // punctuation-free, stable slugs: "86'd" -> "86-d"
    expect(by(`${SKOS}related`)).toEqual([`${B}term/86-d`]);
  });

  it("omits broader entirely when there is none — no empty-string fact", () => {
    const triples = termTriples({
      ...term,
      broader: "",
      aka: [],
      narrower: [],
      related: [],
    });
    expect(triples.some((t) => t.p.value === `${SKOS}broader`)).toBe(false);
    expect(triples).toHaveLength(4);
  });
});

type Handler = (params: readonly unknown[]) => { rows: unknown[]; rowCount?: number };

function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return Promise.resolve(handler(params));
    }
    if (sql.includes("INSERT INTO term")) {
      const [kinds, lexicals, datatypeIds, langs] = params as [
        number[],
        string[],
        (string | null)[],
        (string | null)[],
      ];
      return Promise.resolve({
        rows: kinds.map((kind, i) => ({
          id: String(i + 1),
          kind,
          lexical: lexicals[i],
          datatype_id: datatypeIds[i],
          lang: langs[i],
        })),
      });
    }
    return Promise.resolve({ rows: [], rowCount: 0 });
  });
  return { query } as unknown as Executor;
}

describe("glossarySlice", () => {
  it("returns the store's terms + gaps slice verbatim", async () => {
    const slice = { terms: [], gaps: [{ id: "n1", name: "N", kind: "system" }] };
    const x = fakeExecutor([
      ["SELECT jsonb_build_object", () => ({ rows: [{ slice }] })],
    ]);
    await expect(glossarySlice(x)).resolves.toEqual(slice);
  });
});

describe("createTerm", () => {
  const term: Term = {
    term: "Batch brew",
    definition: "Filter coffee brewed in bulk.",
    aka: [],
    broader: "",
    narrower: [],
    related: [],
    entities: [],
    status: "unconfirmed",
  } as unknown as Term;

  it("returns null on a label clash, without projecting a write", async () => {
    const tx = fakeExecutor([["SELECT 1", () => ({ rows: [{}], rowCount: 1 })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    await expect(createTerm(term)).resolves.toBeNull();
    expect(projectWrite).not.toHaveBeenCalled();
  });

  it("writes the term (+ describes links) and projects the write on success", async () => {
    const tx = fakeExecutor([
      ["SELECT 1", () => ({ rows: [], rowCount: 0 })],
      [
        "FROM quad qd",
        () => ({ rows: [{ iri: "https://ont.bellbird.coffee/system/cmp" }] }),
      ],
    ]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    const result = await createTerm({ ...term, entities: ["cmp"] });
    expect(result).toEqual({ ...term, entities: ["cmp"] });
    expect(projectWrite).toHaveBeenCalledTimes(1);
  });
});

describe("findTerm", () => {
  it("returns null when no term has that label", async () => {
    const x = fakeExecutor([["SELECT term FROM terms", () => ({ rows: [] })]]);
    await expect(findTerm("nope", x)).resolves.toBeNull();
  });

  it("returns the term row when found", async () => {
    const x = fakeExecutor([["SELECT term FROM terms", () => ({ rows: [{ term }] })]]);
    await expect(findTerm("Batch brew", x)).resolves.toEqual(term);
  });
});

describe("updateTerm", () => {
  it("returns null when no term named `name` exists, without projecting a write", async () => {
    const tx = fakeExecutor([["SELECT term FROM terms", () => ({ rows: [] })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    await expect(updateTerm("nope", { ...term, definition: "x" })).resolves.toBeNull();
    expect(projectWrite).not.toHaveBeenCalled();
  });

  it("merges the patch over the current term and projects the write on success", async () => {
    const tx = fakeExecutor([
      ["SELECT term FROM terms", () => ({ rows: [{ term }] })],
      ["FROM quad qd", () => ({ rows: [] })],
    ]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    const result = await updateTerm("Batch brew", {
      definition: "Updated definition.",
      aka: [],
      broader: "",
      narrower: [],
      related: [],
      entities: [],
    });
    expect(result).toEqual({
      ...term,
      definition: "Updated definition.",
      aka: [],
      broader: "",
      narrower: [],
      related: [],
      entities: [],
    });
    expect(projectWrite).toHaveBeenCalledTimes(1);
  });
});

describe("deleteTerm", () => {
  it("returns false when no term named `name` exists, without projecting a write", async () => {
    const tx = fakeExecutor([["SELECT term FROM terms", () => ({ rows: [] })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    await expect(deleteTerm("nope")).resolves.toBe(false);
    expect(projectWrite).not.toHaveBeenCalled();
  });

  it("removes the term's triples + describes links and projects the write on success", async () => {
    const tx = fakeExecutor([
      ["SELECT term FROM terms", () => ({ rows: [{ term }] })],
      ["FROM quad qd", () => ({ rows: [] })],
    ]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    await expect(deleteTerm("Batch brew")).resolves.toBe(true);
    expect(projectWrite).toHaveBeenCalledTimes(1);
  });
});
