"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Models & AI. The provider catalogue is a real query, and provider
 * add/test/remove are REAL writes: `onAddProvider`/`onRemoveProvider` both go
 * through POST /api/v1/models-config/key (the only key-storage path — apiKey
 * null disconnects), `onTestProvider` through POST /api/v1/models-config/test,
 * which probes the supplied key live and persists nothing. Model tiers and the
 * budget card stay template-local demo state — neither has a backing route
 * yet, and that gap is unrelated to the provider-drawer fix this container
 * makes real (.TASKS.md "Demo-local UI: wire to the BFF").
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsModelsTemplate } from "@ui/templates/settings/SettingsModelsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { SetKeyResponse, TestKeyResponse } from "@/lib/schemas/ask";
import type { ModelsConfig } from "@/lib/schemas/models";

import { useGates } from "../../useGates";

const MODELS_CONFIG_KEY = ["models-config"];

export default function SettingsModelsRoute() {
  const queryClient = useQueryClient();
  const gates = useGates();
  const query = useQuery({
    queryKey: MODELS_CONFIG_KEY,
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });

  const setKey = useMutation({
    mutationFn: ({ provider, apiKey }: { provider: string; apiKey: string | null }) =>
      api<SetKeyResponse>("/api/v1/models-config/key", {
        method: "POST",
        body: JSON.stringify({ provider, apiKey }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MODELS_CONFIG_KEY });
    },
  });

  const testKey = useMutation({
    mutationFn: ({ provider, apiKey }: { provider: string; apiKey: string }) =>
      api<TestKeyResponse>("/api/v1/models-config/test", {
        method: "POST",
        body: JSON.stringify({ provider, apiKey }),
      }),
  });

  if (query.isPending) return <LoadingPane label="Loading models & AI" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const { providers, tiers, budget } = query.data.data;

  return (
    <SettingsModelsTemplate
      providers={providers}
      tiers={tiers}
      budget={budget}
      gates={gates}
      onAddProvider={async (provider, apiKey) => {
        try {
          await setKey.mutateAsync({ provider, apiKey });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            detail: toProblem(err).detail ?? "Could not save the key.",
          };
        }
      }}
      onRemoveProvider={async (provider) => {
        try {
          await setKey.mutateAsync({ provider, apiKey: null });
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            detail: toProblem(err).detail ?? "Could not remove the provider.",
          };
        }
      }}
      onTestProvider={async (provider, apiKey) => {
        try {
          const res = await testKey.mutateAsync({ provider, apiKey });
          return res.data;
        } catch (err) {
          return {
            provider,
            status: "unreachable",
            detail: toProblem(err).detail ?? "Could not reach the provider.",
          };
        }
      }}
    />
  );
}
