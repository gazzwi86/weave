// @vitest-environment node
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { addQuads, matchQuads } from "../db/quads";
import { internTerm } from "../db/terms";
import { DERIVED_GRAPH } from "../reason/store";
import type { StagedTriple } from "../schemas/proposals";
import type { ValidationReport, ValidationResult } from "../shacl";

import {
  acceptedDelta,
  blockingViolations,
  disposition,
  mergeNotification,
  mergeProposal,
  touchedNodes,
} from "./merge";
import { addProposalChange } from "./proposals";
import { iri, lit, MAIN_GRAPH } from "./triples";

const result = (
  focusNode: string,
  resultSeverity: ValidationResult["resultSeverity"],
  over: Partial<ValidationResult> = {},
): ValidationResult => ({
  focusNode,
  resultPath: "urn:p",
  inversePath: false,
  value: null,
  resultSeverity,
  sourceShape: "S",
  sourceConstraintComponent: "sh:MinCountConstraintComponent",
  resultMessage: "m",
  ...over,
});

const report = (results: ValidationResult[]): ValidationReport => ({
  graph: "urn:weave:graph:main",
  conforms: results.length === 0,
  results,
  shapes: [],
  stats: { shapes: 1, violations: 0, warnings: 0, info: 0 },
});

describe("blockingViolations", () => {
  const touched = new Set(["urn:new"]);
  const clean = report([]);

  it("blocks on a Violation the merge introduced", () => {
    expect(
      blockingViolations(clean, report([result("urn:new", "Violation")]), touched),
    ).toHaveLength(1);
  });

  it("does not block on a Warning — severity is the gate/warning split", () => {
    expect(
      blockingViolations(clean, report([result("urn:new", "Warning")]), touched),
    ).toEqual([]);
    expect(
      blockingViolations(clean, report([result("urn:new", "Info")]), touched),
    ).toEqual([]);
  });

  it("does not block on a pre-existing Violation the merge never touched", () => {
    expect(
      blockingViolations(clean, report([result("urn:other", "Violation")]), touched),
    ).toEqual([]);
  });

  // The bug this gate had until 2026-07-26: main ships violations, so touching an
  // already-failing node was enough to be refused for someone else's finding.
  it("does not block on a pre-existing Violation ON A TOUCHED NODE", () => {
    const existing = report([result("urn:new", "Violation")]);
    expect(blockingViolations(existing, existing, touched)).toEqual([]);
  });

  it("blocks on a second failure under a key the pre-merge report held once", () => {
    const before = report([result("urn:new", "Violation")]);
    const after = report([
      result("urn:new", "Violation"),
      result("urn:new", "Violation", { value: "urn:second" }),
    ]);
    // Identity ignores `value`, so both results share a key and the budget is one.
    expect(blockingViolations(before, after, touched)).toHaveLength(1);
  });

  it("blocks on a DIFFERENT shape failing on an already-failing touched node", () => {
    expect(
      blockingViolations(
        report([result("urn:new", "Violation")]),
        report([
          result("urn:new", "Violation"),
          result("urn:new", "Violation", { sourceShape: "T" }),
        ]),
        touched,
      ).map((r) => r.sourceShape),
    ).toEqual(["T"]);
  });

  it("passes a clean report", () => {
    expect(blockingViolations(clean, clean, touched)).toEqual([]);
  });
});

describe("touchedNodes", () => {
  it("collects subjects and IRI objects, and never literals", () => {
    expect(
      touchedNodes([
        { s: iri("urn:a"), p: iri("urn:p"), o: iri("urn:b") },
        { s: iri("urn:a"), p: iri("urn:p"), o: lit("text") },
      ]),
    ).toEqual(new Set(["urn:a", "urn:b"]));
  });
});

/**
 * THE RULE THIS BLOCK EXISTS FOR (2026-07-31): a merge replays the ACCEPTED changes
 * and nothing else. Before it, `runMerge` replayed the whole branch delta — every quad
 * any change had staged, whatever the reviewer had decided — which made rejecting a
 * change cosmetic: its triples reached main regardless.
 */
const staged = (op: "add" | "del", o: string): StagedTriple => ({
  op,
  s: "urn:s",
  p: "urn:p",
  o: { type: "iri", value: o },
});

describe("acceptedDelta", () => {
  it("replays accepted changes only — pending and rejected stage nothing", () => {
    const delta = acceptedDelta([
      { seq: 0, status: "accepted", triples: [staged("add", "urn:kept")] },
      { seq: 1, status: "pending", triples: [staged("add", "urn:pending")] },
      { seq: 2, status: "rejected", triples: [staged("add", "urn:refused")] },
    ]);
    expect(delta.adds.map((t) => t.o.value)).toEqual(["urn:kept"]);
    expect(delta.dels).toEqual([]);
  });

  it("splits an accepted change's own adds from its dels", () => {
    const delta = acceptedDelta([
      {
        seq: 0,
        status: "accepted",
        triples: [staged("add", "urn:new"), staged("del", "urn:old")],
      },
    ]);
    expect(delta.adds.map((t) => t.o.value)).toEqual(["urn:new"]);
    expect(delta.dels.map((t) => t.o.value)).toEqual(["urn:old"]);
  });

  it("contributes nothing for an accepted change that recorded no delta", () => {
    expect(acceptedDelta([{ seq: 0, status: "accepted", triples: null }])).toEqual({
      adds: [],
      dels: [],
    });
  });
});

