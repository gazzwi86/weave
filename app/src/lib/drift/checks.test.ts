// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";

import { RDFS, W } from "../store/triples";

import { checkStale, daysAgo } from "./checks";

const NOW = new Date("2026-07-30T12:00:00Z");

// checkStale runs one query (NODES_SQL) and pivots on its own JS afterwards —
// the fake just needs to hand back the aggregated rows the real SQL would.
const executorWith = (
  rows: { iri: string; v: Partial<Record<string, string>> }[],
): Executor => ({ query: () => Promise.resolve({ rows }) }) as unknown as Executor;

describe("daysAgo", () => {
  it("reads the relative shapes the seed actually uses", () => {
    expect(daysAgo("Today", NOW)).toBe(0);
    expect(daysAgo("Yesterday", NOW)).toBe(1);
    expect(daysAgo("2h ago", NOW)).toBeCloseTo(2 / 24, 5);
    expect(daysAgo("5d ago", NOW)).toBe(5);
  });

  it("reads a short month-day date, assuming this year unless that's future", () => {
    expect(daysAgo("Jul 18", NOW)).toBeGreaterThan(12);
    expect(daysAgo("Jul 18", NOW)).toBeLessThan(13);
    // "Aug 01" relative to a "now" of Jul 30 would be in the future this year —
    // read as last year's Aug 01 instead.
    expect(daysAgo("Aug 01", NOW)).toBeGreaterThan(300);
  });

  it("does not treat an unrecognised shape as fresh", () => {
    expect(daysAgo("Q3", NOW)).toBeNull();
    expect(daysAgo("2026-07-18", NOW)).toBeNull();
  });
});

describe("checkStale", () => {
  it("flags a node with no weave:updated at all", async () => {
    const x = executorWith([{ iri: "b:node/a", v: { [`${RDFS}label`]: "A" } }]);
    const findings = await checkStale(90, x);
    expect(findings).toEqual([
      {
        kind: "stale",
        subjectIri: "b:node/a",
        detail: "A carries no weave:updated value",
        sentence: "A has no recorded update date.",
      },
    ]);
  });

  it("flags a weave:updated value this check cannot parse as a date", async () => {
    const x = executorWith([
      { iri: "b:node/b", v: { [`${W}nodeId`]: "node-b", [`${W}updated`]: "Q3" } },
    ]);
    const findings = await checkStale(90, x);
    expect(findings).toHaveLength(1);
    expect(findings[0].subjectIri).toBe("b:node/b");
    // Falls back to nodeId when there's no rdfs:label.
    expect(findings[0].detail).toContain("node-b");
    expect(findings[0].sentence).toContain('"Q3"');
  });

  it("flags a weave:updated value older than maxDays", async () => {
    const x = executorWith([{ iri: "b:node/c", v: { [`${W}updated`]: "200d ago" } }]);
    const findings = await checkStale(90, x);
    expect(findings).toHaveLength(1);
    // Falls back to the bare IRI when there's neither label nor nodeId.
    expect(findings[0].detail).toContain("b:node/c");
    expect(findings[0].sentence).toBe("b:node/c has not been updated in over 90 days.");
  });

  it("does not flag a weave:updated value within maxDays", async () => {
    const x = executorWith([
      { iri: "b:node/d", v: { [`${RDFS}label`]: "D", [`${W}updated`]: "5d ago" } },
    ]);
    expect(await checkStale(90, x)).toEqual([]);
  });
});
