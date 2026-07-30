// @vitest-environment node
import { Store } from "oxigraph";
import type { Term } from "oxigraph";
import { describe, expect, it } from "vitest";

import {
  dropStore,
  getStore,
  isReadOnlyQuery,
  query,
  queryForm,
  QUERY_LIMITS,
} from "./store";
import { toOxiQuad } from "./terms";

const loaded = (): Store => {
  const store = new Store();
  store.add(
    toOxiQuad({
      g_kind: 0,
      g_lexical: "urn:g",
      s_kind: 0,
      s_lexical: "urn:s",
      p_lexical: "urn:p",
      o_kind: 2,
      o_lexical: "hi",
      o_datatype: null,
      o_lang: "en",
    }),
  );
  return store;
};

describe("queryForm", () => {
  it("skips comments and the PREFIX/BASE prologue", () => {
    expect(queryForm("# a note\nPREFIX ex: <http://x#> SELECT * WHERE {}")).toBe(
      "SELECT",
    );
    expect(queryForm("BASE <http://x#> ASK {}")).toBe("ASK");
    expect(queryForm("   \n construct { }")).toBe("CONSTRUCT");
    expect(queryForm("")).toBe("");
  });
});

describe("isReadOnlyQuery", () => {
  it("accepts the four query forms", () => {
    for (const form of [
      "SELECT * WHERE {}",
      "ASK {}",
      "CONSTRUCT {}",
      "DESCRIBE <urn:x>",
    ]) {
      expect(isReadOnlyQuery(form)).toBe(true);
    }
  });

  it("rejects every SPARQL Update form", () => {
    const updates = [
      "INSERT DATA { <urn:a> <urn:b> <urn:c> }",
      "DELETE WHERE { ?s ?p ?o }",
      "WITH <urn:g> DELETE { ?s ?p ?o } WHERE { ?s ?p ?o }",
      "LOAD <http://x/y>",
      "CLEAR GRAPH <urn:g>",
      "DROP GRAPH <urn:g>",
      "CREATE GRAPH <urn:g>",
      "COPY DEFAULT TO <urn:g>",
      "PREFIX ex: <http://x#>\nINSERT DATA { ex:a ex:b ex:c }",
      "# sneaky\nINSERT DATA { <urn:a> <urn:b> <urn:c> }",
    ];
    for (const u of updates) expect(isReadOnlyQuery(u)).toBe(false);
  });

  it("does not reject a read query whose literal contains an update keyword", () => {
    expect(isReadOnlyQuery('SELECT * WHERE { ?s ?p "INSERT DATA" }')).toBe(true);
  });
});

describe("query", () => {
  it("answers SELECT over a named graph", () => {
    const result = query(
      "SELECT ?o WHERE { GRAPH <urn:g> { <urn:s> <urn:p> ?o } }",
      loaded(),
    );
    const bindings = result as Map<string, Term>[];
    expect(bindings).toHaveLength(1);
    expect(bindings[0].get("o")?.value).toBe("hi");
  });

  it("refuses a SPARQL UPDATE string", () => {
    expect(() => query("INSERT DATA { <urn:a> <urn:b> <urn:c> }", loaded())).toThrow(
      /read-only/,
    );
  });

  it("cannot write even if the guard is bypassed — the parser has no UPDATE grammar", () => {
    // Second layer of the structural argument in store.ts: Store.query parses with the
    // Query grammar, so an update string is a parse error rather than a mutation.
    const store = loaded();
    expect(() => store.query("INSERT DATA { <urn:a> <urn:b> <urn:c> }")).toThrow();
    expect(store.size).toBe(1);
  });
});

describe("query — SERVICE rejection (.AGENT_HARDENING_SPEC.md §8.2)", () => {
  it("rejects a federated SERVICE clause before execution, in any case", () => {
    const variants = [
      "SELECT * WHERE { SERVICE <http://evil.example/sparql> { ?s ?p ?o } }",
      "SELECT * WHERE { service <http://evil.example/sparql> { ?s ?p ?o } }",
      "SELECT * WHERE { SeRvIcE SILENT <http://evil.example/sparql> { ?s ?p ?o } }",
    ];
    for (const v of variants) expect(() => query(v, loaded())).toThrow(/SERVICE/);
  });

  it('does not reject "service" inside a string literal', () => {
    const result = query(
      'SELECT * WHERE { GRAPH <urn:g> { ?s ?p "a SERVICE literal" } }',
      loaded(),
    );
    expect(result).toEqual([]);
  });

  it('does not reject "service" inside an IRI', () => {
    const result = query(
      "SELECT * WHERE { GRAPH <urn:g> { ?s <http://x.example/service> ?o } }",
      loaded(),
    );
    expect(result).toEqual([]);
  });
});

describe("query — cost cap (.AGENT_HARDENING_SPEC.md §8.2)", () => {
  it("rejects a query longer than the length cap", () => {
    const long = `SELECT * WHERE { GRAPH <urn:g> { ?s ?p ?o } } #${"x".repeat(QUERY_LIMITS.maxLength)}`;
    expect(() => query(long, loaded())).toThrow(/too long/i);
  });

  it("rejects a query with too many OPTIONAL/UNION branches", () => {
    const optionals = Array.from(
      { length: QUERY_LIMITS.maxOptionalUnion + 1 },
      (_, i) => `OPTIONAL { ?s <urn:p${String(i)}> ?o${String(i)} } `,
    ).join("");
    const q = `SELECT * WHERE { GRAPH <urn:g> { ?s ?p ?o . ${optionals}} }`;
    expect(() => query(q, loaded())).toThrow(/complex/i);
  });

  it("rejects a query with too many property-path * / + operators", () => {
    const paths = Array.from(
      { length: QUERY_LIMITS.maxPathOps + 1 },
      (_, i) => `?s <urn:p${String(i)}>* ?o${String(i)} . `,
    ).join("");
    const q = `SELECT * WHERE { GRAPH <urn:g> { ${paths}} }`;
    expect(() => query(q, loaded())).toThrow(/complex/i);
  });

  it("does not count SELECT * or COUNT(*) as path operators", () => {
    const result = query(
      "SELECT * WHERE { GRAPH <urn:g> { { SELECT (COUNT(*) AS ?n) WHERE { ?a ?b ?c } } } }",
      loaded(),
    );
    expect(result).toHaveLength(1);
  });

  it("passes a normal query with a genuine property path", () => {
    const result = query(
      "SELECT ?o WHERE { GRAPH <urn:g> { <urn:s> <urn:p>+ ?o } }",
      loaded(),
    );
    expect(result).toHaveLength(1);
  });
});

describe("getStore", () => {
  it("returns one store per process, and a fresh one after dropStore", () => {
    const first = getStore();
    expect(getStore()).toBe(first);
    dropStore();
    expect(getStore()).not.toBe(first);
    dropStore();
  });
});
