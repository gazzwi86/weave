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
});

describe("axisLabels", () => {
  it("labels seven days from the range start", () => {
    const labels = axisLabels("2026-07-17");
    expect(labels).toHaveLength(7);
    expect(labels[0]).toBe("Jul 17");
    expect(labels[6]).toBe("Jul 23");
  });
});
