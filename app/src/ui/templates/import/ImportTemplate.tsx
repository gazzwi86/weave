"use client";

import { useId, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { Pill } from "@ui/atoms/Pill";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { MutationCard } from "@ui/molecules/mutation-card/MutationCard";
import type { MutationDecision } from "@ui/molecules/mutation-card/MutationCard";
import { ConnectKeyNotice } from "@ui/molecules/connect-key/ConnectKeyNotice";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import type { ToastType } from "@ui/organisms/feedback/ToastProvider";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type { IngestStatus } from "@/lib/schemas/ingest";

import { IMPORT_FILE, IMPORT_QUEUE, SCAN_SYSTEM, VANTA_SCAN } from "./importData";
import type { StagedMutation } from "./importData";

/**
 * One real (non-demo) upload's progress, as tracked by the container via
 * `POST /api/v1/ingest/documents` + the SSE progress endpoint. Distinct from the
 * canned `StagedMutation` queue above — this is the actual md/txt extract path.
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
 * ImportTemplate — the mock's `#sub-ce-ingest` screen: connected-system scan
 * chips + file dropzone feeding one staged-mutation review queue
 * (`MutationCard`s + the selected card's source-evidence pane), bulk
 * approve-≥90%, and an add-approved-to-proposal footer. Queue content is
 * canned (`importData.ts`) until a BFF import slice exists; sources and
 * proposal options are data-derived props.
 */
export interface ImportSource {
  name: string;
  /** Brand monogram, e.g. "Sq". */
  monogram: string;
  color: string;
}

export interface ImportProposalOption {
  id: string;
  name: string;
}

export interface ImportTemplateProps {
  /** Connected systems that can be scanned (integrations slice). */
  sources: readonly ImportSource[];
  /** Open proposals for the add-to-proposal select. */
  proposals: readonly ImportProposalOption[];
  fileName?: string;
  queue?: readonly StagedMutation[];
  /** What a scan of `scanSystem` stages. */
  scanResults?: readonly StagedMutation[];
  scanSystem?: string;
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
  /** Where an upload's finished proposal can be reviewed — usually "/versions". */
  proposalHref?: (proposalId: string) => string;
}

interface QueueItem {
  mut: StagedMutation;
  decision?: MutationDecision;
}

const SECTION_H =
  "mb-2.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle";

/** Snippet text with `<mark>…</mark>` regions rendered as highlight marks. */
function Snippet({ text }: Readonly<{ text: string }>) {
  const clean = text.replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return (
    <>
      {clean.split(/<mark>|<\/mark>/).map((seg, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-[3px] bg-accent-soft px-0.5 text-accent">
            {seg}
          </mark>
        ) : (
          <span key={i}>{seg}</span>
        ),
      )}
    </>
  );
}

function EvidencePane({ item }: Readonly<{ item?: QueueItem }>) {
  return (
    <div className="min-w-0">
      <h2 className={cx(SECTION_H, "mb-2")}>Source evidence</h2>
      {item === undefined ? (
        <p className="mt-2 text-md text-text-subtle">Nothing selected.</p>
      ) : (
        <>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-md border border-border-soft bg-raised p-3 font-mono text-sm leading-[1.6] text-text-muted">
            <b className="text-text">{item.mut.source}</b>
            {"\n\n"}
            <Snippet text={item.mut.snippet} />
          </pre>
          <p className="mt-2 text-sm text-text-subtle">
            The highlighted region is what justified “{item.mut.title}” — evidence travels
            with the change (prov:wasDerivedFrom).
          </p>
        </>
      )}
    </div>
  );
}

function FileRows({ onDismissed }: Readonly<{ onDismissed: () => void }>) {
  const { toast } = useToast();
  const [errVisible, setErrVisible] = useState(true);
  const row = "mt-2.5 flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-md";
  return (
    <>
      <div className={cx(row, "border-border bg-surface")}>
        <span className="text-text-subtle">
          <Icon name="scroll" size={14} />
        </span>
        <b>kitchen-roster.pdf</b>
        <span className="text-sm text-text-subtle">
          4 staged changes · awaiting review
        </span>
        <Button
          className="ml-auto"
          onClick={() => {
            toast("info", "Opening kitchen-roster.pdf — 4 staged changes to review.");
          }}
        >
          Review
        </Button>
      </div>
      {errVisible && (
        <div className={cx(row, "border-danger/40 bg-danger/5")}>
          <span className="text-danger">
            <Icon name="x" size={14} strokeWidth={2.2} />
          </span>
          <b>menu-photos.zip</b>
          <span className="text-sm text-danger">
            Unsupported format — Weave can’t extract model changes from image archives.
          </span>
          <Button
            className="ml-auto"
            onClick={() => {
              setErrVisible(false);
              onDismissed();
            }}
          >
            Dismiss
          </Button>
        </div>
      )}
    </>
  );
}

/** One upload's row: filename, live status, and a link once its proposal exists. */
function UploadRow({
  upload,
  proposalHref,
}: Readonly<{
  upload: IngestUploadState;
  proposalHref: (proposalId: string) => string;
}>) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border-soft bg-surface px-3.5 py-2.5 text-md">
      <b>{upload.filename}</b>
      <span
        className={cx(
          "text-sm",
          upload.status === "failed" && "text-danger",
          upload.status === "done" && "text-success",
          (upload.status === "pending" || upload.status === "extracting") &&
            "text-text-subtle",
        )}
      >
        {UPLOAD_STATUS_LABEL[upload.status]}
        {upload.error !== undefined ? ` — ${upload.error}` : ""}
      </span>
      {upload.status === "done" && upload.proposalId !== undefined && (
        <a
          href={proposalHref(upload.proposalId)}
          className="ml-auto text-sm text-accent underline-offset-2 hover:underline"
        >
          Review proposal
        </a>
      )}
    </div>
  );
}

