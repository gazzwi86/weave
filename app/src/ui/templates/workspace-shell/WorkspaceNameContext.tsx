"use client";

import { createContext, useContext } from "react";

/**
 * WorkspaceNameContext — the workspace's display name (Better Auth's
 * `organization.name`, Settings → General's own source), fetched once by
 * `WorkspaceChrome` (layout.tsx) and read by any route that used to hardcode
 * "Bellbird Coffee". `undefined` while the fetch is in flight — callers fall
 * back to a generic label rather than blocking on it.
 */
const WorkspaceNameContext = createContext<string | undefined>(undefined);

export const WorkspaceNameProvider = WorkspaceNameContext.Provider;

export function useWorkspaceName(): string | undefined {
  return useContext(WorkspaceNameContext);
}

/**
 * `useWorkspaceName` with the shared "still loading" fallback baked in — one
 * hook call per route instead of a local `?? "This workspace"`, so the
 * nullish-coalescing branch doesn't count against each container's own
 * cyclomatic complexity budget.
 */
export function useWorkspaceNameOrFallback(): string {
  return useWorkspaceName() ?? "This workspace";
}
