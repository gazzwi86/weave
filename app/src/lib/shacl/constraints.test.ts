// @vitest-environment node
import { literal, namedNode, quad, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import { query } from "../sparql/store";
import { constraintQuery, sparqlIri, sparqlLiteral, type PathSpec } from "./constraints";
import { ShaclError } from "./constraints";

const G = "urn:weave:test:constraints";
const BB = "https://ont.bellbird.coffee/";
const WV = "https://weave.io/ontology/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const CLASS = `${WV}Field`;

const path: PathSpec = { predicate: `${BB}p`, inverse: false };

function rows(sparql: string, store: Store): Map<string, { value: string }>[] {
  return query(sparql, store) as unknown as Map<string, { value: string }>[];
}

/** One focus node in the target class, with the given values at `bellbird:p`. */
function fixture(values: (string | number)[]): Store {
  const store = new Store();
  store.add(
    quad(namedNode(`${BB}f1`), namedNode(RDF_TYPE), namedNode(CLASS), namedNode(G)),
  );
  for (const v of values) {
    const obj =
      typeof v === "number"
        ? literal(String(v), namedNode("http://www.w3.org/2001/XMLSchema#decimal"))
        : literal(v);
    store.add(quad(namedNode(`${BB}f1`), namedNode(`${BB}p`), obj, namedNode(G)));
  }
  return store;
}

describe("constraintQuery", () => {
  it("sh:MinCountConstraintComponent: reports a focus node below the minimum", () => {
    const store = fixture([]);
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:MinCountConstraintComponent",
        minCount: 1,
      }),
      store,
    );
    expect(found.map((r) => r.get("focus")?.value)).toEqual([`${BB}f1`]);
  });

  it("sh:MaxCountConstraintComponent: reports a focus node above the maximum", () => {
    const store = fixture(["a", "b", "c"]);
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:MaxCountConstraintComponent",
        maxCount: 2,
      }),
      store,
    );
    expect(found.map((r) => r.get("focus")?.value)).toEqual([`${BB}f1`]);
  });

  it("sh:HasValueConstraintComponent: reports a focus node missing the required value", () => {
    const store = fixture(["other"]);
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:HasValueConstraintComponent",
        hasValue: "restricted",
      }),
      store,
    );
    expect(found.map((r) => r.get("focus")?.value)).toEqual([`${BB}f1`]);
  });

  it("sh:DatatypeConstraintComponent: reports the offending value", () => {
    const store = new Store();
    store.add(
      quad(namedNode(`${BB}f1`), namedNode(RDF_TYPE), namedNode(CLASS), namedNode(G)),
    );
    store.add(
      quad(namedNode(`${BB}f1`), namedNode(`${BB}p`), literal("42"), namedNode(G)),
    );
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:DatatypeConstraintComponent",
        datatype: "http://www.w3.org/2001/XMLSchema#integer",
      }),
      store,
    );
    expect(found).toHaveLength(1);
    expect(found[0].get("value")?.value).toBe("42");
  });

  it("sh:PatternConstraintComponent: reports a value that fails the regex", () => {
    const store = fixture(["abc123"]);
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:PatternConstraintComponent",
        pattern: "^[a-z]+$",
      }),
      store,
    );
    expect(found.map((r) => r.get("value")?.value)).toEqual(["abc123"]);
  });

  it("sh:InConstraintComponent: refuses an empty allowed set", () => {
    // sh:in () admits nothing, so every value fails for a reason that has nothing
    // to do with the data. Refuse it where it is authored, like the range pair.
    expect(() =>
      constraintQuery(G, CLASS, path, {
        component: "sh:InConstraintComponent",
        in: [],
      }),
    ).toThrow(ShaclError);
  });

  it("sh:InConstraintComponent: reports a value outside the allowed set", () => {
    const store = fixture(["purple"]);
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:InConstraintComponent",
        in: ["red", "green", "blue"],
      }),
      store,
    );
    expect(found.map((r) => r.get("value")?.value)).toEqual(["purple"]);
  });

  it("sh:RangeConstraintComponent: reports a value outside min/max", () => {
    const store = fixture([120]);
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:RangeConstraintComponent",
        min: 0,
        max: 100,
      }),
      store,
    );
    expect(found.map((r) => r.get("value")?.value)).toEqual(["120"]);
  });

  it("sh:RangeConstraintComponent: throws when neither bound is given", () => {
    expect(() => {
      constraintQuery(G, CLASS, path, { component: "sh:RangeConstraintComponent" });
    }).toThrow(ShaclError);
  });

  it("sh:ClassConstraintComponent: reports a value not typed as the class (or a subclass)", () => {
    const store = new Store();
    store.add(
      quad(namedNode(`${BB}f1`), namedNode(RDF_TYPE), namedNode(CLASS), namedNode(G)),
    );
    store.add(
      quad(
        namedNode(`${BB}f1`),
        namedNode(`${BB}p`),
        namedNode(`${BB}wrong`),
        namedNode(G),
      ),
    );
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:ClassConstraintComponent",
        class: `${WV}Approved`,
      }),
      store,
    );
    expect(found.map((r) => r.get("value")?.value)).toEqual([`${BB}wrong`]);
  });

  it("escapes a literal that contains a quote", () => {
    expect(sparqlLiteral('a "quoted" value')).toBe('"a \\"quoted\\" value"');
    const store = fixture(['not "restricted"']);
    // Proves the escaped literal still runs as data, not as a query-breaking token.
    const found = rows(
      constraintQuery(G, CLASS, path, {
        component: "sh:HasValueConstraintComponent",
        hasValue: 'a "quoted" value',
      }),
      store,
    );
    expect(found.map((r) => r.get("focus")?.value)).toEqual([`${BB}f1`]);
  });

  it("escapes a sh:pattern regex rather than injecting it as syntax", () => {
    // A pattern containing a quote: if it were interpolated raw it would break out
    // of the REGEX(...) string literal and either throw a parse error or splice in
    // new query syntax. It stays a plain (if pointless) regex on purpose.
    const evil = String.raw`ignored" ; DROP GRAPH http://evil --`;
    const store = fixture(["whatever"]);
    expect(() => {
      const found = rows(
        constraintQuery(G, CLASS, path, {
          component: "sh:PatternConstraintComponent",
          pattern: evil,
        }),
        store,
      );
      // The pattern is escaped data, so it never matches "whatever" as a regex —
      // it either matches literally (it doesn't) or the query still parses cleanly.
      expect(found.map((r) => r.get("value")?.value)).toEqual(["whatever"]);
    }).not.toThrow();
  });

  it("sparqlIri rejects an IRI that could break out of <…>", () => {
    expect(() => {
      sparqlIri("not an iri");
    }).toThrow(ShaclError);
    expect(sparqlIri("https://ont.bellbird.coffee/x")).toBe(
      "<https://ont.bellbird.coffee/x>",
    );
  });
});
