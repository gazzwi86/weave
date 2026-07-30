import { describe, expect, it } from "vitest";

import type { QueryResponse } from "@/lib/schemas/query";

import { compactIri, missingGraphScope } from "./AskTemplate";

describe("compactIri", () => {
  it("folds known prefixes and leaves everything else alone", () => {
    expect(compactIri("https://ont.bellbird.coffee/serving")).toBe("bellbird:serving");
    expect(compactIri("https://weave.io/ontology/domain")).toBe("weave:domain");
    expect(compactIri("Order placed")).toBe("Order placed");
  });
});

describe("missingGraphScope", () => {
  const empty: QueryResponse = {
    form: "SELECT",
    tookMs: 0,
    vars: [],
    rows: [],
    truncated: false,
  };

  it("flags an empty result from a query that names no graph", () => {
    expect(missingGraphScope("SELECT ?s WHERE { ?s ?p ?o }", empty)).toBe(true);
  });

  it("stays quiet when the query already scopes to a graph", () => {
    expect(
      missingGraphScope(
        "SELECT ?s WHERE { GRAPH <urn:weave:graph:main> { ?s ?p ?o } }",
        empty,
      ),
    ).toBe(false);
    expect(missingGraphScope("DESCRIBE <a:b> FROM <urn:weave:graph:main>", empty)).toBe(
      false,
    );
  });

  it("stays quiet when there is a result, or none yet", () => {
    expect(
      missingGraphScope("SELECT ?s WHERE { ?s ?p ?o }", { ...empty, rows: [{ s: "x" }] }),
    ).toBe(false);
    expect(missingGraphScope("ASK { ?s ?p ?o }")).toBe(false);
  });

  it("does not flag a true ASK, which has no rows by nature", () => {
    expect(
      missingGraphScope("ASK { ?s ?p ?o }", {
        form: "ASK",
        tookMs: 0,
        boolean: true,
        truncated: false,
      }),
    ).toBe(false);
  });
});
