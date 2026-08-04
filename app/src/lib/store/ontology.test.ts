// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { ProjectedQuadRow } from "../sparql/terms";

import {
  ontologySlice,
  ontologySummary,
  PROMPT_PREFIXES,
  vocabResolution,
  vocabularyAxioms,
} from "./ontology";

/** A fake executor: kinds query answers first, connectors second. */
function fakeExecutor(
  kinds: unknown[],
  connectors: unknown[],
  properties: unknown[] = [],
  entityKinds: unknown[] = [],
): Executor {
  return {
    query: (sql: string) => {
      if (sql.includes("connectorId")) return Promise.resolve({ rows: connectors });
      if (sql.includes("propertyKind")) return Promise.resolve({ rows: properties });
      if (sql.includes('"kindIri"')) return Promise.resolve({ rows: entityKinds });
      return Promise.resolve({ rows: kinds });
    },
  } as unknown as Executor;
}

describe("ontologySummary", () => {
  it("renders kinds and connectors as prompt lines with domain → range", async () => {
    const x = fakeExecutor(
      [{ iri: "w:Actor", label: "Actor", note: "A person or team." }],
      [
        {
          iri: "b:serving",
          label: "Serving",
          note: "Provides a service.",
          domain: "Component",
          range: "Task",
        },
      ],
    );
    const text = await ontologySummary(x);
    expect(text).toContain('- <w:Actor> "Actor" — A person or team.');
    expect(text).toContain(
      '- <b:serving> "Serving" [Component → Task] — Provides a service.',
    );
  });

  it("copes with missing labels, notes and domain/range", async () => {
    const x = fakeExecutor(
      [{ iri: "w:X", label: null, note: null }],
      [{ iri: "b:y", label: "y", note: null, domain: null, range: "Task" }],
    );
    const text = await ontologySummary(x);
    expect(text).toContain('- <w:X> "w:X"');
    expect(text).toContain('- <b:y> "y" [? → Task]');
  });

  it("is pure PREFIX declarations — the ask route injects this verbatim into a query", () => {
    for (const line of PROMPT_PREFIXES.split("\n")) {
      expect(line).toMatch(/^PREFIX /);
    }
  });

  it("renders datatype properties with their enum options as a third section", async () => {
    const x = fakeExecutor(
      [{ iri: "w:Field", label: "Field", note: null }],
      [],
      [
        {
          iri: "b:classification",
          label: "classification",
          domain: "Field",
          options: "confidential | internal | public | restricted",
        },
      ],
    );
    const text = await ontologySummary(x);
    expect(text).toContain(
      "Datatype properties (literal values on instances) [on kind]:",
    );
    expect(text).toContain(
      '- <b:classification> "classification" on Field: one of confidential | internal | public | restricted',
    );
  });
});

describe("ontologySlice", () => {
  const kinds = [
    { iri: "w:Field", label: "Field", note: null },
    { iri: "w:Roastery", label: "Roastery", note: null },
  ];
  const connectors = [
    {
      iri: "b:serving",
      label: "Serving",
      note: null,
      domain: "Field",
      range: "Roastery",
    },
    { iri: "b:owns", label: "Owns", note: null, domain: "Roastery", range: "Roastery" },
  ];
  const properties = [
    { iri: "b:classification", label: "classification", domain: "Field", options: null },
    { iri: "b:capacity", label: "capacity", domain: "Roastery", options: null },
  ];

  it("slices to kinds, connectors and properties within two hops of the seeds", async () => {
    const x = fakeExecutor(kinds, connectors, properties, []);
    const text = await ontologySlice(["Field"], x);
    expect(text).toContain('"Field"');
    expect(text).not.toContain('"Roastery"');
    // hop 2: a connector touching the hop-1 kind survives even though its
    // OTHER end (Roastery) is not itself a seed match.
    expect(text).toContain('"Serving"');
    expect(text).not.toContain('"Owns"');
    expect(text).toContain('"classification"');
    expect(text).not.toContain('"capacity"');
  });

  it("falls back to the full summary when seeds are empty", async () => {
    const x = fakeExecutor(kinds, connectors, properties, []);
    const full = await ontologySummary(x);
    const sliced = await ontologySlice([], x);
    expect(sliced).toBe(full);
  });
});

/**
 * `vocabularyAxioms`/`vocabResolution` (Phase 3b task 3,
 * axioms-and-reasoner.md §19.6). `loadGraph` runs its one real query
 * (matching on "FROM quad c") against a fake Executor; everything after is
 * oxigraph SPARQL over an in-memory store, no DB needed — the "contract
 * test" the task names.
 */
