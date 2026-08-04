"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

/**
 * `/governance` is deleted (Phase 3a) — Statements/Checks moved to `/rules`,
 * Documents moved to Import's Documents tab. This page is a redirect only,
 * kept so a bookmarked or shared `/governance` link still lands somewhere
 * sensible. `redirectTargetForGovernance` is pure and exported so the
 * redirect table is unit-testable without a router.
 */
export function redirectTargetForGovernance(params: URLSearchParams): string {
  const tab = params.get("tab");
  if (tab === "rules" || tab === "statements") {
    const axiomTab = tab === "rules" ? "checks" : "statements";
    const ruleId = params.get("rule");
    const qs = new URLSearchParams({ tab: axiomTab });
    if (ruleId !== null) qs.set("axiom", ruleId);
    return `/rules?${qs.toString()}`;
  }
  // Bare /governance and ?tab=docs both land on Import's Documents tab — a
  // document now enters the system in exactly one place.
  return "/import?tab=docs";
}

function GovernanceRedirectContainer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const target = redirectTargetForGovernance(searchParams);
  useEffect(() => {
    router.replace(target);
  }, [router, target]);
  return null;
}

export default function GovernancePage() {
  return (
    <Suspense>
      <GovernanceRedirectContainer />
    </Suspense>
  );
}
