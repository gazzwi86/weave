// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { StagedTriple } from "../schemas/proposals";
import type { ValidationReport, ValidationResult } from "../shacl";

import {
  acceptedDelta,
  blockingViolations,
  disposition,
  mergeNotification,
  touchedNodes,
} from "./merge";
import { iri, lit } from "./triples";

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
