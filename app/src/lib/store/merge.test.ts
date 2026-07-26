// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ValidationReport, ValidationResult } from "../shacl";

import { blockingViolations, touchedNodes } from "./merge";
import { iri, lit } from "./triples";

const result = (
  focusNode: string,
  resultSeverity: ValidationResult["resultSeverity"],
): ValidationResult => ({
  focusNode,
  resultPath: "urn:p",
  inversePath: false,
  value: null,
  resultSeverity,
  sourceShape: "S",
  sourceConstraintComponent: "sh:MinCountConstraintComponent",
  resultMessage: "m",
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

  it("blocks on a Violation the merge introduced", () => {
    expect(
      blockingViolations(report([result("urn:new", "Violation")]), touched),
    ).toHaveLength(1);
  });

  it("does not block on a Warning — severity is the gate/warning split", () => {
    expect(blockingViolations(report([result("urn:new", "Warning")]), touched)).toEqual(
      [],
    );
    expect(blockingViolations(report([result("urn:new", "Info")]), touched)).toEqual([]);
  });

  it("does not block on a pre-existing Violation the merge never touched", () => {
    expect(
      blockingViolations(report([result("urn:other", "Violation")]), touched),
    ).toEqual([]);
  });

  it("passes a clean report", () => {
    expect(blockingViolations(report([]), touched)).toEqual([]);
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
