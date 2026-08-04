import { describe, expect, it } from "vitest";

import type { CqResult } from "@/lib/schemas/competency";

import { answeredScore, failuresFirst } from "./questionsDerive";

const result = (over: Partial<CqResult>): CqResult => ({
  id: "cq-x",
  question: "?",
  passed: false,
  inert: false,
  expected: "true",
  got: "",
  ...over,
});

describe("answeredScore", () => {
  it("computes the answered score and orders failures first", () => {
    const results = [
      result({ id: "cq-pass", question: "Zebra passes", passed: true }),
      result({ id: "cq-fail", question: "Alpha fails", passed: false, inert: false }),
      result({ id: "cq-inert", question: "Middle inert", passed: false, inert: true }),
    ];
    expect(answeredScore(results)).toEqual({ passed: 1, total: 3 });
    expect(failuresFirst(results).map((r) => r.id)).toEqual([
      "cq-inert",
      "cq-fail",
      "cq-pass",
    ]);
  });

  it("is empty over no results", () => {
    expect(answeredScore([])).toEqual({ passed: 0, total: 0 });
    expect(failuresFirst([])).toEqual([]);
  });

  it("breaks ties within a rank alphabetically by question", () => {
    const results = [
      result({ id: "cq-b", question: "B fails", passed: false }),
      result({ id: "cq-a", question: "A fails", passed: false }),
    ];
    expect(failuresFirst(results).map((r) => r.id)).toEqual(["cq-a", "cq-b"]);
  });
});
