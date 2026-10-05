"use client";

import { createContext, useContext, useEffect } from "react";

import type { ExploreStats } from "@ui/templates/explore/ExploreTemplate";

/**
 * ExploreStatsBridge — carries the Explore canvas's live (optimistic-add
 * inclusive) stats up to the Topbar, which is a sibling of the route's
 * `{children}` slot under `WorkspaceChrome`, not an ancestor of it. Modelled
 * on the codebase's one other Context, `ToastProvider`
 * (src/ui/organisms/feedback/ToastProvider.tsx).
 *
 * Deliberately narrow: this is the only cross-sibling data the header refit
 * needs. The New-entity/New-relationship triggers go the other way (Topbar →
 * Explore) and reuse the existing `?select=`-style query-param convention
 * instead (see explore/page.tsx), so no second Context was needed for those.
 */
const ExploreStatsContext = createContext<(stats: ExploreStats | undefined) => void>(
  () => undefined,
);

export const ExploreStatsProvider = ExploreStatsContext.Provider;

/** Reports `stats` up to the Topbar for as long as the caller stays mounted. */
export function useReportExploreStats(stats: ExploreStats | undefined): void {
  const report = useContext(ExploreStatsContext);
  useEffect(() => {
    report(stats);
    return () => {
      report(undefined);
    };
  }, [stats, report]);
}
