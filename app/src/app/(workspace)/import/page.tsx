"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Import route container: fetches the integrations slice (scan-source chips)
 * and open proposals (add-to-proposal select); the staged queue itself is
 * canned in the template until a BFF import slice exists.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { aiConfigured, ImportTemplate } from "@ui/templates/import/ImportTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";
import type { ProposalsResponse } from "@/lib/schemas/proposals";

export default function ImportPage() {
  const router = useRouter();
  // .SPEC.md §7 connect-key state: no connected provider → the AI half is paused.
  const modelsQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });
  const aiDisabled =
    modelsQuery.data !== undefined && !aiConfigured(modelsQuery.data.data.providers);

  const integrationsQuery = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api<IntegrationsResponse>("/api/v1/integrations"),
  });
  const proposalsQuery = useQuery({
    queryKey: ["proposals"],
    queryFn: () => api<ProposalsResponse>("/api/v1/proposals"),
  });

  if (integrationsQuery.isPending || proposalsQuery.isPending)
    return <LoadingPane label="Loading import sources" />;
  if (integrationsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(integrationsQuery.error)}
        onRetry={() => void integrationsQuery.refetch()}
      />
    );
  if (proposalsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(proposalsQuery.error)}
        onRetry={() => void proposalsQuery.refetch()}
      />
    );

  // Derived: the scan chips come from the slice's ingestSources, styled with
  // each integration's brand monogram/color; the select from open proposals.
  const { integrations, ingestSources } = integrationsQuery.data.data;
  const sources = ingestSources.map((name) => {
    const intg = integrations.find((i) => i.name === name);
    return {
      name,
      monogram: intg?.monogram ?? name.slice(0, 2),
      color: intg?.color ?? "var(--color-text-subtle)",
    };
  });
  const proposals = proposalsQuery.data.data.proposals
    .filter((p) => p.status !== "merged")
    .map((p) => ({ id: p.id, name: p.name }));

  return (
    <ImportTemplate
      sources={sources}
      proposals={proposals}
      aiDisabled={aiDisabled}
      onConnectKey={() => {
        router.push("/settings/models");
      }}
    />
  );
}
