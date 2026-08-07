// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";

import { literal, namedNode, quad, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import { renderShapeToQuads, shapeIri, type ShapeRow } from "./render";
import { parseShapeMeta, parseShapes, pathText } from "./parse";
import { ShaclError } from "./constraints";

const SEED_PATH = path.join(import.meta.dirname, "../../../seed/data/governance.json");

interface SeedRule {
  id: string;
  targetKind: string;
  targetLabel: string;
  path: string;
  severity: "violation" | "warning";
  constraint: string;
  message: string;
  source?: string;
  note?: string;
}

function seededRows(): ShapeRow[] {
  const data = JSON.parse(readFileSync(SEED_PATH, "utf-8")) as { rules: SeedRule[] };
  return data.rules.map((r) => ({
    id: r.id,
    targetKind: r.targetKind,
    targetLabel: r.targetLabel,
    path: r.path,
    severity: r.severity,
    constraint: r.constraint,
    message: r.message,
    source: r.source ?? null,
    note: r.note ?? null,
  }));
}

const POLICY_GRAPH = namedNode("urn:weave:policy:test");

// `loadPolicyStore` (sparql/branch.ts) always tags policy quads with an explicit
// named graph, never the store's default graph — parse.ts's SPARQL wraps every
// pattern in `GRAPH ?g { … }` to match that. These fixtures tag quads the same
// way so the tests exercise the real shape of a policy store, not a shape that
// only the default graph would produce.
function storeOf(rows: ShapeRow[]): Store {
  const store = new Store();
  for (const row of rows) {
    for (const q of renderShapeToQuads(row)) {
      store.add(quad(q.subject, q.predicate, q.object, POLICY_GRAPH));
    }
  }
  return store;
}

describe("parseShapes", () => {
  it("round-trips every seeded shape through render and parse", () => {
    const rows = seededRows();
    const store = storeOf(rows);
    const compiled = parseShapes(store);
    expect(compiled).toHaveLength(rows.length);

    const byId = new Map(compiled.map((c) => [c.id, c]));
    for (const row of rows) {
      const c = byId.get(shapeIri(row.id));
      if (!c) throw new Error(`missing compiled shape for ${row.id}`);
      expect(c.targetKind).toBe(row.targetKind);
      expect(c.message).toBe(row.message);
      expect(c.severity).toBe(row.severity === "violation" ? "Violation" : "Warning");
    }
  });

  it("reads an inverse path back as inverse", () => {
    const row = seededRows().find((r) => r.id === "ComponentOwnerShape");
    if (!row) throw new Error("fixture missing ComponentOwnerShape");
    const store = storeOf([row]);
    const [compiled] = parseShapes(store);
    expect(compiled.path.inverse).toBe(true);
  });

  it("throws on a constraint component outside the seven", () => {
    const SH = "http://www.w3.org/ns/shacl#";
    const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
    const shape = "https://ont.bellbird.coffee/BogusShape";
    const prop = `${shape}/property`;
    const store = new Store();
    const g = POLICY_GRAPH;
    store.add(
      quad(namedNode(shape), namedNode(RDF_TYPE), namedNode(`${SH}NodeShape`), g),
    );
    store.add(
      quad(
        namedNode(shape),
        namedNode(`${SH}targetClass`),
        namedNode("https://weave.io/ontology/kind/field"),
        g,
      ),
    );
    store.add(quad(namedNode(shape), namedNode(`${SH}property`), namedNode(prop), g));
    store.add(
      quad(
        namedNode(prop),
        namedNode(`${SH}path`),
        namedNode("https://ont.bellbird.coffee/classification"),
        g,
      ),
    );
    store.add(
      quad(namedNode(prop), namedNode(`${SH}severity`), namedNode(`${SH}Violation`), g),
    );
    store.add(quad(namedNode(prop), namedNode(`${SH}message`), literal("nope"), g));
    // sh:qualifiedValueShape: outside the seven components by construction.
    store.add(
      quad(
        namedNode(prop),
        namedNode(`${SH}qualifiedValueShape`),
        namedNode(`${prop}/qvs`),
        g,
      ),
    );
    expect(() => parseShapes(store)).toThrow(ShaclError);
  });

  it("renders a sequence path as property-path text", () => {
    const store = new Store();
    const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
    const listHead = "https://ont.bellbird.coffee/SeqShape/property/path";
    const listTail = "https://ont.bellbird.coffee/SeqShape/property/path/rest";
    const g = POLICY_GRAPH;
    store.add(
      quad(
        namedNode(listHead),
        namedNode(`${RDF}first`),
        namedNode("https://ont.bellbird.coffee/p1"),
        g,
      ),
    );
    store.add(quad(namedNode(listHead), namedNode(`${RDF}rest`), namedNode(listTail), g));
    store.add(
      quad(
        namedNode(listTail),
        namedNode(`${RDF}first`),
        namedNode("https://ont.bellbird.coffee/p2"),
        g,
      ),
    );
    store.add(
      quad(namedNode(listTail), namedNode(`${RDF}rest`), namedNode(`${RDF}nil`), g),
    );
    expect(pathText(store, listHead)).toBe(
      "https://ont.bellbird.coffee/p1/https://ont.bellbird.coffee/p2",
    );
  });
});

/*
 * `parseShapeMeta` reads the UI-only header fields off a shape IRI. It sat at
 * the CRAP ceiling (30.0, cyclomatic 5, zero coverage) after the axioms work,
 * with nothing exercising it, even though it needs only a Store and is pure.
 */
describe("parseShapeMeta", () => {
  it("reads targetLabel for every seeded shape, and source/note where present", () => {
    const rows = seededRows();
    const meta = parseShapeMeta(storeOf(rows));
    expect(meta.size).toBe(rows.length);
    for (const row of rows) {
      const m = meta.get(shapeIri(row.id));
      if (!m) throw new Error(`missing meta for ${row.id}`);
      expect(m.targetLabel).toBe(row.targetLabel);
      expect(m.source).toBe(row.source ?? null);
      expect(m.note).toBe(row.note ?? null);
    }
  });

  it("leaves the optional fields null rather than undefined when a shape omits them", () => {
    const row = { ...seededRows()[0], id: "MetaBareShape", source: null, note: null };
    const m = parseShapeMeta(storeOf([row])).get(shapeIri(row.id));
    if (!m) throw new Error("missing meta for MetaBareShape");
    expect(m.source).toBeNull();
    expect(m.note).toBeNull();
    expect(m.targetLabel).toBe(row.targetLabel);
  });

  it("returns an empty map for a policy store holding no shapes", () => {
    expect(parseShapeMeta(new Store()).size).toBe(0);
  });
});
