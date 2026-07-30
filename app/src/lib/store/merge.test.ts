// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ValidationReport, ValidationResult } from "../shacl";

import { blockingViolations, touchedNodes } from "./merge";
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
