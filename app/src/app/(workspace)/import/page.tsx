"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Import route container: fetches the integrations slice (scan-source chips),
 * the import review queue and the document history, and posts
 * PATCH /api/v1/proposals/{id}/changes/{seq} for accept/reject — the same
 * review mutation the Versions & changes container uses.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useCallback, useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { entityLookup } from "@ui/templates/axioms/axiomsDerive";
import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { wikiPathForDoc } from "@ui/templates/ingest/documentsDerive";
import { ImportTemplate } from "@ui/templates/import/ImportTemplate";
import type { IngestUploadState } from "@ui/templates/import/ImportTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { GovernanceResponse } from "@/lib/schemas/governance";
import type { ExploreGraphResponse } from "@/lib/schemas/graph";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";
import type { ImportResponse } from "@/lib/schemas/import";
import type { IngestDocument, IngestDocumentsResponse } from "@/lib/schemas/ingest";
import type { WikiPage } from "@/lib/schemas/wiki";

import { useAiKeyMissing, useGates } from "../useGates";

/** Fetch each governance document's wiki page; a 404 (no page yet) is a valid
 *  absence. Same shape as the deleted governance/page.tsx's fetchDocPages. */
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

const TERMINAL = new Set(["done", "failed", "unsupported-format-yet"]);

type SetUploads = (
  update: (prev: readonly IngestUploadState[]) => readonly IngestUploadState[],
) => void;

/** One `status` SSE event → the matching upload's next state; closes the stream on
 * the terminal status (done / failed / unsupported-format-yet). Pulled out of
 * `trackUpload` so neither function nests past ESLint's depth-4 ceiling. */
function applyStatusEvent(
  event: Event,
  id: string,
  source: EventSource,
  setUploads: SetUploads,
): void {
  const doc = JSON.parse((event as MessageEvent<string>).data) as IngestDocument;
  setUploads((prev) =>
    prev.map((u) =>
      u.id === id
        ? {
            id,
            filename: doc.filename,
            status: doc.status,
            proposalId: doc.proposalId ?? undefined,
            error: doc.error ?? undefined,
          }
        : u,
    ),
  );
  if (TERMINAL.has(doc.status)) source.close();
}

// ponytail: one EventSource per upload, closed on the first terminal status — a
// shared connection multiplexing several documents would be the upgrade if
// uploading many files at once turns out to matter.
async function uploadAndTrack(file: File, setUploads: SetUploads): Promise<void> {
  const text = await file.text();
  let id: string;
  try {
    const res = await api<{ id: string }>("/api/v1/ingest/documents", {
      method: "POST",
      body: JSON.stringify({ filename: file.name, text }),
    });
    id = res.data.id;
  } catch (error) {
    setUploads((prev) => [
      {
        id: crypto.randomUUID(),
        filename: file.name,
        status: "failed",
        error: toProblem(error).detail ?? "Upload failed.",
      },
      ...prev,
    ]);
    return;
  }
  setUploads((prev) => [{ id, filename: file.name, status: "pending" }, ...prev]);
  const source = new EventSource(`/api/v1/ingest/documents/${id}/events`);
  source.addEventListener("status", (event) => {
    applyStatusEvent(event, id, source, setUploads);
  });
  source.onerror = () => {
    source.close();
  };
}

