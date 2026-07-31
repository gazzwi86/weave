import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ExploreStats } from "@ui/templates/explore/ExploreTemplate";

import { ExploreStatsProvider, useReportExploreStats } from "./ExploreStatsBridge";

/**
 * ExploreStatsBridge carries Explore's live stats up to a sibling (the
 * Topbar) via Context, since neither is an ancestor of the other. The
 * contract under test: mounting reports the stats once, unmounting (or a
 * stats change) reports again — the cleanup path is what stops a stale KPI
 * strip lingering after the canvas unmounts.
 */

const STATS: ExploreStats = { entities: 3, relations: 2, violations: 0, warnings: 1 };

describe("useReportExploreStats", () => {
  it("reports the stats to the provided callback on mount", () => {
    const report = vi.fn();
    renderHook(() => useReportExploreStats(STATS), {
      wrapper: ({ children }) => (
        <ExploreStatsProvider value={report}>{children}</ExploreStatsProvider>
      ),
    });
    expect(report).toHaveBeenCalledWith(STATS);
  });

  it("reports undefined on unmount, so a departed canvas does not leave a stale KPI strip", () => {
    const report = vi.fn();
    const { unmount } = renderHook(() => useReportExploreStats(STATS), {
      wrapper: ({ children }) => (
        <ExploreStatsProvider value={report}>{children}</ExploreStatsProvider>
      ),
    });
    report.mockClear();
    unmount();
    expect(report).toHaveBeenCalledWith(undefined);
  });

  it("re-reports when stats change while mounted", () => {
    const report = vi.fn();
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <ExploreStatsProvider value={report}>{children}</ExploreStatsProvider>
    );
    const { rerender } = renderHook(({ stats }) => useReportExploreStats(stats), {
      wrapper: Wrapper,
      initialProps: { stats: STATS },
    });
    report.mockClear();
    const next = { ...STATS, entities: 4 };
    rerender({ stats: next });
    expect(report).toHaveBeenCalledWith(next);
  });

  it("does nothing observable without a provider — the default no-op callback", () => {
    // No throw is the assertion: the default context value is a no-op function.
    expect(() => {
      const { unmount } = renderHook(() => useReportExploreStats(STATS));
      unmount();
    }).not.toThrow();
  });
});
