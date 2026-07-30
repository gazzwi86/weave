"use client";

/*
 * ── CONTAINER ───────────────────────────────────────────────────────────────
 * Import route container: fetches the integrations slice (scan-source chips)
 * and open proposals (add-to-proposal select); the staged queue itself is
 * canned in the template until a BFF import slice exists.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { useCallback, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ErrorPane } from "@ui/templates/async-panes/ErrorPane";
import { LoadingPane } from "@ui/templates/async-panes/LoadingPane";
import { aiConfigured, ImportTemplate } from "@ui/templates/import/ImportTemplate";
import type { IngestUploadState } from "@ui/templates/import/ImportTemplate";

import { api, toProblem } from "@/lib/api/client";
import type { ModelsConfig } from "@/lib/schemas/models";
import type { IntegrationsResponse } from "@/lib/schemas/integrations";
import type { IngestDocument } from "@/lib/schemas/ingest";
import type { ProposalsResponse } from "@/lib/schemas/proposals";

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
  const [uploads, setUploads] = useState<readonly IngestUploadState[]>([]);

  const onUploadFile = useCallback((file: File) => {
    void uploadAndTrack(file, setUploads);
  }, []);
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
      uploads={uploads}
      onUploadFile={onUploadFile}
    />
  );
}
