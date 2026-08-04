import { literal, namedNode, quad, Store } from "oxigraph";
import { describe, expect, it } from "vitest";

import { compileRule } from "./rules";
import { CAPS, instantiate, quadKey, runFixpoint, step } from "./fixpoint";

const EX = "http://example.org/";
const iri = (v: string) => namedNode(EX + v);

/** Straight subClassOf-style chain rule for the depth-3 test. */
const subClassRule = () =>
  compileRule(
    "urn:weave:axiom:sco",
    "sco",
    `PREFIX ex: <${EX}>
     CONSTRUCT { ?a ex:sub ?c } WHERE { ?a ex:sub ?b . ?b ex:sub ?c . }`,
  );

describe("quadKey", () => {
  it("differs by object datatype and language", () => {
    const g = "urn:weave:graph:test";
    const a = quad(iri("s"), iri("p"), literal("5", namedNode(`${EX}int`)), namedNode(g));
    const b = quad(iri("s"), iri("p"), literal("5"), namedNode(g));
    const c = quad(iri("s"), iri("p"), literal("5", "en"), namedNode(g));
    expect(quadKey(a)).not.toBe(quadKey(b));
    expect(quadKey(b)).not.toBe(quadKey(c));
  });
});

describe("instantiate", () => {
  it("throws on an unbound template variable", () => {
    const rule = subClassRule();
    expect(() => instantiate(rule.patterns, new Map(), "urn:weave:graph:x")).toThrow();
  });

  // A rule like OWL RL's prp-inv1/prp-symp binds its derived subject from an
  // *object* position (`?x ?p ?y` construct `?y ?q ?x`) — real data can put
  // a literal there. SPARQL 1.1 CONSTRUCT (§18.3.2) drops a triple whose
  // subject/predicate would be a literal rather than failing the whole
  // solution; a single malformed row must not crash an entire derivation
  // run over otherwise-valid real data.
  it("silently skips a pattern whose derived subject would be a literal, instead of throwing", () => {
    const rule = compileRule(
      "urn:weave:axiom:inv",
      "inv",
      `PREFIX ex: <${EX}>
       CONSTRUCT { ?o ex:back ?s } WHERE { ?s ex:fwd ?o . }`,
    );
    const row = new Map<string, ReturnType<typeof iri> | ReturnType<typeof literal>>([
      ["s", iri("a")],
      ["o", literal("not an iri")],
    ]);
    expect(instantiate(rule.patterns, row, "urn:weave:graph:x")).toEqual([]);
  });
});

describe("runFixpoint", () => {
  it("reaches a fixpoint and stops when nothing new appears", () => {
    const g = "urn:weave:graph:test";
    const store = new Store([quad(iri("a"), iri("sub"), iri("b"), namedNode(g))]);
    const result = runFixpoint(store, g, [subClassRule()]);
    expect(result.status).toBe("done");
    expect(result.fired).toHaveLength(0);
  });

  it("chains derivations to depth 3 under one graph iri", () => {
    const g = "urn:weave:graph:test";
    const store = new Store([
      quad(iri("a"), iri("sub"), iri("b"), namedNode(g)),
      quad(iri("b"), iri("sub"), iri("c"), namedNode(g)),
      quad(iri("c"), iri("sub"), iri("d"), namedNode(g)),
      quad(iri("d"), iri("sub"), iri("e"), namedNode(g)),
    ]);
    const result = runFixpoint(store, g, [subClassRule()]);
    expect(result.status).toBe("done");
    const derivedPairs = result.fired.map((f) => [
      f.quad.subject.value,
      f.quad.object.value,
    ]);
    // a-sub->b-sub->c-sub->d-sub->e transitively closes to a-e (depth 4 hop,
    // i.e. at least 3 iterations of chaining beyond the direct pairs).
    expect(derivedPairs).toContainEqual([iri("a").value, iri("e").value]);
    expect(store.match(iri("a"), iri("sub"), iri("e"), namedNode(g))).toHaveLength(1);
  });

  it("returns capped with no partial result intent past maxDerived", () => {
    const g = "urn:weave:graph:test";
    const triples = Array.from({ length: 10 }, (_, i) =>
      quad(iri(`n${String(i)}`), iri("sub"), iri(`n${String(i + 1)}`), namedNode(g)),
    );
    const store = new Store(triples);
    const result = runFixpoint(store, g, [subClassRule()], { ...CAPS, maxDerived: 2 });
    expect(result.status).toBe("capped");
  });

  it("preserves datatype and language on derived literals", () => {
    const g = "urn:weave:graph:test";
    const rule = compileRule(
      "urn:weave:axiom:copy",
      "copy",
      `PREFIX ex: <${EX}>
       CONSTRUCT { ?x ex:copyOfLabel ?l } WHERE { ?x ex:label ?l . }`,
    );
    const store = new Store([
      quad(iri("a"), iri("label"), literal("hi", "en"), namedNode(g)),
      quad(iri("a"), iri("weight"), literal("5", namedNode(`${EX}int`)), namedNode(g)),
    ]);
    const ruleInt = compileRule(
      "urn:weave:axiom:copyInt",
      "copyInt",
      `PREFIX ex: <${EX}>
       CONSTRUCT { ?x ex:copyOfWeight ?w } WHERE { ?x ex:weight ?w . }`,
    );
    const result = runFixpoint(store, g, [rule, ruleInt]);
    const label = result.fired.find((f) => f.quad.predicate.value === `${EX}copyOfLabel`);
    const weight = result.fired.find(
      (f) => f.quad.predicate.value === `${EX}copyOfWeight`,
    );
    expect(label?.quad.object.termType).toBe("Literal");
    if (label?.quad.object.termType === "Literal") {
      expect(label.quad.object.language).toBe("en");
    }
    if (weight?.quad.object.termType === "Literal") {
      expect(weight.quad.object.datatype.value).toBe(`${EX}int`);
    }
  });

  it("derives the same facts when the injected graph is a branch iri", () => {
    const branch = "urn:weave:branch:01ABC";
    const store = new Store([
      quad(iri("a"), iri("sub"), iri("b"), namedNode(branch)),
      quad(iri("b"), iri("sub"), iri("c"), namedNode(branch)),
    ]);
    const result = runFixpoint(store, branch, [subClassRule()]);
    expect(result.status).toBe("done");
    expect(
      result.fired.some(
        (f) =>
          f.quad.subject.value === iri("a").value &&
          f.quad.object.value === iri("c").value,
      ),
    ).toBe(true);
  });

  it("refuses a graph that is not a server-minted urn:weave: iri", () => {
    const store = new Store();
    expect(() => runFixpoint(store, "http://evil.example/x", [subClassRule()])).toThrow();
  });
});

describe("step", () => {
  it("stops early once the derived total exceeds maxDerived", () => {
    const g = "urn:weave:graph:test";
    const store = new Store([
      quad(iri("a"), iri("sub"), iri("b"), namedNode(g)),
      quad(iri("b"), iri("sub"), iri("c"), namedNode(g)),
    ]);
    const { capped } = step(store, g, [subClassRule()], new Set(), 1, 0, 0);
    expect(capped).toBe(true);
  });
});
