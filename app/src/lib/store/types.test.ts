// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

const addQuads = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../db/quads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../db/quads")>();
  return { ...actual, addQuads };
});

const projectWrite = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../sparql/sync", () => ({ projectWrite }));

const withTransaction = vi.hoisted(() => vi.fn());
const poolQuery = vi.hoisted(() =>
  vi.fn((): Promise<{ rows: unknown[] }> => Promise.resolve({ rows: [] })),
);
vi.mock("../db/pool", () => ({
  getPool: () => ({ query: poolQuery }),
  withTransaction,
}));

const { createType, extendType, propertyTriples, typeId, typeTriples } =
  await import("./types");

type Handler = (params: readonly unknown[]) => { rowCount: number | null };

function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return Promise.resolve(handler(params));
    }
    return Promise.resolve({ rowCount: 0, rows: [] });
  });
  return { query } as unknown as Executor;
}

const W = "https://weave.io/ontology/";
const B = "https://ont.bellbird.coffee/";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const OWL = "http://www.w3.org/2002/07/owl#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";

describe("typeId", () => {
  it("camelCases a multi-word label", () => {
    expect(typeId("Roastery machine")).toBe("roasteryMachine");
  });

  it("lowercases a single word", () => {
    expect(typeId("Widget")).toBe("widget");
  });
});

describe("typeTriples", () => {
  const input = {
    label: "Roastery machine",
    stratum: "technology" as const,
    solid: "cube" as const,
    description: "A machine in the roastery.",
    properties: [
      { key: "serial", label: "Serial", kind: "text" as const, required: true },
    ],
  };

  it("writes the owl:Class / skos:Concept punning pattern kindTriples uses", () => {
    const id = typeId(input.label);
    const triples = typeTriples(id, input);
    const s = `${W}RoasteryMachine`;
    const by = (subject: string, p: string): string[] =>
      triples
        .filter((t) => t.s.value === subject && t.p.value === p)
        .map((t) => t.o.value);
    expect(by(s, `${RDF}type`)).toEqual([`${OWL}Class`, `${SKOS}Concept`]);
    expect(by(s, `${SKOS}prefLabel`)).toEqual(["Roastery machine"]);
    expect(by(s, `${W}kindId`)).toEqual(["roasteryMachine"]);
    expect(by(s, `${W}stratum`)).toEqual([`${W}TechnologyElement`]);
    expect(by(s, `${W}custom`)).toEqual(["true"]);
  });

  it("includes the property triples for its own custom properties", () => {
    const id = typeId(input.label);
    const triples = typeTriples(id, input);
    expect(
      triples.some(
        (t) => t.s.value === `${B}serial` && t.o.value === `${OWL}DatatypeProperty`,
      ),
    ).toBe(true);
  });
});

describe("propertyTriples", () => {
  it("domains a property on the kind's own IRI", () => {
    const triples = propertyTriples("widget", [
      { key: "sla", label: "SLA", kind: "number", required: false },
    ]);
    const domain = triples.find(
      (t) => t.p.value === "http://www.w3.org/2000/01/rdf-schema#domain",
    );
    expect(domain?.o.value).toBe(`${W}Widget`);
  });

  it("emits one weave:option triple per enum choice", () => {
    const triples = propertyTriples("widget", [
      {
        key: "tier",
        label: "Tier",
        kind: "enum",
        required: false,
        options: ["gold", "silver"],
      },
    ]);
    const options = triples
      .filter((t) => t.p.value === `${W}option`)
      .map((t) => t.o.value);
    expect(options).toEqual(["gold", "silver"]);
  });
});

beforeEach(() => {
  addQuads.mockClear();
  projectWrite.mockClear();
});

const NEW_TYPE = {
  label: "Roastery machine",
  stratum: "technology" as const,
  solid: "cube" as const,
  description: "A machine in the roastery.",
  properties: [],
};

describe("createType", () => {
  it("returns null on a kind-id clash, without writing quads or projecting", async () => {
    const tx = fakeExecutor([["SELECT 1", () => ({ rowCount: 1 })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    await expect(createType(NEW_TYPE)).resolves.toBeNull();
    expect(addQuads).not.toHaveBeenCalled();
    expect(projectWrite).not.toHaveBeenCalled();
  });

  it("writes the type + presentation and projects the write on success", async () => {
    const tx = fakeExecutor([["SELECT 1", () => ({ rowCount: 0 })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    poolQuery.mockResolvedValueOnce({ rows: [{ kind: { label: "Roastery machine" } }] });
    const result = await createType(NEW_TYPE);
    expect(addQuads).toHaveBeenCalledTimes(1);
    expect(projectWrite).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: "roasteryMachine", label: "Roastery machine" });
  });
});

describe("extendType", () => {
  it("returns null when the type id does not exist", async () => {
    const tx = fakeExecutor([["SELECT 1", () => ({ rowCount: 0 })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    await expect(extendType("gone", { properties: [] })).resolves.toBeNull();
    expect(addQuads).not.toHaveBeenCalled();
    expect(projectWrite).not.toHaveBeenCalled();
  });

  it("adds the property triples and projects the write when the type exists", async () => {
    const tx = fakeExecutor([["SELECT 1", () => ({ rowCount: 1 })]]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(tx),
    );
    poolQuery.mockResolvedValueOnce({ rows: [{ kind: { label: "Widget" } }] });
    const result = await extendType("widget", { properties: [] });
    expect(addQuads).toHaveBeenCalledTimes(1);
    expect(projectWrite).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ id: "widget", label: "Widget" });
  });
});
