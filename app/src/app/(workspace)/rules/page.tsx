"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Rules route container (Phase 3a, replaced the deleted /governance page):
 * the governance slice still drives it — the API stays named `governance`,
 * only the UI moved (no new API routes is a stated non-goal). The
 * explore-graph slice supplies kind/entity meta (humanised pickers, target
 * hues, statement entity chips). Only the primary slice gates the page — meta
 * slices degrade gracefully. useSearchParams (the ?tab=/?axiom= deep link)
 * needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { AxiomsTemplate, aiConfigured } from "@ui/templates/axioms/AxiomsTemplate";
import {
  entityLookup,
  kindColors,
  kindOptionGroups,
  tabFromParam,
  type RuleForm,
} from "@ui/templates/axioms/axiomsDerive";

import { api, toProblem } from "@/lib/api/client";
import type {
  GovernanceResponse,
  NewStatement,
  Rule,
  RuleDraftResponse,
  Statement,
  StatementPatch,
} from "@/lib/schemas/governance";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { DerivationRunEnqueued } from "@/lib/schemas/reason";

import { useGates } from "../useGates";

function RulesContainer() {
  const router = useRouter();
  const gates = useGates();
  const queryClient = useQueryClient();
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["governance"] });
  const searchParams = useSearchParams();
  const initialTab = tabFromParam(searchParams.get("tab"));
  const newRuleToken = searchParams.get("newRule") ?? undefined;
  // Deep link from e.g. the Versions page's compliance chip/preflight row —
  // ?tab=checks&axiom=<shapeId> pre-expands that shape's fails.
  const axiomParam = searchParams.get("axiom") ?? undefined;
  // §19.7 task 6: "Edit rule and re-preview" (DerivationsPanel) lands here
  // with `&repreview=1` — once the rule commits, start a fresh derivation
  // run over it and land back on the Derivations tab already viewing it,
  // instead of leaving the reviewer to start the run by hand.
  const repreview = searchParams.get("repreview") === "1";

  const commitRule = useMutation({
    mutationFn: (form: RuleForm) =>
      api("/api/v1/governance/rule", {
        method: "POST",
        body: JSON.stringify({
          id: form.name,
          targetKindId: form.targetKindId,
          targetLabel: form.targetLabel,
          path: form.path,
          constraintType: form.constraintType,
          severity: form.severity,
          message: form.message,
        }),
      }),
    onSuccess: async () => {
      invalidate();
      if (!repreview) return;
      const enqueued = await api<DerivationRunEnqueued>("/api/v1/derivations/runs", {
        method: "POST",
      });
      void queryClient.invalidateQueries({ queryKey: ["derivation-runs"] });
      router.push(`/rules?tab=derivations&run=${encodeURIComponent(enqueued.data.id)}`);
    },
  });
  const retireRule = useMutation({
    mutationFn: (rule: Rule) =>
      api(`/api/v1/governance/rule/${encodeURIComponent(rule.id)}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  const createStatement = useMutation({
    mutationFn: (form: NewStatement) =>
      api("/api/v1/governance/statement", {
        method: "POST",
        body: JSON.stringify(form),
      }),
    onSuccess: invalidate,
  });
  const saveStatement = useMutation({
    mutationFn: ({ name, patch }: { name: string; patch: StatementPatch }) =>
      api(`/api/v1/governance/statement/${encodeURIComponent(name)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: invalidate,
  });
  const deleteStatement = useMutation({
    mutationFn: (statement: Statement) =>
      api(`/api/v1/governance/statement/${encodeURIComponent(statement.name)}`, {
        method: "DELETE",
      }),
    onSuccess: invalidate,
  });

  const governanceQuery = useQuery({
    queryKey: ["governance"],
    queryFn: () => api<GovernanceResponse>("/api/v1/governance"),
  });
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  // .SPEC.md §7 connect-key state: no connected provider → drafting pauses and
  // says so; authoring a shape by hand keeps working.
  const modelsQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });

  if (governanceQuery.isPending) return <LoadingPane label="Loading rules" />;
  if (governanceQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(governanceQuery.error)}
        onRetry={() => void governanceQuery.refetch()}
      />
    );

  const slice = governanceQuery.data.data;
  const graph = graphQuery.data?.data;
  return (
    <AxiomsTemplate
      gates={gates}
      onDraftRule={async (description) =>
        (
          await api<RuleDraftResponse>("/api/v1/governance/rule-draft", {
            method: "POST",
            body: JSON.stringify({ description }),
          })
        ).data
      }
      aiDisabled={
        modelsQuery.data !== undefined && !aiConfigured(modelsQuery.data.data.providers)
      }
      onConnectKey={() => {
        router.push("/settings/models");
      }}
      onCommitRule={async (form) => {
        await commitRule.mutateAsync(form);
      }}
      onRetireRule={async (rule) => {
        await retireRule.mutateAsync(rule);
      }}
      onCreateStatement={async (form) => {
        await createStatement.mutateAsync(form);
      }}
      onSaveStatement={async (name, patch) => {
        await saveStatement.mutateAsync({ name, patch });
      }}
      onDeleteStatement={async (statement) => {
        await deleteStatement.mutateAsync(statement);
      }}
      documents={slice.documents}
      statements={slice.statements}
      rules={slice.rules}
      decisionQueue={slice.decisionQueue}
      singlePointsOfFailure={slice.singlePointsOfFailure}
      kindGroups={graph === undefined ? [] : kindOptionGroups(graph)}
      kindColors={graph === undefined ? {} : kindColors(graph)}
      entities={graph === undefined ? {} : entityLookup(graph)}
      initialTab={initialTab}
      initialRule={axiomParam}
      openNewRuleToken={newRuleToken}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
    />
  );
}

export default function RulesPage() {
  return (
    <Suspense>
      <RulesContainer />
    </Suspense>
  );
}
