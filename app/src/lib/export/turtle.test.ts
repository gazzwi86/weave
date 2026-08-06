// @vitest-environment node
import { Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import type { Triple } from "../db/quads";
import type { Term } from "../db/terms";

import { canonicalBnodes, renderIri, renderTerm, serializeTurtle } from "./turtle";

const iri = (v: string): Term => ({ kind: "iri", value: v });
const t = (s: Term, p: Term, o: Term): Triple => ({ s, p, o });
const NO_BNODES = new Map<string, string>();

describe("renderIri", () => {
  it("compresses a known namespace to a prefixed name", () => {
    expect(renderIri("http://www.w3.org/1999/02/22-rdf-syntax-ns#type")).toBe("rdf:type");
    // weave: binds https://weave.io/ontology/ — the namespace every producer
    // and reader uses (lib/iri.ts W). https://weave.dev/ns# was a second
    // spelling nothing else in the repo used (.TASKS.md finding, resolved).
    expect(renderIri("https://weave.io/ontology/Espresso")).toBe("weave:Espresso");
    expect(renderIri("https://weave.dev/ns#Espresso")).toBe(
      "<https://weave.dev/ns#Espresso>",
    );
  });

  it("falls back to a full IRI when the local part is not a safe name", () => {
    expect(renderIri("https://weave.io/ontology/9lives")).toBe(
      "<https://weave.io/ontology/9lives>",
    );
    expect(renderIri("urn:weave:graph:main")).toBe("<urn:weave:graph:main>");
  });

  it("escapes characters that would break the IRI delimiters", () => {
    expect(renderIri("urn:a b")).toBe("<urn:a%20b>");
    expect(renderIri("urn:a>b")).toBe("<urn:a%3Eb>");
  });
});

describe("renderTerm", () => {
  it("renders every term kind, escaping literals", () => {
    expect(renderTerm({ kind: "literal", value: 'say "hi"\nbye' }, NO_BNODES)).toBe(
      '"say \\"hi\\"\\nbye"',
    );
    expect(renderTerm({ kind: "literal", value: "x", lang: "en" }, NO_BNODES)).toBe(
      '"x"@en',
    );
    expect(
      renderTerm(
        {
          kind: "literal",
          value: "3",
          datatype: "http://www.w3.org/2001/XMLSchema#integer",
        },
        NO_BNODES,
      ),
    ).toBe('"3"^^xsd:integer');
    expect(renderTerm({ kind: "bnode", value: "raw" }, new Map([["raw", "b7"]]))).toBe(
      "_:b7",
    );
  });
});

describe("canonicalBnodes", () => {
  it("relabels stored blank-node labels in sorted order, not arrival order", () => {
    const forward = canonicalBnodes([
      t({ kind: "bnode", value: "zzz" }, iri("urn:p"), { kind: "bnode", value: "aaa" }),
    ]);
    const reversed = canonicalBnodes([
      t({ kind: "bnode", value: "aaa" }, iri("urn:p"), { kind: "bnode", value: "zzz" }),
    ]);
    expect([...forward]).toEqual([
      ["aaa", "b0"],
      ["zzz", "b1"],
    ]);
    expect([...reversed]).toEqual([...forward]);
  });
});

describe("serializeTurtle", () => {
  const triples: Triple[] = [
    t(iri("https://weave.io/ontology/b"), iri("http://purl.org/dc/terms/title"), {
      kind: "literal",
      value: "Bee",
    }),
    t(
      iri("https://weave.io/ontology/a"),
      iri("http://www.w3.org/1999/02/22-rdf-syntax-ns#type"),
      iri("https://weave.io/ontology/Thing"),
    ),
  ];

  it("is byte-identical when serialised twice", () => {
    expect(
      Buffer.from(serializeTurtle(triples)).equals(Buffer.from(serializeTurtle(triples))),
    ).toBe(true);
  });

  it("does not depend on input order — the walk-away diff guarantee", () => {
    expect(serializeTurtle([...triples].reverse())).toBe(serializeTurtle(triples));
  });

  it("sorts statements and emits only the prefixes actually used, sorted", () => {
    expect(serializeTurtle(triples)).toBe(
      [
        "@prefix dcterms: <http://purl.org/dc/terms/> .",
        "@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .",
        "@prefix weave: <https://weave.io/ontology/> .",
        "",
        "weave:a rdf:type weave:Thing .",
        'weave:b dcterms:title "Bee" .',
        "",
      ].join("\n"),
    );
  });

  it("does not declare a prefix for a full IRI that merely contains 'prefix:'", () => {
    // <urn:weave:graph:main> contains the substring "weave:" but uses no
    // weave: prefixed name, so no @prefix weave: line may appear.
    const out = serializeTurtle([
      t(iri("urn:weave:graph:main"), iri("http://purl.org/dc/terms/title"), {
        kind: "literal",
        value: "Main",
      }),
    ]);
    expect(out).not.toContain("@prefix weave:");
    expect(out).toContain("@prefix dcterms:");
  });

  it("collapses duplicate statements", () => {
    expect(serializeTurtle([triples[0], triples[0]])).toBe(serializeTurtle([triples[0]]));
  });

  it("contains nothing time-derived", () => {
    const out = serializeTurtle(triples);
    expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(out).not.toContain(String(new Date().getFullYear()));
  });

  it("handles an empty graph", () => {
    expect(serializeTurtle([])).toBe("\n");
  });
});

// Determinism is worthless if the bytes are not valid Turtle, and nothing in the app
// ever reads the export back — so the parser check has to live here. oxigraph is the
// same parser the SPARQL store uses.
describe("serializeTurtle round trip", () => {
  const nasty: Triple[] = [
    t(iri("https://weave.io/ontology/a"), iri("http://purl.org/dc/terms/title"), {
      kind: "literal",
      value: 'say "hi"\nover a caffè — \\ backslash\ttab',
    }),
    t(iri("urn:weave:graph:main"), iri("https://weave.io/ontology/odd local"), {
      kind: "literal",
      value: "3",
      datatype: "http://www.w3.org/2001/XMLSchema#integer",
    }),
    t({ kind: "bnode", value: "zz" }, iri("https://weave.io/ontology/p"), {
      kind: "bnode",
      value: "aa",
    }),
    t(iri("https://weave.io/ontology/a"), iri("https://weave.io/ontology/note"), {
      kind: "literal",
      value: "en tag",
      lang: "en-GB",
    }),
  ];

  it("parses back with oxigraph, preserving every triple", () => {
    const store = new Store();
    store.load(serializeTurtle(nasty), { format: "text/turtle" });
    expect(store.size).toBe(nasty.length);
  });

  it("preserves the literal exactly, escapes and all", () => {
    const store = new Store();
    store.load(serializeTurtle(nasty), { format: "text/turtle" });
    const [found] = store
      .match(null, null, null, null)
      .filter((q) => q.object.value.includes("caffè"));
    expect(found.object.value).toBe('say "hi"\nover a caffè — \\ backslash\ttab');
  });
});
