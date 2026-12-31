// @vitest-environment node
import type { PoolClient } from "pg";
import { namedNode, quad } from "oxigraph";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";

import type { FiredFact } from "./fixpoint";
import {
  EXPLAINABLE_RUN_STATUSES,
  excludeFacts,
  factKey,
  finishRun,
  getRunWithFacts,
  insertFacts,
  insertRun,
  listAxioms,
  listExceptions,
  listRuns,
  loadRulesFrom,
  termToPremise,
} from "./store";

// T8 defect 3 (council remediation): a degraded run's fired facts land in
// derived_fact and, for a main-graph run, urn:weave:graph:derived
// (reason/run.ts's `executeRun` inserts them before checking `status`) — only
// 'capped' and 'failed' persist nothing. `latestDerivations` and
// `findLatestDerivedFact` used to read `status = 'done'` only, so a degraded
// run's facts were on the graph with no path back to a proof: the exact "the
// UI shows facts no agent can explain" bug. Pure, so it's covered without a
// database — the two SQL call sites below just bind this array.
describe("EXPLAINABLE_RUN_STATUSES", () => {
  it("includes 'degraded': its fired facts are exactly as trustworthy as a 'done' run's, only possibly incomplete", () => {
    expect(EXPLAINABLE_RUN_STATUSES).toContain("done");
    expect(EXPLAINABLE_RUN_STATUSES).toContain("degraded");
  });

  it("excludes 'capped', 'failed' and 'running': executeRun persists no facts for those, and reading one back would be reading nothing or reading mid-run state", () => {
    expect(EXPLAINABLE_RUN_STATUSES).not.toContain("capped");
    expect(EXPLAINABLE_RUN_STATUSES).not.toContain("failed");
    expect(EXPLAINABLE_RUN_STATUSES).not.toContain("running");
  });
});

describe("loadRulesFrom", () => {
  const axiom = (iri: string): Parameters<typeof loadRulesFrom>[0][number] => ({
    iri,
    kind: "derivation",
    label: iri,
    graph: "urn:weave:policy:test",
    enabled: true,
    severity: null,
    source: null,
    quote: null,
    bodyHash: null,
  });

  // The bug this pins: the docstring above `loadRules` claims a rule failing
  // `assertMonotonic` is "returned in `skipped`", but nothing called
  // `assertMonotonic` — only `compileRule`, which does not check
  // monotonicity at all. A stored rule using a denylisted, non-monotone
  // construct (MINUS is not monotone: it can retract a conclusion the
  // fixpoint already fired) would load and run unchecked.
  it("refuses a non-monotone stored rule into skipped, naming the reason", () => {
    const bodies = new Map([
      [
        "urn:weave:axiom:bad",
        "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o . MINUS { ?s ?p ?o } }",
      ],
    ]);
    const { rules, skipped } = loadRulesFrom([axiom("urn:weave:axiom:bad")], bodies);
    expect(rules).toHaveLength(0);
    expect(skipped).toEqual([
      {
        iri: "urn:weave:axiom:bad",
        reason: expect.stringContaining("MINUS") as string,
      },
    ]);
  });

  it("compiles a monotone stored rule", () => {
    const bodies = new Map([
      ["urn:weave:axiom:good", "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }"],
    ]);
    const { rules, skipped } = loadRulesFrom([axiom("urn:weave:axiom:good")], bodies);
    expect(skipped).toHaveLength(0);
    expect(rules.map((r) => r.iri)).toEqual(["urn:weave:axiom:good"]);
  });

  it("skips an axiom with no sh:rule/sh:construct body", () => {
    const { rules, skipped } = loadRulesFrom(
      [axiom("urn:weave:axiom:missing")],
      new Map(),
    );
    expect(rules).toHaveLength(0);
    expect(skipped).toEqual([
      {
        iri: "urn:weave:axiom:missing",
        reason: "no sh:rule/sh:construct body in the policy store",
      },
    ]);
  });
});

