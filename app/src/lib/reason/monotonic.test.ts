import { describe, expect, it } from "vitest";

import { assertMonotonic, DENYLIST, MonotonicityError } from "./monotonic";

const rule = (body: string, template = "?s ?p ?o"): string =>
  `CONSTRUCT { ${template} } WHERE { ${body} }`;

describe("assertMonotonic", () => {
  it.each(DENYLIST)("refuses %s in a rule body, naming the token", (token) => {
    expect(() => assertMonotonic(rule(`?s ?p ?o . ${token} ?extra`))).toThrow(
      MonotonicityError,
    );
  });

  it("allows UNION and FILTER: both monotone", () => {
    const parts = assertMonotonic(
      rule("{ ?s ?p ?o } UNION { ?s ?p ?o } FILTER(?o != ?s)"),
    );
    expect(parts.body).toContain("UNION");
  });

  it("ignores banned tokens inside string literals", () => {
    expect(() =>
      assertMonotonic(rule('?s ?p "a string that says MINUS inside it" . ?s ?p ?o .')),
    ).not.toThrow();
  });

  it("refuses a template variable that never occurs in the body", () => {
    expect(() => assertMonotonic(rule("?s ?p ?o2", "?s ?p ?o"))).toThrow(
      MonotonicityError,
    );
  });

  it("refuses GRAPH in a rule body: the runner owns graph choice", () => {
    try {
      assertMonotonic(rule("GRAPH <urn:weave:graph:main> { ?s ?p ?o }"));
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(MonotonicityError);
      expect((err as MonotonicityError).token).toBe("GRAPH");
    }
  });

  it("refuses a non-CONSTRUCT query", () => {
    expect(() => assertMonotonic("SELECT * WHERE { ?s ?p ?o }")).toThrow(
      MonotonicityError,
    );
  });
});
