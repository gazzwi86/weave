"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Integrations: one query against the integrations slice; connect/
 * manage/disconnect flows are template-local demo state (read-only slice).
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsIntegrationsTemplate } from "@ui/templates/settings/SettingsIntegrationsTemplate";

import { useGates } from "../../useGates";
import { useWorkspaceNameOrFallback } from "@ui/templates/workspace-shell/WorkspaceNameContext";

import { api, toProblem } from "@/lib/api/client";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";

export default function SettingsIntegrationsRoute() {
  const gates = useGates();
  const workspaceName = useWorkspaceNameOrFallback();
  const query = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api<IntegrationsResponse>("/api/v1/integrations"),
  });

  if (query.isPending) return <LoadingPane label="Loading integrations" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  return (
    <SettingsIntegrationsTemplate
      workspaceName={workspaceName}
      integrations={query.data.data.integrations}
      gates={gates}
    />
  );
}