/** The real (non-demo) md/txt upload section — file picker + live per-upload status. */
function UploadSection({
  uploadInputId,
  uploads,
  onUploadFile,
  proposalHref,
  toast,
}: Readonly<{
  uploadInputId: string;
  uploads: readonly IngestUploadState[];
  onUploadFile?: (file: File) => void;
  proposalHref: (proposalId: string) => string;
  toast: (type: ToastType, message: string) => void;
}>) {
  return (
    <>
      <h2 className={SECTION_H}>Upload a document (.md, .txt)</h2>
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <label
          htmlFor={uploadInputId}
          className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border-strong bg-raised px-3 py-1.5 text-sm font-medium text-text-muted hover:border-accent"
        >
          <Icon name="upload" size={13} />
          Choose file…
        </label>
        <input
          id={uploadInputId}
          type="file"
          accept=".md,.txt"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file === undefined) return;
            if (onUploadFile === undefined) {
              toast("info", `Demo — ${file.name} would upload and extract here.`);
              return;
            }
            onUploadFile(file);
          }}
        />
        {uploads.length === 0 && (
          <span className="text-sm text-text-subtle">
            Real extraction — every candidate becomes a reviewable proposal change, never
            applied to the graph directly.
          </span>
        )}
      </div>
      {uploads.length > 0 && (
        <div className="mb-5 flex flex-col gap-2">
          {uploads.map((u) => (
            <UploadRow key={u.id} upload={u} proposalHref={proposalHref} />
          ))}
        </div>
      )}
    </>
  );
}

