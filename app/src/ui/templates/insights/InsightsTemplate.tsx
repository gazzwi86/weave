"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { Select } from "@ui/atoms/select/Select";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import type {
  InsightCard,
  InsightCardKind,
  InsightRunStatus,
} from "@/lib/schemas/insights";

import type { Gates } from "../permissions";

/**
 * InsightsTemplate — the advisor screen (decided 2026-07-31). It shows what a run
 * suggested, what evidence each suggestion rests on, and lets a person promote a card
 * onto a proposal. It is NOT a reasoner readout: nothing here is inferred by rules,
 * and nothing here has been applied.
 *
 * Pure presentation. The container (src/app/(workspace)/insights/page.tsx) owns the
 * run, the cache and the promote call.
 */
export interface InsightProposalOption {
  id: string;
  name: string;
}

export interface InsightsRunView {
  status: InsightRunStatus;
  /** ISO start time — the staleness indicator reads this, so the clock is one clock. */
  startedAt: string;
  requestedBy: string;
  /** The caught error's message for a 'degraded' run; `null` for any other status,
   * and for a run recorded before this was captured. */
  failureReason: string | null;
  cards: readonly InsightCard[];
}

export interface InsightsTemplateProps {
  run: InsightsRunView | null;
  /** True while a run is enqueued or working. */
  busy: boolean;
  proposals: readonly InsightProposalOption[];
  gates?: Gates;
  onRun: () => void;
  /** Rejects when staging failed; the drawer reports either outcome as a toast. */
  onPromote: (card: InsightCard, proposalId: string) => Promise<void> | void;
  /** Clock injection, so the staleness label is assertable in a story. */
  now?: Date;
}

const KIND_LABEL: Record<InsightCardKind, string> = {
  "suggested-link": "Missing link",
  "new-entity": "New entity",
  structure: "Structure",
  "description-gap": "Description gap",
};

const SOURCE_LABEL = {
  entity: "entity",
  wiki: "wiki",
  document: "document",
  claim: "interview",
} as const;

