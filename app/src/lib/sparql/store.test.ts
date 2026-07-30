// @vitest-environment node
import { Store } from "oxigraph";
import type { Term } from "oxigraph";
import { describe, expect, it } from "vitest";

import { dropStore, getStore, isReadOnlyQuery, query, queryForm } from "./store";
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

describe("getStore", () => {
  it("returns one store per process, and a fresh one after dropStore", () => {
    const first = getStore();
    expect(getStore()).toBe(first);
    dropStore();
    expect(getStore()).not.toBe(first);
    dropStore();
  });
});
