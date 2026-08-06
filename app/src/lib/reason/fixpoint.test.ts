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

  // Every other test here exercises ONE self-referential rule (a straight
  // chain feeding itself). Nothing in the suite had two DIFFERENT rules each
  // feeding the other's premise from the other's own prior-iteration output
  // — the classic isEven/isOdd mutual-recursion shape. That matters because
  // the loop in fixpoint.ts re-evaluates ALL rules every iteration against
  // the whole store; a bug that, say, applied a rule's own output within the
  // SAME iteration (instead of waiting for the next one) would only show up
  // with two co-dependent rules, never with one rule closing over itself.
  it("terminates cleanly when two rules are mutually recursive (isEven/isOdd over a chain)", () => {
    const g = "urn:weave:graph:test";
    const evenToOdd = compileRule(
      "urn:weave:axiom:evenToOdd",
      "evenToOdd",
      `PREFIX ex: <${EX}>
       CONSTRUCT { ?y a ex:Odd } WHERE { ?x a ex:Even . ?x ex:next ?y . }`,
    );
    const oddToEven = compileRule(
      "urn:weave:axiom:oddToEven",
      "oddToEven",
      `PREFIX ex: <${EX}>
       CONSTRUCT { ?y a ex:Even } WHERE { ?x a ex:Odd . ?x ex:next ?y . }`,
    );
    // n0 -> n1 -> n2 -> n3 -> n4, n0 seeded Even. Each hop needs the OTHER
    // rule's previous-iteration conclusion, so a natural fixpoint here can
    // only be reached by bouncing between the two rules four times.
    const RDF_TYPE = namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
    const store = new Store([
      quad(iri("n0"), iri("next"), iri("n1"), namedNode(g)),
      quad(iri("n1"), iri("next"), iri("n2"), namedNode(g)),
      quad(iri("n2"), iri("next"), iri("n3"), namedNode(g)),
      quad(iri("n3"), iri("next"), iri("n4"), namedNode(g)),
      quad(iri("n0"), RDF_TYPE, iri("Even"), namedNode(g)),
    ]);
    const result = runFixpoint(store, g, [evenToOdd, oddToEven]);
    expect(result.status).toBe("done");
    // Bounced through both rules more than once — proof this is genuine
    // ping-pong, not one rule firing once and the other never triggering.
    expect(result.iterations).toBeGreaterThan(2);
    const classOf = (node: string) =>
      result.fired.find((f) => f.quad.subject.value === iri(node).value)?.quad.object
        .value;
    expect(classOf("n1")).toBe(iri("Odd").value);
    expect(classOf("n2")).toBe(iri("Even").value);
    expect(classOf("n3")).toBe(iri("Odd").value);
    expect(classOf("n4")).toBe(iri("Even").value);
  });

  // fixpoint.ts:218's maxIterations exhaustion branch had no test at all —
  // only maxDerived (the OTHER cap) was covered above. A chain long enough
  // that its transitive closure needs more rounds than maxIterations allows,
  // but few enough derived facts that maxDerived never trips, isolates it.
  it("caps on maxIterations, distinct from maxDerived, when a chain needs more rounds than allowed", () => {
    const g = "urn:weave:graph:test";
    const n = 20; // 19 hops: naive doubling closure needs several rounds to fully close
    const triples = Array.from({ length: n - 1 }, (_, i) =>
      quad(iri(`n${String(i)}`), iri("sub"), iri(`n${String(i + 1)}`), namedNode(g)),
    );

    const capped = runFixpoint(new Store(triples), g, [subClassRule()], {
      maxIterations: 2,
      maxDerived: 20_000,
    });
    expect(capped.status).toBe("capped");
    expect(capped.iterations).toBe(2);
    // The full-span pair cannot have closed in only 2 rounds.
    expect(
      capped.fired.some(
        (f) =>
          f.quad.subject.value === iri("n0").value &&
          f.quad.object.value === iri(`n${String(n - 1)}`).value,
      ),
    ).toBe(false);

    // Same data, same maxDerived, but enough rounds to actually finish —
    // proves the capped run above was capped BY maxIterations specifically,
    // not by running out of derived-fact budget or some other path.
    const finished = runFixpoint(new Store(triples), g, [subClassRule()], {
      maxIterations: 20,
      maxDerived: 20_000,
    });
    expect(finished.status).toBe("done");
    expect(
      finished.fired.some(
        (f) =>
          f.quad.subject.value === iri("n0").value &&
          f.quad.object.value === iri(`n${String(n - 1)}`).value,
      ),
    ).toBe(true);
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