const B = "https://ont.bellbird.coffee/";
const W = "https://weave.io/ontology/";
const OWL = "http://www.w3.org/2002/07/owl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const MAIN = "urn:weave:graph:main";

function iriRow(s: string, p: string, o: string): ProjectedQuadRow {
  return {
    g_kind: 0,
    g_lexical: MAIN,
    s_kind: 0,
    s_lexical: s,
    p_lexical: p,
    o_kind: 0,
    o_lexical: o,
    o_datatype: null,
    o_lang: null,
  };
}

function labelRow(s: string, label: string): ProjectedQuadRow {
  return {
    g_kind: 0,
    g_lexical: MAIN,
    s_kind: 0,
    s_lexical: s,
    p_lexical: `${RDFS}label`,
    o_kind: 2,
    o_lexical: label,
    o_datatype: null,
    o_lang: null,
  };
}

const ROASTERY = `${B}Roastery`;
const CAFE = `${B}Cafe`;
const RIVERSIDE = `${B}Roastery/riverside`;

const VOCAB_ROWS: ProjectedQuadRow[] = [
  iriRow(ROASTERY, `${OWL}disjointWith`, CAFE),
  labelRow(ROASTERY, "Roastery"),
  labelRow(CAFE, "Cafe"),
  iriRow(RIVERSIDE, `${RDF}type`, ROASTERY),
  // weave:kindId is a literal marker, not an IRI object.
  { ...labelRow(ROASTERY, "roastery"), p_lexical: `${W}kindId` },
  { ...labelRow(CAFE, "cafe"), p_lexical: `${W}kindId` },
  labelRow(RIVERSIDE, "Riverside Roastery"),
];

// vocabResolution also calls the existing `ontologyVocabulary` (raw-SQL
// PIVOT, not oxigraph) for its type/property tiers — the fake answers both
// query shapes: `FROM quad c` (loadGraph, for entities) and the PIVOT's
// `kindId` marker (for types).
function fakeGraphExecutor(rows: ProjectedQuadRow[]): Executor {
  const query = vi.fn((sql: string) => {
    if (sql.includes("FROM quad c"))
      return Promise.resolve({ rows, rowCount: rows.length });
    if (sql.includes("kindId")) {
      return Promise.resolve({
        rows: [
          { iri: ROASTERY, label: "Roastery", note: null },
          { iri: CAFE, label: "Cafe", note: null },
        ],
      });
    }
    return Promise.resolve({ rows: [], rowCount: 0 });
  });
  return { query } as unknown as Executor;
}

describe("vocabularyAxioms", () => {
  it("counts what each vocabulary axiom catches on the seeded graph", async () => {
    const axioms = await vocabularyAxioms(fakeGraphExecutor(VOCAB_ROWS));
    const disjoint = axioms.find((a) => a.type === "disjointWith");
    expect(disjoint).toBeDefined();
    expect(disjoint?.sLabel).toBe("Roastery");
    expect(disjoint?.oLabel).toBe("Cafe");
    // one rdf:type instance of Roastery (riverside) + zero of Cafe.
    expect(disjoint?.catches).toBe(1);
  });

  it("renders functionalProperty as a unary axiom with no object term, falling back to local name", async () => {
    const rows = [
      ...VOCAB_ROWS,
      iriRow(`${B}hasOwner`, `${RDF}type`, `${OWL}FunctionalProperty`),
    ];
    const axioms = await vocabularyAxioms(fakeGraphExecutor(rows));
    const fn = axioms.find((a) => a.type === "functionalProperty");
    expect(fn).toEqual(
      expect.objectContaining({
        sIri: `${B}hasOwner`,
        sLabel: "hasOwner",
        oIri: null,
        oLabel: null,
      }),
    );
  });
});

describe("vocabResolution", () => {
  it("resolves types via ontologyVocabulary's weave:kindId marker, and entities separately", async () => {
    const resolution = await vocabResolution(fakeGraphExecutor(VOCAB_ROWS));
    expect(resolution.types).toEqual(expect.arrayContaining([ROASTERY, CAFE]));
    expect(resolution.entities).toEqual(expect.arrayContaining([RIVERSIDE]));
    expect(resolution.entities).not.toEqual(expect.arrayContaining([ROASTERY]));
  });
});