export function ImportTemplate({
  sources,
  proposals,
  fileName = IMPORT_FILE,
  queue = IMPORT_QUEUE,
  scanResults = VANTA_SCAN,
  scanSystem = SCAN_SYSTEM,
  aiDisabled = false,
  onConnectKey,
  uploads = [],
  onUploadFile,
  proposalHref = (proposalId) => `/versions?proposal=${proposalId}`,
}: Readonly<ImportTemplateProps>) {
  const { toast } = useToast();
  const uploadInputId = useId();
  const [items, setItems] = useState<readonly QueueItem[]>(() =>
    queue.map((mut) => ({ mut })),
  );
  const [sel, setSel] = useState(0);
  const [source, setSource] = useState(sources[0]?.name ?? "");
  const [scanned, setScanned] = useState(false);
  const [proposalId, setProposalId] = useState(proposals[0]?.id ?? "new");

  const approved = items.filter((i) => i.decision === "approved").length;
  const rejected = items.filter((i) => i.decision === "rejected").length;
  const pending = items.length - approved - rejected;

  const decide = (index: number, decision: MutationDecision) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, decision: item.decision === decision ? undefined : decision }
          : item,
      ),
    );
  };

  const scan = () => {
    if (source !== scanSystem) {
      toast("info", `Scanned ${source} — no model changes since its last sync.`);
      return;
    }
    if (scanned) {
      toast("info", `Scanned ${scanSystem} — no new changes since the last scan.`);
      return;
    }
    setScanned(true);
    setItems((prev) => [...scanResults.map((mut) => ({ mut })), ...prev]);
    setSel(0);
    toast(
      "success",
      `${scanSystem} scan complete — ${String(scanResults.length)} changes staged for review below.`,
    );
  };

  const approveHigh = () => {
    const n = items.filter(
      (i) => i.mut.confidence >= 90 && i.decision !== "approved",
    ).length;
    if (n === 0) {
      toast("info", "Everything ≥90% is already approved.");
      return;
    }
    setItems((prev) =>
      prev.map((item) =>
        item.mut.confidence >= 90 ? { ...item, decision: "approved" } : item,
      ),
    );
    toast(
      "success",
      `${String(n)} changes ≥90% confidence approved — the lower-confidence items still need you.`,
    );
  };

  const addToProposal = () => {
    if (approved === 0) {
      toast("error", "Nothing approved yet — approve at least one staged change first.");
      return;
    }
    const name =
      proposals.find((p) => p.id === proposalId)?.name ?? "Supplier price list intake";
    setItems((prev) => prev.filter((i) => i.decision !== "approved"));
    setSel(0);
    toast("success", `${String(approved)} approved changes added to “${name}”.`);
  };

  return (
    <div className="mx-auto max-w-[1200px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Import"
        sub="Bring what you already have — files and connected systems become typed, staged model changes with a confidence score and the source passage that justified each one. Nothing commits until you approve it onto a proposal."
      />
      {aiDisabled && (
        <ConnectKeyNotice
          className="mb-4"
          surface="extract model changes from documents"
          onConnectKey={onConnectKey}
        />
      )}
      <h2 className={SECTION_H}>Import from a connected system</h2>
      <div className="mb-4 flex flex-wrap items-center gap-2">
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
                className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] text-[9px] font-bold text-white"
                style={{ background: s.color }}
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
      <button
        type="button"
        className="mb-5 block w-full cursor-pointer rounded-lg border border-dashed border-border-strong bg-surface px-6 py-7 text-center transition-colors hover:border-accent"
        onClick={() => {
          toast(
            "info",
            "Demo — drop a PDF, DOCX, CSV, XLSX or Turtle file here to stage changes for review.",
          );
        }}
      >
        <span className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Icon name="upload" size={20} />
        </span>
        <span className="block text-md font-semibold text-text">
          Drop files — PDF, DOCX, CSV, XLSX, Turtle
        </span>
        <span className="mt-1 block text-md text-text-muted">
          Weave reads what’s dropped here and proposes entities, links and mappings
          against the current model.
        </span>
      </button>
      <UploadSection
        uploadInputId={uploadInputId}
        uploads={uploads}
        onUploadFile={onUploadFile}
        proposalHref={proposalHref}
        toast={toast}
      />
      <h2 className={SECTION_H}>In review</h2>
      <section className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="flex flex-wrap items-center gap-2.5 border-b border-border-soft px-4 py-3">
          <span className="text-accent">
            <Icon name="table" size={14} />
          </span>
          <b className="text-md">Review queue — {fileName} &amp; connector scans</b>
          <Pill>{items.length} staged changes</Pill>
          <span className="flex-1" />
          <Button
            title="Bulk-approve everything the AI is at least 90% sure about — the green-bar items."
            onClick={approveHigh}
          >
            <Icon name="check-all" size={12} strokeWidth={2.4} />
            Approve all ≥90%
          </Button>
        </div>
        <div className="grid gap-4 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex flex-col gap-2">
            {items.length === 0 ? (
              <EmptyState icon="check-all" title="All reviewed">
                Every staged change from this file has been decided and moved to its
                proposal. Drop another file to keep going.
              </EmptyState>
            ) : (
              items.map((item, i) => (
                <MutationCard
                  key={item.mut.title}
                  type={item.mut.type}
                  title={item.mut.title}
                  confidence={item.mut.confidence}
                  via={item.mut.via}
                  decision={item.decision}
                  selected={i === sel}
                  onSelect={() => {
                    setSel(i);
                  }}
                  onApprove={() => {
                    decide(i, "approved");
                  }}
                  onReject={() => {
                    decide(i, "rejected");
                  }}
                  onEdit={() => {
                    toast("info", `Edit staged change — “${item.mut.title}”.`);
                  }}
                />
              ))
            )}
          </div>
          <EvidencePane item={items[sel]} />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 border-t border-border-soft px-4 py-3">
          <span className="text-md text-text-muted">
            <b className="text-text">{approved} approved</b> · {rejected} rejected ·{" "}
            {pending} waiting on you
          </span>
          <span className="flex-1" />
          <select
            aria-label="Target proposal"
            value={proposalId}
            onChange={(e) => {
              setProposalId(e.target.value);
            }}
            className="h-8 cursor-pointer rounded-md border border-border-strong bg-raised px-2 font-[inherit] text-md text-text"
          >
            {proposals.map((p) => (
              <option key={p.id} value={p.id}>
                Proposal: {p.name}
              </option>
            ))}
            <option value="new">+ New proposal…</option>
          </select>
          <Button variant="gradient" size="md" onClick={addToProposal}>
            Add approved to proposal
          </Button>
        </div>
      </section>
      <FileRows
        onDismissed={() => {
          toast("info", "Dismissed — menu-photos.zip removed from the queue.");
        }}
      />
      <p className="mt-2.5 text-sm text-text-subtle">
        Approved changes land on a proposal — the same reviewed, validated write path as
        manual edits. Rules run before merge, provenance recorded.
      </p>
    </div>
  );
}
