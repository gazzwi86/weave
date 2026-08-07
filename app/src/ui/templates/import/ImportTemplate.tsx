"use client";

import { useId, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { readableOn } from "@ui/atoms/readableOn";
import { Pill } from "@ui/atoms/Pill";
import { ChangeRow } from "@ui/molecules/change-row/ChangeRow";
import { RejectReasonModal } from "@ui/templates/versions/RejectReasonModal";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { ConnectKeyNotice } from "@ui/molecules/connect-key/ConnectKeyNotice";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { Tabs } from "@ui/molecules/tabs/Tabs";
import type { ToastType } from "@ui/organisms/feedback/ToastProvider";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { AddDocumentDrawer } from "@ui/templates/ingest/AddDocumentDrawer";
import { DocumentsPanel } from "@ui/templates/ingest/DocumentsPanel";
import { DocumentViewerDrawer } from "@ui/templates/ingest/DocumentViewerDrawer";
import type { EntityRef } from "@ui/templates/axioms/axiomsDerive";

import type { GovernanceResponse, Statement } from "@/lib/schemas/governance";
import type { IngestDocument, IngestStatus } from "@/lib/schemas/ingest";
import type { ImportQueueItem } from "@/lib/schemas/import";
import type { WikiPage } from "@/lib/schemas/wiki";

import type { Gates } from "../permissions";

/**
 * One real (non-demo) upload's progress, as tracked by the container via
 * `POST /api/v1/ingest/documents` + the SSE progress endpoint. Distinct from the
 * persisted `IngestDocument` history below — this is the current session's live
 * status before the next `/api/v1/ingest/documents` refetch would show it.
 */
export interface IngestUploadState {
  id: string;
  filename: string;
  status: IngestStatus;
  proposalId?: string;
  error?: string;
}

const UPLOAD_STATUS_LABEL: Record<IngestStatus, string> = {
  pending: "Queued…",
  extracting: "Extracting…",
  done: "Done",
  failed: "Failed",
  "unsupported-format-yet": "Not supported yet",
};

/* Re-exported so route containers can read the connect-key state without
 * importing a molecule directly (app routes may only reach for templates). */
export { aiConfigured } from "@ui/molecules/connect-key/ConnectKeyNotice";

/**
 * ImportTemplate — connected-system scan chips + file dropzone feeding one
 * "In review" queue of AI-derived staged changes (ChangeRows — the same
 * accept/reject review Versions & changes uses, PATCH
 * /api/v1/proposals/(id)/changes/(seq)) and a document history list.
 *
 * ponytail: connector scan execution is backlog (.SPEC.md §10 — "Managed
 * connectors... Real connector execution is backlog"), so "Scan for changes"
 * is an honest no-op explaining that, not a fabricated result. Upgrade path is
 * a real connector-scan job once one exists.
 */
export interface ImportSource {
  name: string;
  /** Brand monogram, e.g. "Sq". */
  monogram: string;
  color: string;
}

export interface ImportTemplateProps {
  /** Connected systems that can be scanned (integrations slice). */
  sources: readonly ImportSource[];
  /** AI-derived staged changes awaiting accept/reject (the import queue slice). */
  items?: readonly ImportQueueItem[];
  /**
   * Reasons the signed-in role may not act, per `useGates()`. Upload gates on
   * `stage`; per-row Accept/Reject gate on `merge` — visible, `aria-disabled`,
   * never hidden.
   */
  gates?: Gates;
  /** Human review of one queued item — `undefined` renders no Accept/Reject buttons. */
  onReviewChange?: (
    proposalId: string,
    seq: number,
    status: "accepted" | "rejected",
    reviewNote?: string,
  ) => void;
  /**
   * True when no model key is connected — the AI half of this surface is paused
   * and says so (.SPEC.md §7's connect-key state), the rest keeps working.
   */
  aiDisabled?: boolean;
  onConnectKey?: () => void;
  /** Real md/txt uploads in flight or finished — the container owns the fetch + SSE. */
  uploads?: readonly IngestUploadState[];
  /** Container reads the file and posts it; the template only hands back the File. */
  onUploadFile?: (file: File) => void;
  /** Every uploaded document, persisted — `GET /api/v1/ingest/documents`. */
  documents?: readonly IngestDocument[];
  /** Where an upload's finished proposal can be reviewed — usually "/versions". */
  proposalHref?: (proposalId: string) => string;
  /**
   * Documents tab (Phase 3a — moved off the deleted /governance page).
   * Named `govDocuments` (not `documents`) because `documents` above already
   * means something different here — this template's own upload history.
   */
  govDocuments?: GovernanceResponse["documents"];
  govStatements?: readonly Statement[];
  /** Named-graph active state per policy document name. */
  activeGraphs?: Readonly<Partial<Record<string, boolean>>>;
  onToggleGraph?: (docName: string) => void;
  /** Wiki page per governance document name (W2 one substrate). */
  docPages?: Readonly<Partial<Record<string, WikiPage>>>;
  /** Node id → name/hue for `{{ent:…}}` chips in document bodies. */
  entities?: Readonly<Partial<Record<string, EntityRef>>>;
  onOpenEntity?: (id: string) => void;
  onOpenWikilink?: (path: string) => void;
  onEditDocument?: (docName: string) => void;
  /** Jump to Rules' Statements tab — no doc filter carried across the route
   *  (that deep link didn't exist before this tab moved off /governance;
   *  wiring one is out of scope for Phase 3a). */
  onViewStatements?: (docName: string) => void;
}

const SECTION_H =
  "mb-2.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle";

const rowKey = (item: Pick<ImportQueueItem, "proposalId" | "seq">) =>
  `${item.proposalId}:${String(item.seq)}`;

function UploadSection({
  uploadInputId,
  uploads,
  onUploadFile,
  toast,
  stageGate,
  stageNoteId,
}: Readonly<{
  uploadInputId: string;
  uploads: readonly IngestUploadState[];
  onUploadFile?: (file: File) => void;
  toast: (type: ToastType, message: string) => void;
  stageGate?: string;
  stageNoteId: string;
}>) {
  return (
    <>
      <h2 className={SECTION_H}>Upload a document (.md, .txt)</h2>
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <label
          htmlFor={uploadInputId}
          className={cx(
            "inline-flex items-center gap-2 rounded-md border border-border-strong bg-raised px-3 py-1.5 text-sm font-medium text-text-muted",
            stageGate === undefined
              ? "cursor-pointer hover:border-accent"
              : "cursor-not-allowed opacity-50",
          )}
        >
          <Icon name="upload" size={13} />
          Choose file…
        </label>
        <input
          id={uploadInputId}
          type="file"
          accept=".md,.txt"
          aria-disabled={stageGate === undefined ? undefined : true}
          aria-describedby={stageGate === undefined ? undefined : stageNoteId}
          className="sr-only"
          onClick={(e) => {
            if (stageGate !== undefined) e.preventDefault();
          }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file === undefined || stageGate !== undefined) return;
            if (onUploadFile === undefined) {
              toast("info", `Demo — ${file.name} would upload and extract here.`);
              return;
            }
            onUploadFile(file);
          }}
        />
        <PermissionNote id={stageNoteId} reason={stageGate} />
        {uploads.length === 0 && stageGate === undefined && (
          <span className="text-sm text-text-subtle">
            Real extraction — every candidate becomes a reviewable proposal change, never
            applied to the graph directly.
          </span>
        )}
      </div>
      {uploads.length > 0 && (
        <div className="mb-5 flex flex-col gap-2">
          {uploads.map((u) => (
            <div
              key={u.id}
              className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border-soft bg-surface px-3.5 py-2.5 text-md"
            >
              <b>{u.filename}</b>
              <span
                className={cx(
                  "text-sm",
                  u.status === "failed" && "text-danger",
                  u.status === "done" && "text-success",
                  (u.status === "pending" || u.status === "extracting") &&
                    "text-text-subtle",
                )}
              >
                {UPLOAD_STATUS_LABEL[u.status]}
                {u.error !== undefined ? ` — ${u.error}` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** One persisted document's row: filename, status, review-budget counts and a link
 * once its proposal has something to review. `GET /api/v1/ingest/documents`. */
function DocumentRow({
  doc,
  proposalHref,
}: Readonly<{ doc: IngestDocument; proposalHref: (proposalId: string) => string }>) {
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-md">
      <span className="text-text-subtle">
        <Icon name="scroll" size={14} />
      </span>
      <b>{doc.filename}</b>
      <span
        className={cx(
          "text-sm",
          doc.status === "failed" && "text-danger",
          doc.status === "done" && "text-success",
          (doc.status === "pending" || doc.status === "extracting") && "text-text-subtle",
          doc.status === "unsupported-format-yet" && "text-text-subtle",
        )}
      >
        {UPLOAD_STATUS_LABEL[doc.status]}
        {doc.error !== null ? ` — ${doc.error}` : ""}
      </span>
      {doc.status === "done" && (
        <span className="text-sm text-text-subtle">
          {doc.counts.pending} pending · {doc.counts.accepted} accepted ·{" "}
          {doc.counts.rejected} rejected
        </span>
      )}
      {doc.proposalId !== null && (
        <a
          href={proposalHref(doc.proposalId)}
          className="ml-auto text-sm text-accent underline-offset-2 hover:underline"
        >
          Review proposal
        </a>
      )}
    </div>
  );
}

/**
 * The "Staged changes" tab body — connector scan chips, dropzone/upload,
 * the review queue and the upload-history "Documents" list. Split out of
 * ImportTemplate (Phase 3a) purely to keep the parent under the complexity
 * ceiling once the Documents tab (DocumentsPanel) was added alongside it —
 * no behavioural change from what used to be ImportTemplate's own JSX.
 */
function QueuePanel({
  aiDisabled,
  onConnectKey,
  sources,
  source,
  setSource,
  scan,
  gates = {},
  dropzoneNoteId,
  toast,
  uploadInputId,
  uploads = [],
  onUploadFile,
  uploadNoteId,
  items = [],
  bulkApproveNoteId,
  approveHigh,
  documents = [],
  proposalHref = (proposalId) => `/versions?proposal=${proposalId}`,
  rejecting,
  setRejecting,
  onReviewChange,
}: Readonly<{
  aiDisabled: boolean;
  onConnectKey?: () => void;
  sources: readonly ImportSource[];
  source: string;
  setSource: (name: string) => void;
  scan: () => void;
  gates?: Gates;
  dropzoneNoteId: string;
  toast: (type: ToastType, message: string) => void;
  uploadInputId: string;
  uploads?: readonly IngestUploadState[];
  onUploadFile?: (file: File) => void;
  uploadNoteId: string;
  items?: readonly ImportQueueItem[];
  bulkApproveNoteId: string;
  approveHigh: () => void;
  documents?: readonly IngestDocument[];
  proposalHref?: (proposalId: string) => string;
  rejecting: { item: ImportQueueItem; subject: string } | null;
  setRejecting: (value: { item: ImportQueueItem; subject: string } | null) => void;
  onReviewChange?: (
    proposalId: string,
    seq: number,
    status: "accepted" | "rejected",
    reviewNote?: string,
  ) => void;
}>) {
  return (
    <>
      {aiDisabled && (
        <ConnectKeyNotice
          className="mb-4"
          surface="extract model changes from documents"
          onConnectKey={onConnectKey}
        />
      )}
      <h2 className={SECTION_H}>Import from a connected system</h2>
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap gap-2">
          {sources.map((s) => (
            <button
              key={s.name}
              type="button"
              aria-pressed={s.name === source}
              onClick={() => {
                setSource(s.name);
              }}
              className={cx(
                "flex cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1.5 text-sm font-medium transition-colors",
                s.name === source
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-border-strong bg-raised text-text-muted hover:border-accent",
              )}
            >
              <span
                aria-hidden
                className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] text-2xs font-bold"
                style={{ background: s.color, color: readableOn(s.color) }}
              >
                {s.monogram}
              </span>
              {s.name}
            </button>
          ))}
        </div>
        <Button variant="gradient" size="md" onClick={scan}>
          <Icon name="zap" size={12} strokeWidth={2} />
          Scan for changes
        </Button>
      </div>
      <p className="mb-5 text-sm text-text-subtle">
        Connector scanning is not wired to real extraction yet — connecting a system
        (Settings → Integrations) does not by itself stage anything here.
      </p>
      {/*
        These formats have no extractor yet (.SPEC.md §P6: unpdf and mammoth are
        decided, not built). This used to be a clickable dropzone that toasted
        "Demo — … would stage changes for review", beside a real uploader that
        takes .md and .txt, which is the canned tier P6 removed everywhere else.
        It states the truth now and gates like every other unavailable control.
        A role reason outranks the format reason, per the same P6 decision.
      */}
      <div
        className="mb-5 block w-full rounded-lg border border-dashed border-border-strong bg-surface px-6 py-7 text-center opacity-50"
        {...gated(gates.stage ?? UNSUPPORTED_FORMATS_REASON, dropzoneNoteId)}
      >
        <span className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Icon name="upload" size={20} />
        </span>
        <span className="block text-md font-semibold text-text">
          PDF, DOCX, CSV and Turtle — not supported yet
        </span>
        <span className="mt-1 block text-md text-text-muted">
          Upload a .md or .txt file below and Weave proposes entities, links and mappings
          against the current model.
        </span>
      </div>
      <PermissionNote
        id={dropzoneNoteId}
        reason={gates.stage ?? UNSUPPORTED_FORMATS_REASON}
      />
      <UploadSection
        uploadInputId={uploadInputId}
        uploads={uploads}
        onUploadFile={onUploadFile}
        toast={toast}
        stageGate={gates.stage}
        stageNoteId={uploadNoteId}
      />
      <h2 className={SECTION_H}>In review</h2>
      <section className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-border-soft px-4 py-3">
          <span className="text-accent">
            <Icon name="table" size={14} />
          </span>
          <b className="text-md">Review queue — AI-derived changes awaiting a decision</b>
          <Pill>{items.length} staged changes</Pill>
          <span className="flex-1" />
          <Button
            title="Bulk-approve everything the AI is at least 90% sure about."
            {...gated(gates.merge, bulkApproveNoteId)}
            onClick={approveHigh}
          >
            <Icon name="check-all" size={12} strokeWidth={2.4} />
            Approve all ≥90%
          </Button>
          <PermissionNote id={bulkApproveNoteId} reason={gates.merge} />
        </div>
        <div className="px-4 py-3.5">
          {items.length === 0 ? (
            <EmptyState icon="check-all" title="Nothing awaiting review">
              Upload a document above — candidate changes with a confidence score and
              source quote land here for you to accept or reject.
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-2">
              {items.map((item) => (
                <div
                  key={rowKey(item)}
                  className="overflow-hidden rounded-md border border-border-soft"
                >
                  <div className="flex items-center gap-1.5 border-b border-border-soft bg-raised px-2.5 py-1 text-2xs text-text-subtle">
                    <Icon name="scroll" size={10} />
                    {item.filename}
                  </div>
                  <ChangeRow
                    entity={item.entity}
                    kind={item.kind}
                    tag={item.tag}
                    note={item.note}
                    quote={item.quote}
                    confidence={item.confidence}
                    status={item.status}
                    reviewGate={gates.merge}
                    onAccept={
                      onReviewChange === undefined
                        ? undefined
                        : () => {
                            onReviewChange(item.proposalId, item.seq, "accepted");
                          }
                    }
                    onReject={
                      onReviewChange === undefined
                        ? undefined
                        : () => {
                            setRejecting({
                              item,
                              subject: `${item.entity} — ${item.note}`,
                            });
                          }
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </div>
        <RejectReasonModal
          open={rejecting !== null}
          subject={rejecting?.subject ?? ""}
          onClose={() => {
            setRejecting(null);
          }}
          onConfirm={(reason) => {
            if (rejecting !== null)
              onReviewChange?.(
                rejecting.item.proposalId,
                rejecting.item.seq,
                "rejected",
                reason,
              );
          }}
        />
      </section>
      {documents.length > 0 && (
        <>
          <h2 className={cx(SECTION_H, "mt-5")}>Documents</h2>
          {documents.map((doc) => (
            <DocumentRow key={doc.id} doc={doc} proposalHref={proposalHref} />
          ))}
        </>
      )}
      <p className="mt-2.5 text-sm text-text-subtle">
        Accepted changes stay on their proposal — the same reviewed, validated write path
        as manual edits. Rules run before merge, provenance recorded.
      </p>
    </>
  );
}

/** Stated on the format dropzone until an extractor exists for these types. */
const UNSUPPORTED_FORMATS_REASON =
  "Weave cannot extract these formats yet \u2014 upload .md or .txt below.";

export function ImportTemplate({
  sources,
  items,
  gates,
  onReviewChange,
  aiDisabled = false,
  onConnectKey,
  uploads,
  onUploadFile,
  documents,
  proposalHref,
  govDocuments = [],
  govStatements = [],
  activeGraphs = {},
  onToggleGraph,
  docPages = {},
  entities = {},
  onOpenEntity,
  onOpenWikilink,
  onEditDocument,
  onViewStatements,
}: Readonly<ImportTemplateProps>) {
  const { toast } = useToast();
  const uploadInputId = useId();
  const dropzoneNoteId = useId();
  const uploadNoteId = useId();
  const bulkApproveNoteId = useId();
  const [source, setSource] = useState(sources[0]?.name ?? "");
  const [tab, setTab] = useState<"queue" | "docs">("queue");
  const [viewingDoc, setViewingDoc] = useState<string | null>(null);
  const [addDocOpen, setAddDocOpen] = useState(false);
  const openEntity =
    onOpenEntity ??
    ((id: string) => {
      toast("info", `Opening ${entities[id]?.label ?? id} on the canvas.`);
    });
  // The row being rejected, and the sentence the modal names it by. Rejecting requires
  // a reason, so the modal collects it — `window.prompt` used to, which is neither
  // focus-trapped, styleable, nor available to a screen reader on the same terms.
  const [rejecting, setRejecting] = useState<{
    item: ImportQueueItem;
    subject: string;
  } | null>(null);

  const scan = () => {
    toast(
      "info",
      `Weave can’t scan ${source} for changes yet — connector execution is on the ` +
        `backlog (.SPEC.md §10). Upload a document instead, or check ` +
        `Settings → Integrations for its connection status.`,
    );
  };

  const approveHigh = () => {
    if (onReviewChange === undefined) return;
    const eligible = (items ?? []).filter((i) => (i.confidence ?? 0) >= 0.9);
    if (eligible.length === 0) {
      toast("info", "Everything ≥90% confidence is already approved.");
      return;
    }
    eligible.forEach((i) => {
      onReviewChange(i.proposalId, i.seq, "accepted");
    });
    toast("success", `${String(eligible.length)} changes ≥90% confidence approved.`);
  };

  return (
    <main className="mx-auto max-w-[1200px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Import"
        sub="Bring what you already have — files and connected systems become typed, staged model changes with a confidence score and the source passage that justified each one. Nothing commits until you approve it onto a proposal."
        actions={
          tab === "docs" ? (
            <Button
              size="md"
              onClick={() => {
                setAddDocOpen(true);
              }}
            >
              <Icon name="zap" size={12} />
              Add document
            </Button>
          ) : undefined
        }
      />
      <Tabs
        tabs={[
          { id: "queue", label: "Staged changes" },
          { id: "docs", label: "Documents" },
        ]}
        activeId={tab}
        label="Import tabs"
        onChange={(id) => {
          setTab(id as "queue" | "docs");
        }}
      />
      {tab === "docs" ? (
        <DocumentsPanel
          documents={govDocuments}
          statements={govStatements}
          activeGraphs={activeGraphs}
          onToggleGraph={(docName) => {
            onToggleGraph?.(docName);
          }}
          onViewDocument={setViewingDoc}
          onReconcile={(name) => {
            toast(
              "info",
              `Re-reading ${name} — comparing its statements against the model and rules…`,
            );
          }}
          onViewStatements={(docName) => {
            onViewStatements?.(docName);
          }}
          onEditDocument={onEditDocument}
        />
      ) : (
        <QueuePanel
          aiDisabled={aiDisabled}
          onConnectKey={onConnectKey}
          sources={sources}
          source={source}
          setSource={setSource}
          scan={scan}
          gates={gates}
          dropzoneNoteId={dropzoneNoteId}
          toast={toast}
          uploadInputId={uploadInputId}
          uploads={uploads}
          onUploadFile={onUploadFile}
          uploadNoteId={uploadNoteId}
          items={items}
          bulkApproveNoteId={bulkApproveNoteId}
          approveHigh={approveHigh}
          documents={documents}
          proposalHref={proposalHref}
          rejecting={rejecting}
          setRejecting={setRejecting}
          onReviewChange={onReviewChange}
        />
      )}
      <DocumentViewerDrawer
        documents={govDocuments}
        viewingDoc={viewingDoc}
        statements={govStatements}
        docPages={docPages}
        activeGraphs={activeGraphs}
        entities={entities}
        onClose={() => {
          setViewingDoc(null);
        }}
        onViewStatements={(docName) => {
          setViewingDoc(null);
          onViewStatements?.(docName);
        }}
        onEntity={openEntity}
        onOpenWikilink={onOpenWikilink}
        onEditDocument={onEditDocument}
      />
      <AddDocumentDrawer
        open={addDocOpen}
        categories={[...new Set(govDocuments.map((d) => d.category))]}
        onClose={() => {
          setAddDocOpen(false);
        }}
        onCreate={(title) => {
          setAddDocOpen(false);
          toast(
            "success",
            `Draft policy page “${title}” created — statements are extracted for review once it's saved in the Wiki.`,
          );
        }}
      />
    </main>
  );
}
