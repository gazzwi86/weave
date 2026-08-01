"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Governance route container: the governance slice drives the page; the
 * explore-graph slice supplies kind/entity meta (humanised pickers, target
 * hues, {{ent:…}} chips); the five policy-doc wiki pages are fetched from the
 * wiki BFF (W2: documents ARE wiki pages). Only the primary slice gates the
 * page — meta slices degrade gracefully. useSearchParams (the ?tab= deep link)
 * needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  aiConfigured,
  GovernanceTemplate,
  type GovTab,
} from "@ui/templates/governance/GovernanceTemplate";
import {
  entityLookup,
  kindColors,
  kindOptionGroups,
  wikiPathForDoc,
  type RuleForm,
} from "@ui/templates/governance/governanceDerive";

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
import type { WikiPage } from "@/lib/schemas/wiki";

import { useGates } from "../useGates";

/** Fetch each document's wiki page; a 404 (no page yet) is a valid absence. */
async function fetchDocPages(
  documents: GovernanceResponse["documents"],
): Promise<Partial<Record<string, WikiPage>>> {
  const entries = await Promise.all(
    documents.map(async (doc) => {
      try {
        const page = await api<WikiPage>(`/api/v1/wiki/${wikiPathForDoc(doc.name)}`);
        return [doc.name, page.data] as const;
      } catch {
        return [doc.name, undefined] as const;
      }
    }),
  );
  return Object.fromEntries(entries.filter(([, page]) => page !== undefined));
}

const TABS: readonly GovTab[] = ["docs", "statements", "rules"];

function GovernanceContainer() {
  const router = useRouter();
  const gates = useGates();
  const queryClient = useQueryClient();
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["governance"] });
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const initialTab = TABS.find((t) => t === tabParam);
  const newRuleToken = searchParams.get("newRule") ?? undefined;
  // Deep link from e.g. the Versions page's compliance chip/preflight row —
  // ?tab=rules&rule=<shapeId> pre-expands that shape's fails.
  const ruleParam = searchParams.get("rule") ?? undefined;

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
    onSuccess: invalidate,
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
  const documents = governanceQuery.data?.data.documents;
  // .SPEC.md §7 connect-key state: no connected provider → drafting pauses and
  // says so; authoring a shape by hand keeps working.
  const modelsQuery = useQuery({
    queryKey: ["models-config"],
    queryFn: () => api<ModelsConfig>("/api/v1/models-config"),
  });
  const pagesQuery = useQuery({
    queryKey: ["governance-doc-pages"],
    queryFn: () => fetchDocPages(documents ?? []),
    enabled: documents !== undefined,
  });

  if (governanceQuery.isPending) return <LoadingPane label="Loading governance" />;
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
    <GovernanceTemplate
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
      stats={slice.stats}
      kindGroups={graph === undefined ? [] : kindOptionGroups(graph)}
      kindColors={graph === undefined ? {} : kindColors(graph)}
      entities={graph === undefined ? {} : entityLookup(graph)}
      docPages={pagesQuery.data ?? {}}
      initialTab={initialTab}
      initialRule={ruleParam}
      openNewRuleToken={newRuleToken}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
      onOpenWikilink={(path) => {
        router.push(`/wiki?page=${encodeURIComponent(path)}`);
      }}
      onEditDocument={(docName) => {
        router.push(`/wiki?page=${encodeURIComponent(wikiPathForDoc(docName))}`);
      }}
    />
  );
}

export default function GovernancePage() {
  return (
    <Suspense>
      <GovernanceContainer />
    </Suspense>
  );
}
