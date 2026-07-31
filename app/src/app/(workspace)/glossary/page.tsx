"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Glossary route container: the glossary slice (terms + derived coverage
 * gaps) gates the page; the explore-graph slice supplies entity display meta
 * (names, kind hues/labels) and the coverage denominator — it degrades to
 * plain chips and a gap-count denominator if it fails (chaos!).
 *
 * The activity and interviews slices feed the drawer's sign-off evidence: the
 * PROV-O record behind a term and, where one exists, its confidence score. Both
 * are secondary — if they fail the drawer says there is no record, which is the
 * honest reading of "the BFF could not tell us".
 *
 * useSearchParams (the ?newTerm= token) needs a Suspense boundary to prerender.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import {
  GlossaryTemplate,
  type GlossaryEntityRef,
} from "@ui/templates/glossary/GlossaryTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ActivityResponse } from "@/lib/schemas/activity";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { InterviewsResponse } from "@/lib/schemas/interviews";
import type { GlossaryResponse, NewTerm, UpdateTerm } from "@/lib/schemas/terms";

import { useGates } from "../useGates";

function GlossaryContainer() {
  const router = useRouter();
  const gates = useGates();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const newTermToken = searchParams.get("newTerm") ?? undefined;
  const glossaryQuery = useQuery({
    queryKey: ["glossary"],
    queryFn: () => api<GlossaryResponse>("/api/v1/glossary"),
  });
  // "+ New term" — always lands unconfirmed; the route 409s on a duplicate name.
  const createTerm = useMutation({
    mutationFn: (body: NewTerm) =>
      api("/api/v1/glossary/terms", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["glossary"] }),
  });
  const updateTerm = useMutation({
    mutationFn: ({ name, body }: { name: string; body: UpdateTerm }) =>
      api(`/api/v1/glossary/terms/${encodeURIComponent(name)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["glossary"] }),
  });
  const deleteTerm = useMutation({
    mutationFn: (name: string) =>
      api(`/api/v1/glossary/terms/${encodeURIComponent(name)}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["glossary"] }),
  });
  // A Steward's sign-off — unconfirmed → published.
  const confirmTerm = useMutation({
    mutationFn: (name: string) =>
      api(`/api/v1/glossary/terms/${encodeURIComponent(name)}/confirm`, {
        method: "PATCH",
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["glossary"] }),
  });
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  const activityQuery = useQuery({
    queryKey: ["activity"],
    queryFn: () => api<ActivityResponse>("/api/v1/activity"),
  });
  const interviewsQuery = useQuery({
    queryKey: ["interviews"],
    queryFn: () => api<InterviewsResponse>("/api/v1/interviews"),
  });

  if (glossaryQuery.isPending) return <LoadingPane label="Loading the glossary" />;
  if (glossaryQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(glossaryQuery.error)}
        onRetry={() => void glossaryQuery.refetch()}
      />
    );

  const slice = glossaryQuery.data.data;
  const graph = graphQuery.data?.data;
  const entities: Partial<Record<string, GlossaryEntityRef>> =
    graph === undefined
      ? {}
      : Object.fromEntries(
          graph.nodes.map((n) => [
            n.id,
            {
              label: n.name,
              color: graph.kinds[n.kind].color,
              kindLabel: graph.kinds[n.kind].label,
            },
          ]),
        );

  return (
    <GlossaryTemplate
      gates={gates}
      terms={slice.terms}
      gaps={slice.gaps}
      entities={entities}
      totalEntities={graph?.nodes.length ?? slice.gaps.length}
      openNewTermToken={newTermToken}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
      onViewGapsOnCanvas={() => {
        router.push("/explore?gaps=1");
      }}
      onCreateTerm={(input) => createTerm.mutateAsync(input).then(() => undefined)}
      onUpdateTerm={(name, body) =>
        updateTerm.mutateAsync({ name, body }).then(() => undefined)
      }
      onDeleteTerm={(name) => deleteTerm.mutateAsync(name).then(() => undefined)}
      onConfirmTerm={(name) => confirmTerm.mutateAsync(name).then(() => undefined)}
      activity={activityQuery.data?.data.items}
      claims={interviewsQuery.data?.data.results.claims}
      onOpenProvenance={() => {
        router.push("/activity/history");
      }}
    />
  );
}

export default function GlossaryPage() {
  return (
    <Suspense>
      <GlossaryContainer />
    </Suspense>
  );
}