describe("ruleBodiesFrom", () => {
  // The bug this pins: `loadPolicyStore` materialises every policy document
  // under ONE named graph, never the default graph, so a pattern without a
  // GRAPH wrapper matches nothing. `parse.ts` documents exactly this and wraps
  // every one of its queries; RULE_SPARQL did not, so every authored derivation
  // axiom was silently skipped as "no sh:rule/sh:construct body" and only the
  // OWL 2 RL builtins ever ran. No unit test caught it because they all build a
  // store in the default graph, and no seed carried a derivation axiom.
  it("finds a rule body in a named graph, the way loadPolicyStore stores it", async () => {
    const { ruleBodiesFrom } = await import("./store");
    const { Store, namedNode, literal, quad } = await import("oxigraph");
    const store = new Store();
    const SH = "http://www.w3.org/ns/shacl#";
    store.add(
      quad(
        namedNode("urn:weave:axiom:Accountable"),
        namedNode(`${SH}rule`),
        namedNode("urn:weave:axiom:Accountable/rule"),
        namedNode("urn:weave:policy"),
      ),
    );
    store.add(
      quad(
        namedNode("urn:weave:axiom:Accountable/rule"),
        namedNode(`${SH}construct`),
        literal("CONSTRUCT { ?a ?b ?c } WHERE { ?a ?b ?c }"),
        namedNode("urn:weave:policy"),
      ),
    );
    expect(ruleBodiesFrom(store).get("urn:weave:axiom:Accountable")).toBe(
      "CONSTRUCT { ?a ?b ?c } WHERE { ?a ?b ?c }",
    );
  });
});

describe("termToPremise", () => {
  it("serialises premises as StagedTerm-shaped JSON keyed by variable", () => {
    const row = new Map([
      ["x", namedNode("urn:weave:x")],
      [
        "y",
        {
          termType: "Literal",
          value: "3",
          language: "",
          datatype: namedNode("http://www.w3.org/2001/XMLSchema#integer"),
        } as never,
      ],
    ]);
    const x = row.get("x");
    const y = row.get("y");
    if (x === undefined || y === undefined) throw new Error("test setup bug");
    expect(termToPremise(x)).toEqual({ type: "iri", value: "urn:weave:x" });
    expect(termToPremise(y)).toEqual({
      type: "literal",
      value: "3",
      datatype: "http://www.w3.org/2001/XMLSchema#integer",
      lang: undefined,
    });
  });
});