describe("disposition", () => {
  const changes = [
    { seq: 0, status: "accepted", triples: null },
    { seq: 1, status: "pending", triples: null },
    { seq: 2, status: "rejected", triples: null },
  ];

  it("carries every non-accepted change to the follow-up by default", () => {
    expect(disposition(changes)).toEqual({ reject: [], carry: [1, 2] });
  });

  it("rejects the named seqs in place and carries the rest", () => {
    expect(disposition(changes, [1])).toEqual({ reject: [1], carry: [2] });
  });

  it("never rejects or carries an accepted change, even when named", () => {
    expect(disposition(changes, [0, 1, 2])).toEqual({ reject: [1, 2], carry: [] });
  });
});

describe("mergeNotification", () => {
  it("says merged, with no mention of a follow-up when there isn't one", () => {
    const n = mergeNotification("Menu revamp");
    expect(n.title).toBe("“Menu revamp” merged into main");
    expect(n.body).toBe("Merged into main.");
  });

  it("names the follow-up proposal when changes were left behind", () => {
    const n = mergeNotification("Menu revamp", "Menu revamp — follow-up");
    expect(n.body).toBe(
      "Merged into main. Changes left behind moved to “Menu revamp — follow-up”.",
    );
  });
});

// Integration — skipped (not failed) when there is no database, e.g. in CI.
// §19.7 task 4: a merged quad must stop being shadowed by the reasoner's own
// preview graph (§7.5) — this is `replay()`'s one write to DERIVED_GRAPH.
describe.skipIf(!process.env.DATABASE_URL)(
  "replay() clears merged quads from DERIVED_GRAPH (Postgres)",
  () => {
    let tx: PoolClient;
    const ID = "derived-clear-probe";
    const BRANCH = `urn:weave:branch:${ID}`;
    const S = "https://ont.bellbird.coffee/system/derived-clear-probe";
    const P = "https://weave.io/ontology/note";
    const MERGER = "Gareth Williams";

    beforeEach(async () => {
      tx = await getPool().connect();
      await tx.query("BEGIN");
      const graphId = await internTerm(tx, iri(BRANCH));
      await tx.query(
        `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
       VALUES ($1, $2, 'Derived clear probe', 'Rod Sampera', 'Prove the clear', 'today')`,
        [ID, graphId],
      );
      await addProposalChange(
        ID,
        {
          entity: "Probe",
          kind: "system",
          tag: "ADD",
          note: "probe change",
          triples: [
            {
              op: "add" as const,
              s: `${S}/1`,
              p: P,
              o: { type: "literal" as const, value: "value 1" },
            },
          ],
        },
        tx,
      );
      // The merge takes accepted changes only (acceptedDelta); a pending change is
      // carried to a follow-up and never reaches main. Accept it the way a reviewer
      // would, or the merge has nothing to replay and DERIVED_GRAPH is never touched.
      await tx.query(
        `UPDATE proposal_change SET status = 'accepted' WHERE proposal_id = $1`,
        [ID],
      );
      // Seed the same quad in DERIVED_GRAPH, as a real derivation run would
      // have (run.ts writes derived_fact rows into main-graph runs' preview
      // graph too) — this is what merging the identical fact must clear.
      await addQuads(tx, DERIVED_GRAPH, [
        { s: iri(`${S}/1`), p: iri(P), o: lit("value 1") },
      ]);
    });

    afterEach(async () => {
      await tx.query("ROLLBACK");
      tx.release();
    });
    afterAll(async () => {
      await getPool().end();
    });

    // Every count is scoped to this probe's subjects: DERIVED_GRAPH and main are
    // shared with the seed and with suites that commit reasoner runs, so a whole-
    // graph count measures everyone else's quads too.
    const probe = (g: string, s: string) =>
      matchQuads(tx, { g: iri(g), s: iri(s) }, { limit: 10, offset: 0 });

    it("removes a merged quad from DERIVED_GRAPH", async () => {
      expect((await probe(DERIVED_GRAPH, `${S}/1`)).total).toBe(1);

      const result = await mergeProposal(ID, MERGER, {}, tx);
      expect(result?.merged).toBe(true);

      expect((await probe(DERIVED_GRAPH, `${S}/1`)).total).toBe(0);
      expect((await probe(MAIN_GRAPH, `${S}/1`)).total).toBe(1);
    });

    it("leaves an unrelated DERIVED_GRAPH quad alone", async () => {
      await addQuads(tx, DERIVED_GRAPH, [
        { s: iri(`${S}/unrelated`), p: iri(P), o: lit("still pending") },
      ]);
      await mergeProposal(ID, MERGER, {}, tx);
      expect((await probe(DERIVED_GRAPH, `${S}/unrelated`)).total).toBe(1);
      expect((await probe(DERIVED_GRAPH, `${S}/1`)).total).toBe(0);
    });
  },
);
