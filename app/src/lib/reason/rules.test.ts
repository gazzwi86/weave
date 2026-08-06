import { describe, expect, it } from "vitest";

import {
  compileRule,
  hashRuleBody,
  parseTemplate,
  RuleParseError,
  splitConstruct,
} from "./rules";

describe("splitConstruct", () => {
  it("splits prologue, template and body with braces inside literals and iris", () => {
    const sparql = `
      PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
      CONSTRUCT { ?x rdfs:comment "a { weird } literal" }
      WHERE { ?x rdfs:label <http://example.org/weird{brace}> }`;
    const parts = splitConstruct(sparql);
    expect(parts.prologue.trim()).toBe(
      "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>",
    );
    expect(parts.template.trim()).toBe('?x rdfs:comment "a { weird } literal"');
    expect(parts.body.trim()).toBe("?x rdfs:label <http://example.org/weird{brace}>");
  });

  it("refuses a rule it cannot split, naming the reason", () => {
    expect(() => splitConstruct("SELECT * WHERE { ?s ?p ?o }")).toThrow(RuleParseError);
    expect(() => splitConstruct("CONSTRUCT { ?s ?p ?o }")).toThrow(/missing its WHERE/);
    expect(() => splitConstruct("CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p")).toThrow(
      /unbalanced braces/,
    );
    expect(() =>
      splitConstruct("CONSTRUCT { ?s ?p ?o } CONSTRUCT { ?a ?b ?c } WHERE { ?s ?p ?o }"),
    ).toThrow(/nested CONSTRUCT/);
  });
});

describe("parseTemplate", () => {
  it("parses a template of iris, literals with datatype and lang, and vars", () => {
    const prologue = "PREFIX ex: <http://example.org/>";
    const template = `
      ?x a ex:Thing .
      ?x ex:count "5"^^<http://www.w3.org/2001/XMLSchema#integer> .
      ?x ex:label "hi"@en .
      ?x ex:ref <http://example.org/target> .`;
    const patterns = parseTemplate(template, prologue);
    expect(patterns).toEqual([
      {
        s: { kind: "var", name: "x" },
        p: { kind: "iri", value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" },
        o: { kind: "iri", value: "http://example.org/Thing" },
      },
      {
        s: { kind: "var", name: "x" },
        p: { kind: "iri", value: "http://example.org/count" },
        o: {
          kind: "literal",
          value: "5",
          datatype: "http://www.w3.org/2001/XMLSchema#integer",
        },
      },
      {
        s: { kind: "var", name: "x" },
        p: { kind: "iri", value: "http://example.org/label" },
        o: { kind: "literal", value: "hi", lang: "en" },
      },
      {
        s: { kind: "var", name: "x" },
        p: { kind: "iri", value: "http://example.org/ref" },
        o: { kind: "iri", value: "http://example.org/target" },
      },
    ]);
  });

  it("refuses a blank node in the template", () => {
    expect(() =>
      parseTemplate("?x ex:p _:b1 .", "PREFIX ex: <http://example.org/>"),
    ).toThrow(RuleParseError);
  });

  it("refuses a collection bracket in the template", () => {
    expect(() =>
      parseTemplate("?x ex:p [ ex:q ?y ] .", "PREFIX ex: <http://example.org/>"),
    ).toThrow(RuleParseError);
  });
});

describe("compileRule", () => {
  it("compiles a full rule end to end", () => {
    const rule = compileRule(
      "urn:weave:axiom:test",
      "test rule",
      `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
       CONSTRUCT { ?a rdfs:subClassOf ?c } WHERE { ?a rdfs:subClassOf ?b . ?b rdfs:subClassOf ?c . }`,
    );
    expect(rule.iri).toBe("urn:weave:axiom:test");
    expect(rule.patterns).toHaveLength(1);
  });

  it("carries a body hash that changes when the body text changes (T5)", () => {
    const sparql =
      "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n" +
      "CONSTRUCT { ?a rdfs:subClassOf ?c } WHERE { ?a rdfs:subClassOf ?b . ?b rdfs:subClassOf ?c . }";
    const rule = compileRule("urn:weave:axiom:test", "test rule", sparql);
    expect(rule.bodyHash).toBe(hashRuleBody(sparql));

    const edited = sparql.replace(
      "?b rdfs:subClassOf ?c",
      "?b rdfs:subClassOf ?c . ?c a ?x",
    );
    const editedRule = compileRule("urn:weave:axiom:test", "test rule", edited);
    expect(editedRule.bodyHash).not.toBe(rule.bodyHash);
  });

  it("hashRuleBody ignores surrounding whitespace but not internal changes", () => {
    expect(hashRuleBody("CONSTRUCT { ?a ?b ?c } WHERE { ?a ?b ?c }")).toBe(
      hashRuleBody("  CONSTRUCT { ?a ?b ?c } WHERE { ?a ?b ?c }  \n"),
    );
    expect(hashRuleBody("CONSTRUCT { ?a ?b ?c } WHERE { ?a ?b ?c }")).not.toBe(
      hashRuleBody("CONSTRUCT { ?a ?b ?d } WHERE { ?a ?b ?c }"),
    );
  });
});