// Integration — skipped (not failed) when there is no database, e.g. in CI.
describe.skipIf(!process.env.DATABASE_URL)("reason/store (Postgres)", () => {
  let tx: PoolClient;

  beforeEach(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
    await tx.query(
      `INSERT INTO axiom (iri, kind, label, graph, enabled, created_by)
       VALUES ($1, 'derivation', 'test rule', 'urn:weave:policy:test', TRUE, 'test')`,
      ["urn:weave:axiom:test"],
    );
  });
  afterEach(async () => {
    await tx.query("ROLLBACK");
    tx.release();
  });
  afterAll(async () => {
    await getPool().end();
  });

  it("lists axioms filtered by kind and enabled", async () => {
    // The seed carries derivation axioms of its own, so assert the filter, not an
    // exact list: the enabled test rule is in, a disabled one is out, and nothing
    // of another kind or state slips through.
    await tx.query(
      `INSERT INTO axiom (iri, kind, label, graph, enabled, created_by)
       VALUES ($1, 'derivation', 'disabled test rule', 'urn:weave:policy:test', FALSE, 'test')`,
      ["urn:weave:axiom:test-off"],
    );
    const rows = await listAxioms({ kind: "derivation", enabled: true }, tx);
    const iris = rows.map((r) => r.iri);
    expect(iris).toContain("urn:weave:axiom:test");
    expect(iris).not.toContain("urn:weave:axiom:test-off");
    expect(rows.every((r) => r.kind === "derivation" && r.enabled)).toBe(true);
  });

  it("filters conclusions named by axiom_exception before insert", async () => {
    const runId = await insertRun(tx, "urn:weave:graph:main", "test-user");
    const fact: FiredFact = {
      axiomIri: "urn:weave:axiom:test",
      iteration: 1,
      quad: quad(
        namedNode("urn:weave:s"),
        namedNode("urn:weave:p"),
        namedNode("urn:weave:o"),
        namedNode("urn:weave:graph:main"),
      ),
      premises: new Map([["x", namedNode("urn:weave:s")]]),
    };
    await tx.query(
      `INSERT INTO axiom_exception (axiom_iri, s, p, o, o_kind, reason, excluded_by)
       VALUES ($1, $2, $3, $4, $5, 'not true here', 'test-user')`,
      ["urn:weave:axiom:test", "urn:weave:s", "urn:weave:p", "urn:weave:o", "NamedNode"],
    );

    const exceptions = await listExceptions(tx);
    const key = factKey(
      "urn:weave:axiom:test",
      "urn:weave:s",
      "urn:weave:p",
      "urn:weave:o",
      "NamedNode",
      "",
      "",
    );
    expect(exceptions.has(key)).toBe(true);

    // Caller (run.ts, task 9) is responsible for filtering before calling
    // insertFacts — this test proves the exception key insertFacts' callers
    // must check matches exactly what insertFacts itself would record.
    const inserted = await insertFacts(tx, runId, [fact]);
    expect(inserted).toBe(1);
    const detail = await getRunWithFacts(runId, tx);
    if (detail === null) throw new Error("run should exist");
    expect(detail.facts).toHaveLength(1);
    const row = detail.facts[0];
    const recordedKey = factKey(
      row.axiomIri,
      row.s,
      row.p,
      row.o,
      row.oKind,
      row.oDatatype,
      row.oLang,
    );
    expect(recordedKey).toBe(key);
    expect(row.premises).toEqual({ x: { type: "iri", value: "urn:weave:s" } });
  });

  it("insertFacts snapshots the rule body hash onto derived_fact, defaulting to null when the caller passes none (T5)", async () => {
    const runId = await insertRun(tx, "urn:weave:graph:main", "test-user");
    const factWithHash: FiredFact = {
      axiomIri: "urn:weave:axiom:test",
      iteration: 1,
      quad: quad(
        namedNode("urn:weave:s"),
        namedNode("urn:weave:p"),
        namedNode("urn:weave:o"),
        namedNode("urn:weave:graph:main"),
      ),
      premises: new Map(),
    };
    await insertFacts(
      tx,
      runId,
      [factWithHash],
      new Map([["urn:weave:axiom:test", "deadbeef"]]),
    );
    const detail = await getRunWithFacts(runId, tx);
    if (detail === null) throw new Error("run should exist");
    expect(detail.facts[0].bodyHash).toBe("deadbeef");

    const runId2 = await insertRun(tx, "urn:weave:graph:main", "test-user");
    await insertFacts(tx, runId2, [factWithHash]);
    const detail2 = await getRunWithFacts(runId2, tx);
    if (detail2 === null) throw new Error("run should exist");
    expect(detail2.facts[0].bodyHash).toBeNull();
  });

  it("excludeFacts marks the fact excluded and records the conclusion as an axiom_exception, keyed by conclusion not run", async () => {
    const runId = await insertRun(tx, "urn:weave:graph:main", "test-user");
    const fact: FiredFact = {
      axiomIri: "urn:weave:axiom:test",
      iteration: 1,
      quad: quad(
        namedNode("urn:weave:s2"),
        namedNode("urn:weave:p2"),
        namedNode("urn:weave:o2"),
        namedNode("urn:weave:graph:main"),
      ),
      premises: new Map([["x", namedNode("urn:weave:s2")]]),
    };
    await insertFacts(tx, runId, [fact]);

    const marked = await excludeFacts(runId, [0], "test-user", "not applicable", tx);
    expect(marked).toBe(1);

    const detail = await getRunWithFacts(runId, tx);
    if (detail === null) throw new Error("run should exist");
    expect(detail.facts[0]?.status).toBe("excluded");

    // Keyed by conclusion, not by run (warning 4): a second, unrelated run
    // firing the same conclusion is still caught by the exception.
    const exceptions = await listExceptions(tx);
    const key = factKey(
      "urn:weave:axiom:test",
      "urn:weave:s2",
      "urn:weave:p2",
      "urn:weave:o2",
      "NamedNode",
      "",
      "",
    );
    expect(exceptions.has(key)).toBe(true);
  });

  it("excludeFacts is a no-op on an empty seq list", async () => {
    const runId = await insertRun(tx, "urn:weave:graph:main", "test-user");
    expect(await excludeFacts(runId, [], "test-user", undefined, tx)).toBe(0);
  });

  it("round-trips a run through insertRun/finishRun/listRuns", async () => {
    const runId = await insertRun(tx, "urn:weave:graph:main", "test-user");
    await finishRun(tx, runId, "done", 3, 0, null);
    const runs = await listRuns(tx);
    const mine = runs.find((r) => r.id === runId);
    expect(mine).toMatchObject({ status: "done", iterations: 3, derived: 0 });
  });
});
