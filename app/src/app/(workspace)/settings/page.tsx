"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → General: GET/PATCH /api/v1/settings/workspace (src/lib/store/
 * settings.ts's `workspaceSlice`/`updateWorkspace`, backed by Better Auth's
 * organization row). Gated by useGates() — an Owner edits, anyone else sees
 * the fields with a stated reason (server boundary: settings:manage).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  SettingsGeneralTemplate,
  type WorkspaceSettings,
} from "@ui/templates/settings/SettingsGeneralTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { Workspace } from "@/lib/schemas/workspace";

import { useGates } from "../useGates";

export default function SettingsGeneralRoute() {
  const gates = useGates();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["settings", "workspace"],
    queryFn: () => api<Workspace>("/api/v1/settings/workspace"),
  });

  const saveMutation = useMutation({
    mutationFn: (next: WorkspaceSettings) =>
      api<Workspace>("/api/v1/settings/workspace", {
        method: "PATCH",
        body: JSON.stringify(next),
      }),
    onSuccess: (res) => {
      queryClient.setQueryData(["settings", "workspace"], res);
    },
  });

  if (query.isPending) return <LoadingPane label="Loading workspace settings" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  return (
    <SettingsGeneralTemplate
      workspace={query.data.data}
      gates={gates}
      onSave={(next) => {
        saveMutation.mutate(next);
      }}
    />
  );
}
