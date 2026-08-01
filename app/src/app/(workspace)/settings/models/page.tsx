"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Settings → Models & AI. The provider catalogue is a real query, and provider
 * add/test/remove are REAL writes: `onAddProvider`/`onRemoveProvider` both go
 * through POST /api/v1/models-config/key (the only key-storage path — apiKey
 * null disconnects), `onTestProvider` through POST /api/v1/models-config/test,
 * which probes the supplied key live and persists nothing. Tier pickers are
 * real too: `onSaveTiers` → POST /api/v1/models-config/tiers, options being
 * the models connected providers offer. So are the budget policy
 * (`onSaveBudget` → POST .../budget) and per-model prices (`onSavePrices` →
 * POST .../prices); the spend the card renders is DERIVED from the call ledger
 * (0022) and is a read, never a field. Nothing on this page is demo state.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { SettingsModelsTemplate } from "@ui/templates/settings/SettingsModelsTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { SetKeyResponse, TestKeyResponse } from "@/lib/schemas/ask";
import type {
  ModelsConfig,
  SetBudgetRequest,
  SetPricesRequest,
} from "@/lib/schemas/models";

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
    // An empty apiKey from the drawer means "connect keyless" — the schema
    // spells that as an OMITTED field, null stays "disconnect".
    mutationFn: ({
      provider,
      apiKey,
      baseUrl,
    }: {
      provider: string;
      apiKey: string | null;
      baseUrl?: string;
    }) =>
      api<SetKeyResponse>("/api/v1/models-config/key", {
        method: "POST",
        body: JSON.stringify({ provider, ...(apiKey === "" ? {} : { apiKey }), baseUrl }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MODELS_CONFIG_KEY });
    },
  });

  const testKey = useMutation({
    mutationFn: ({
      provider,
      apiKey,
      baseUrl,
    }: {
      provider: string;
      apiKey: string;
      baseUrl?: string;
    }) =>
      api<TestKeyResponse>("/api/v1/models-config/test", {
        method: "POST",
        body: JSON.stringify({ provider, ...(apiKey === "" ? {} : { apiKey }), baseUrl }),
      }),
  });

  const saveTiers = useMutation({
    mutationFn: (next: { high: string; fast: string }) =>
      api<{ high: string; fast: string }>("/api/v1/models-config/tiers", {
        method: "POST",
        body: JSON.stringify(next),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MODELS_CONFIG_KEY });
    },
  });

  const saveBudget = useMutation({
    mutationFn: (next: SetBudgetRequest) =>
      api<SetBudgetRequest>("/api/v1/models-config/budget", {
        method: "POST",
        body: JSON.stringify(next),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MODELS_CONFIG_KEY });
    },
  });

  const savePrices = useMutation({
    mutationFn: (prices: SetPricesRequest["prices"]) =>
      api<SetPricesRequest>("/api/v1/models-config/prices", {
        method: "POST",
        body: JSON.stringify({ prices }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MODELS_CONFIG_KEY });
    },
  });

  if (query.isPending) return <LoadingPane label="Loading models & AI" />;
  if (query.isError)
    return (
      <ErrorPane problem={toProblem(query.error)} onRetry={() => void query.refetch()} />
    );

  const { providers, tiers, budget, prices } = query.data.data;

  return (
    <SettingsModelsTemplate
      providers={providers}
      tiers={tiers}
      budget={budget}
      prices={prices}
      gates={gates}
      onAddProvider={async (provider, apiKey, baseUrl) => {
        try {
          const res = await setKey.mutateAsync({ provider, apiKey, baseUrl });
          return { ok: true, modelCount: res.data.modelCount };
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
      onTestProvider={async (provider, apiKey, baseUrl) => {
        try {
          const res = await testKey.mutateAsync({ provider, apiKey, baseUrl });
          return res.data;
        } catch (err) {
          return {
            provider,
            status: "unreachable",
            detail: toProblem(err).detail ?? "Could not reach the provider.",
          };
        }
      }}
      onSaveTiers={async (next) => {
        try {
          await saveTiers.mutateAsync(next);
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            detail: toProblem(err).detail ?? "Could not save the model tiers.",
          };
        }
      }}
      onSaveBudget={async (next) => {
        try {
          await saveBudget.mutateAsync(next);
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            detail: toProblem(err).detail ?? "Could not save the budget.",
          };
        }
      }}
      onSavePrices={async (prices) => {
        try {
          await savePrices.mutateAsync([...prices]);
          return { ok: true };
        } catch (err) {
          return {
            ok: false,
            detail: toProblem(err).detail ?? "Could not save the model prices.",
          };
        }
      }}
    />
  );
}