/** "4 minutes ago", "2 days ago". Whole units only: a run is not a stopwatch. */
export function sinceLabel(iso: string, now: Date): string {
  const seconds = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (seconds < 90) return "just now";
  const units: [number, string][] = [
    [86_400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  for (const [size, name] of units) {
    const count = Math.floor(seconds / size);
    if (count >= 1) return `${String(count)} ${name}${count === 1 ? "" : "s"} ago`;
  }
  return "just now";
}

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-raised px-2 py-0.5 font-mono text-xs text-text-muted";

/** 'degraded' has no static line: statusNote reads the run's own failureReason. */
const STATUS_NOTE: Record<Exclude<InsightRunStatus, "degraded">, string> = {
  running: "Reading the model, the wiki, the documents and the interviews.",
  done: "Advice only. Nothing here has been applied.",
};

/** A run from before failureReason was captured has nothing better to show. */
const DEGRADED_FALLBACK =
  "This run gathered evidence but produced no advice, and no reason was recorded.";

function statusNote(run: InsightsRunView): string {
  if (run.status === "degraded") return run.failureReason ?? DEGRADED_FALLBACK;
  return STATUS_NOTE[run.status];
}

function CardView({
  card,
  gates,
  onPromote,
}: Readonly<{
  card: InsightCard;
  gates: Gates;
  onPromote: () => void;
}>) {
  const noteId = `promote-note-${card.id}`;
  return (
    <div className="mb-2.5 rounded-lg border border-border bg-surface px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-[7px] bg-accent-soft text-accent"
        >
          <Icon name="sparkles" size={12} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-md font-semibold text-text">{card.title}</div>
          <div className="mt-0.5 font-mono text-sm text-text-subtle">
            {KIND_LABEL[card.kind]}
          </div>
        </div>
        {card.change === null ? (
          <span className="font-mono text-xs text-text-subtle">advice only</span>
        ) : (
          <Button variant="line" {...gated(gates.stage, noteId)} onClick={onPromote}>
            Promote
          </Button>
        )}
      </div>
      <p className="m-0 mt-2 text-md leading-[1.55] text-text-muted">{card.rationale}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {card.citations.map((citation) => (
          <span key={citation.ref} className={CHIP} title={citation.ref}>
            {SOURCE_LABEL[citation.source]} · {citation.label}
          </span>
        ))}
      </div>
      {card.change !== null && <PermissionNote id={noteId} reason={gates.stage} />}
    </div>
  );
}

export function InsightsTemplate({
  run,
  busy,
  proposals,
  gates = {},
  onRun,
  onPromote,
  now = new Date(),
}: Readonly<InsightsTemplateProps>) {
  const { toast } = useToast();
  const [promoting, setPromoting] = useState<InsightCard | null>(null);
  const [proposalId, setProposalId] = useState(proposals[0]?.id ?? "");
  const runNoteId = "insights-run-note";

  return (
    <main className="mx-auto max-w-[820px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Insights"
        sub="An advisor that reads the whole corpus — the graph, the wiki, the documents you imported and the interviews you ran — and suggests what to build next. Every suggestion cites what it came from. None of them change anything until you promote one onto a proposal."
      />
      <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-md">
        {run === null ? (
          <span className="text-text-muted">Never run.</span>
        ) : (
          <>
            <span className={CHIP}>{run.status}</span>
            <span className="text-text-muted">
              Last run <b className="text-text">{sinceLabel(run.startedAt, now)}</b> ·
              asked for by {run.requestedBy}
            </span>
          </>
        )}
        <span className="flex-1" />
        <Button {...gated(gates.stage, runNoteId)} onClick={onRun}>
          {busy ? "Looking…" : "Look again"}
        </Button>
      </div>
      <PermissionNote id={runNoteId} reason={gates.stage} />
      {run !== null && (
        <p className="mb-5 mt-0 text-md text-text-muted">{statusNote(run)}</p>
      )}
      <h2 className="mb-2.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
        Suggestions — advice, not changes
      </h2>
      {run === null || run.cards.length === 0 ? (
        <EmptyState icon="sparkles" title="No suggestions yet">
          Run the advisor and it will read the model, the wiki, your imported documents
          and your interview transcripts, then say what it thinks is missing.
        </EmptyState>
      ) : (
        run.cards.map((card) => (
          <CardView
            key={card.id}
            card={card}
            gates={gates}
            onPromote={() => {
              setPromoting(card);
            }}
          />
        ))
      )}
      <Drawer
        open={promoting !== null}
        title="Promote to a proposal"
        icon={
          <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
            <Icon name="sparkles" size={14} />
          </span>
        }
        onClose={() => {
          setPromoting(null);
        }}
        footer={
          <>
            <Button
              size="md"
              onClick={() => {
                setPromoting(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="gradient"
              size="md"
              onClick={() => {
                if (promoting === null || proposalId === "") return;
                void Promise.resolve(onPromote(promoting, proposalId)).then(
                  () => {
                    toast(
                      "success",
                      "Staged on the proposal. It waits for review like any change.",
                    );
                  },
                  () => {
                    // ponytail: one sentence, not the problem document's detail —
                    // reading that here would pull `toProblem` into a pure view.
                    // Upgrade path: pass the failure back as a prop the day the
                    // exact reason matters to the person promoting.
                    toast("error", "That change could not be staged.");
                  },
                );
                setPromoting(null);
              }}
            >
              Stage on this proposal
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 p-5">
          <p className="m-0 text-md leading-[1.6] text-text-muted">
            This stages the suggestion as a change on a proposal. It goes through the same
            review, rules and provenance as anything a person typed, and it merges only
            when a Steward merges it.
          </p>
          {promoting !== null && (
            <blockquote className="m-0 rounded-md border border-border-soft bg-raised px-3 py-2.5 text-md text-text">
              “{promoting.title}”
            </blockquote>
          )}
          {proposals.length === 0 ? (
            <p className="m-0 text-md text-text-muted">
              No proposal is open. Open one on Versions, then come back.
            </p>
          ) : (
            <Select
              label="Proposal"
              value={proposalId}
              onChange={(e) => {
                setProposalId(e.target.value);
              }}
            >
              {proposals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      </Drawer>
    </main>
  );
}
