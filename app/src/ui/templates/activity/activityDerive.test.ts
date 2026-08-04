import { describe, expect, it } from "vitest";

import activityJson from "@seed/data/activity.json";
import type { ProvAgent } from "@ui/organisms/ledger/LedgerTable";

import {
  agentKind,
  axisLabels,
  deriveActivityStats,
  deriveAgentBars,
  deriveRuns,
  type TimelineEntry,
} from "./activityDerive";

const AGENTS = activityJson.agents as Record<string, ProvAgent>;
const ITEMS = activityJson.log as unknown as readonly TimelineEntry[];

describe("agentKind", () => {
  it("classifies person / ai / mcp", () => {
    expect(agentKind({ initials: "GW", type: "Person" })).toBe("person");
    expect(agentKind({ initials: "AI", type: "SoftwareAgent" })).toBe("ai");
    expect(agentKind({ initials: "CD", type: "SoftwareAgent", mcp: true })).toBe("mcp");
  });
});

describe("deriveActivityStats", () => {
  it("splits by agent kind and sums to the total", () => {
    const stats = deriveActivityStats(ITEMS, AGENTS);
    expect(stats.total).toBe(ITEMS.length);
    expect(stats.human + stats.ai + stats.mcp).toBe(stats.total);
    expect(stats.merged).toBe(ITEMS.filter((e) => e.type === "merge").length);
    expect(stats.entitiesTouched).toBeGreaterThan(0);
  });

  it("treats an entry whose agent id is missing from the map as an unknown person", () => {
    const entry = {
      id: "x1",
      activity: "did a thing",
      type: "edit",
      agent: "ghost-agent",
      when: "Just now",
      date: "2026-07-20",
      used: [],
      generated: ["e1"],
    };
    const stats = deriveActivityStats([entry], {});
    expect(stats.human).toBe(1);
    expect(stats.ai).toBe(0);
  });
});

describe("deriveAgentBars", () => {
  it("counts per agent, busiest first", () => {
    const bars = deriveAgentBars(ITEMS, AGENTS);
    expect(bars.reduce((s, b) => s + b.count, 0)).toBe(ITEMS.length);
    for (let i = 1; i < bars.length; i++)
      expect(bars[i - 1]?.count ?? 0).toBeGreaterThanOrEqual(bars[i]?.count ?? 0);
  });
});

describe("deriveRuns", () => {
  it("derives runs from reasoning activities only", () => {
    const runs = deriveRuns(ITEMS);
    expect(runs).toHaveLength(ITEMS.filter((e) => e.type === "reasoning").length);
    const first = runs[0];
    expect(first.profile).toBe("corpus advisor");
    expect(first.scope).toBe("v14");
    expect(first.inferred).toBe(5);
  });

  const entry = (over: Partial<TimelineEntry> = {}): TimelineEntry => ({
    id: "r1",
    activity: "Corpus advisor · reasoning run",
    type: "reasoning",
    agent: "ai-1",
    when: "Just now",
    date: "2026-07-20",
    used: ["v14"],
    generated: ["5"],
    day: 0,
    dayFraction: 0,
    ...over,
  });

  it("falls back to the whole activity string when it has no '·' separator", () => {
    const [run] = deriveRuns([entry({ activity: "reasoning run" })]);
    expect(run.profile).toBe("reasoning run");
  });

  it("falls back to '—' scope when nothing was used", () => {
    const [run] = deriveRuns([entry({ used: [] })]);
    expect(run.scope).toBe("—");
  });

  it("falls back to 0 inferred when the generated count doesn't parse", () => {
    const [run] = deriveRuns([entry({ generated: ["not-a-number"] })]);
    expect(run.inferred).toBe(0);
  });

  it("falls back to 0 inferred when nothing was generated", () => {
    const [run] = deriveRuns([entry({ generated: [] })]);
    expect(run.inferred).toBe(0);
  });

  // lib/reason's derivation runs (run.ts) write the SAME label/used/generated
  // shape as an insights run, just with a different label prefix — this is
  // what THE LAW fix above documents: deriveRuns does not (and should not)
  // distinguish the two producers. Written against the exact row run.ts's
  // recordActivity call produces; it was already green before this test was
  // added, because deriveRuns is fully generic over the '·'-separated label
  // convention — there was no behaviour here for a reasoner row to break.
  it("records a reasoning activity row the runs page can derive", () => {
    const [run] = deriveRuns([
      entry({
        activity: "Derivation run · urn:weave:graph:main",
        used: ["urn:weave:graph:main"],
        generated: ["7 derived fact(s)"],
      }),
    ]);
    expect(run.profile).toBe("urn:weave:graph:main");
    expect(run.scope).toBe("urn:weave:graph:main");
    expect(run.inferred).toBe(7);
  });
});

describe("axisLabels", () => {
  it("labels seven days from the range start", () => {
    const labels = axisLabels("2026-07-17");
    expect(labels).toHaveLength(7);
    expect(labels[0]).toBe("Jul 17");
    expect(labels[6]).toBe("Jul 23");
  });
});