export default function ImportPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const gates = useGates();
  const [uploads, setUploads] = useState<readonly IngestUploadState[]>([]);
  // Documents tab (Phase 3a — moved off the deleted /governance page). Local,
  // not derived from the governance slice: which named graphs are dimmed is
  // pure view state, same as the deleted GovernanceTemplate kept it.
  const [activeGraphs, setActiveGraphs] = useState<
    Readonly<Partial<Record<string, boolean>>>
  >({});

  const onUploadFile = useCallback((file: File) => {
    void uploadAndTrack(file, setUploads);
  }, []);
  // .SPEC.md §7 connect-key state: no connected provider → the AI half is paused.
  //
  // NOT a control-level gate here (contrast Ask/Interviews): uploading a
  // document does real non-AI work — it is recorded and listed — even when
  // extraction then fails for want of a key, and `ingest.extract`
  // (lib/ingest/extract.ts) already reports that honestly per document via its
  // `failed` status and the NoModelKeyError message, the same "partial
  // degradation" judgement call as /overview's model-health check. Gating the
  // upload control itself would stop a real, useful action.
  const keyMissing = useAiKeyMissing();
  const aiDisabled = keyMissing === true;

  const integrationsQuery = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api<IntegrationsResponse>("/api/v1/integrations"),
  });
  const importQueueQuery = useQuery({
    queryKey: ["import-queue"],
    queryFn: () => api<ImportResponse>("/api/v1/import"),
  });
  const documentsQuery = useQuery({
    queryKey: ["ingest-documents"],
    queryFn: () => api<IngestDocumentsResponse>("/api/v1/ingest/documents"),
  });
  // Documents tab meta — same governance + explore-graph slices Rules uses;
  // this route degrades gracefully if either is still loading/erroring, since
  // Staged changes (the default tab) doesn't need them.
  const governanceQuery = useQuery({
    queryKey: ["governance"],
    queryFn: () => api<GovernanceResponse>("/api/v1/governance"),
  });
  const graphQuery = useQuery({
    queryKey: ["explore-graph"],
    queryFn: () => api<ExploreGraphResponse>("/api/v1/explore-graph"),
  });
  const govDocuments = governanceQuery.data?.data.documents;
  const pagesQuery = useQuery({
    queryKey: ["governance-doc-pages"],
    queryFn: () => fetchDocPages(govDocuments ?? []),
    enabled: govDocuments !== undefined,
  });

  const reviewChange = useMutation({
    mutationFn: ({
      proposalId,
      seq,
      status,
      reviewNote,
    }: {
      proposalId: string;
      seq: number;
      status: "accepted" | "rejected";
      reviewNote?: string;
    }) =>
      api(`/api/v1/proposals/${proposalId}/changes/${String(seq)}`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewNote }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["import-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["ingest-documents"] });
    },
  });

  if (
    integrationsQuery.isPending ||
    importQueueQuery.isPending ||
    documentsQuery.isPending
  )
    return <LoadingPane label="Loading import sources" />;
  if (integrationsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(integrationsQuery.error)}
        onRetry={() => void integrationsQuery.refetch()}
      />
    );
  if (importQueueQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(importQueueQuery.error)}
        onRetry={() => void importQueueQuery.refetch()}
      />
    );
  if (documentsQuery.isError)
    return (
      <ErrorPane
        problem={toProblem(documentsQuery.error)}
        onRetry={() => void documentsQuery.refetch()}
      />
    );

  // Derived: the scan chips come from the slice's ingestSources, styled with
  // each integration's brand monogram/color.
  const { integrations, ingestSources } = integrationsQuery.data.data;
  const sources = ingestSources.map((name) => {
    const intg = integrations.find((i) => i.name === name);
    return {
      name,
      monogram: intg?.monogram ?? name.slice(0, 2),
      color: intg?.color ?? "var(--color-text-subtle)",
    };
  });

  return (
    <ImportTemplate
      sources={sources}
      gates={gates}
      items={importQueueQuery.data.data.items}
      onReviewChange={(proposalId, seq, status, reviewNote) => {
        reviewChange.mutate({ proposalId, seq, status, reviewNote });
      }}
      documents={documentsQuery.data.data.documents}
      aiDisabled={aiDisabled}
      onConnectKey={() => {
        router.push("/settings/models");
      }}
      uploads={uploads}
      onUploadFile={onUploadFile}
      govDocuments={governanceQuery.data?.data.documents}
      govStatements={governanceQuery.data?.data.statements}
      activeGraphs={activeGraphs}
      onToggleGraph={(docName) => {
        setActiveGraphs((prev) => ({ ...prev, [docName]: !(prev[docName] ?? true) }));
      }}
      docPages={pagesQuery.data}
      entities={graphQuery.data === undefined ? {} : entityLookup(graphQuery.data.data)}
      onOpenEntity={(id) => {
        router.push(`/explore?select=${encodeURIComponent(id)}`);
      }}
      onOpenWikilink={(path) => {
        router.push(`/wiki?page=${encodeURIComponent(path)}`);
      }}
      onEditDocument={(docName) => {
        router.push(`/wiki?page=${encodeURIComponent(wikiPathForDoc(docName))}`);
      }}
      onViewStatements={() => {
        router.push("/rules?tab=statements");
      }}
    />
  );
}
