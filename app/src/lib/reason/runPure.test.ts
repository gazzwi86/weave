/**
 * The parts of a derivation run that do not need a database.
 *
 * Unit tests run with `DATABASE_URL` unset (vitest.config.ts), so anything only
 * reachable through `executeRun` scores zero coverage by construction — and a
 * CRAP score of 90 on the function that decides which derived facts get written
 * is not a number to wave through. These two are pure, so they are tested here
 * and `executeRun` keeps only the IO.
 */
import { literal, namedNode, quad } from "oxigraph";
import { describe, expect, it } from "vitest";

import { factKey } from "./store";
import { runOutcome, toDbTriple, withoutExceptions } from "./run";

const fired = (
  s: string,
  p: string,
  o: ReturnType<typeof namedNode> | ReturnType<typeof literal>,
) => ({
  axiomIri: "urn:weave:axiom:owned-governed",
  iteration: 1,
  quad: quad(namedNode(s), namedNode(p), o),
  premises: new Map(),
});

describe("withoutExceptions", () => {
  it("keeps a fact nobody excluded", () => {
    const facts = [fired("urn:a", "urn:p", namedNode("urn:b"))];
    expect(withoutExceptions(facts, new Set())).toHaveLength(1);
  });

  it("drops a fact a person already excluded", () => {
    const f = fired("urn:a", "urn:p", namedNode("urn:b"));
    const key = factKey(f.axiomIri, "urn:a", "urn:p", "urn:b", "NamedNode", "", "");
    expect(withoutExceptions([f], new Set([key]))).toHaveLength(0);
  });

  it("tells two facts apart by their axiom, not just their triple", () => {
    const f = fired("urn:a", "urn:p", namedNode("urn:b"));
    const otherAxiom = { ...f, axiomIri: "urn:weave:axiom:something-else" };
    const key = factKey(f.axiomIri, "urn:a", "urn:p", "urn:b", "NamedNode", "", "");
    expect(withoutExceptions([otherAxiom], new Set([key]))).toHaveLength(1);
  });

  it("distinguishes a literal from an iri with the same lexical form", () => {
    const asLiteral = fired("urn:a", "urn:p", literal("urn:b"));
    const key = factKey(
      asLiteral.axiomIri,
      "urn:a",
      "urn:p",
      "urn:b",
      "NamedNode",
      "",
      "",
    );
    expect(withoutExceptions([asLiteral], new Set([key]))).toHaveLength(1);
  });
});

describe("runOutcome", () => {
  it("calls a clean run done, with nothing to explain", () => {
    expect(runOutcome([])).toEqual({ status: "done", detail: null });
  });

  it("calls a run that skipped a rule degraded, and names which", () => {
    const out = runOutcome([{ iri: "urn:weave:axiom:absence", reason: "NOT EXISTS" }]);
    expect(out.status).toBe("degraded");
    expect(out.detail).toBe("skipped rule(s): urn:weave:axiom:absence (NOT EXISTS)");
  });

  it("lists every skipped rule, not just the first", () => {
    const out = runOutcome([
      { iri: "urn:a", reason: "MINUS" },
      { iri: "urn:b", reason: "BNODE" },
    ]);
    expect(out.detail).toContain("urn:a (MINUS)");
    expect(out.detail).toContain("urn:b (BNODE)");
  });
});

describe("toDbTriple", () => {
  it("maps an iri object", () => {
    expect(toDbTriple(fired("urn:a", "urn:p", namedNode("urn:b"))).o).toEqual({
      kind: "iri",
      value: "urn:b",
    });
  });

  it("drops xsd:string, which is the default datatype", () => {
    expect(toDbTriple(fired("urn:a", "urn:p", literal("hello"))).o).toEqual({
      kind: "literal",
      value: "hello",
      datatype: undefined,
      lang: undefined,
    });
  });

  it("keeps a language tag", () => {
    const o = toDbTriple(fired("urn:a", "urn:p", literal("bonjour", "fr"))).o;
    expect(o).toMatchObject({ kind: "literal", value: "bonjour", lang: "fr" });
  });

  it("keeps a non-string datatype", () => {
    const o = toDbTriple(
      fired(
        "urn:a",
        "urn:p",
        literal("1", namedNode("http://www.w3.org/2001/XMLSchema#integer")),
      ),
    ).o;
    expect(o).toMatchObject({
      kind: "literal",
      datatype: "http://www.w3.org/2001/XMLSchema#integer",
    });
  });
});
