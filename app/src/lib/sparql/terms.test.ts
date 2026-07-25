// @vitest-environment node
import { describe, expect, it } from "vitest";

import { toNode, toObject, toOxiQuad } from "./terms";

describe("toNode", () => {
  it("maps kind 0 to a NamedNode and kind 1 to a BlankNode", () => {
    expect(toNode(0, "urn:s")).toMatchObject({ termType: "NamedNode", value: "urn:s" });
    expect(toNode(1, "b0")).toMatchObject({ termType: "BlankNode", value: "b0" });
  });

  it("gives the same blank node for the same label, so replay is idempotent", () => {
    expect(toNode(1, "b0").equals(toNode(1, "b0"))).toBe(true);
  });
});

describe("toObject", () => {
  it("carries a datatype as an IRI, not as a language tag", () => {
    const o = toObject(2, "3", "http://www.w3.org/2001/XMLSchema#integer", null);
    expect(o).toMatchObject({ termType: "Literal", value: "3", language: "" });
    expect(o).toHaveProperty(
      "datatype.value",
      "http://www.w3.org/2001/XMLSchema#integer",
    );
  });

  it("carries a language tag, which implies rdf:langString", () => {
    const o = toObject(2, "hi", null, "en");
    expect(o).toMatchObject({ termType: "Literal", value: "hi", language: "en" });
    expect(o).toHaveProperty(
      "datatype.value",
      "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString",
    );
  });

  it("maps a plain literal to xsd:string, per RDF 1.1", () => {
    expect(toObject(2, "x", null, null)).toHaveProperty(
      "datatype.value",
      "http://www.w3.org/2001/XMLSchema#string",
    );
  });

  it("maps a non-literal object by kind", () => {
    expect(toObject(0, "urn:o", null, null)).toMatchObject({ termType: "NamedNode" });
    expect(toObject(1, "b1", null, null)).toMatchObject({ termType: "BlankNode" });
  });
});

describe("toOxiQuad", () => {
  it("places every position, treating the predicate as an IRI", () => {
    const q = toOxiQuad({
      g_kind: 0,
      g_lexical: "urn:g",
      s_kind: 1,
      s_lexical: "b0",
      p_lexical: "urn:p",
      o_kind: 2,
      o_lexical: "hi",
      o_datatype: null,
      o_lang: "en",
    });
    expect(q.subject).toMatchObject({ termType: "BlankNode", value: "b0" });
    expect(q.predicate).toMatchObject({ termType: "NamedNode", value: "urn:p" });
    expect(q.object).toMatchObject({ termType: "Literal", value: "hi", language: "en" });
    expect(q.graph).toMatchObject({ termType: "NamedNode", value: "urn:g" });
  });
});
