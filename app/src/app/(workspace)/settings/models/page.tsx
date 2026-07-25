"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Models & AI: one query against the models-config slice. Provider
 * add/delete and card saves are template-local demo state — the slice is
 * read-only; the OpenAI row stays as the standing invalid-key demo.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsModelsTemplate } from "@ui/templates/settings/SettingsModelsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ModelsConfig } from "@/lib/schemas/models";


export default function SettingsModelsRoute() {
  const query = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });

  if (query.isPending) return <LoadingPane label="Loading models & AI" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const { providers, tiers, budget } = query.data.data;
  return <SettingsModelsTemplate providers={providers} tiers={tiers} budget={budget} />;
}
