"use client";

import { useId, useMemo, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { IconButton } from "@ui/atoms/IconButton";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { CheckIcon } from "@ui/molecules/mutation-card/icons";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { BranchBanner } from "@ui/organisms/proposals/BranchBanner";
import { ProposalCard } from "@ui/organisms/proposals/ProposalCard";
import { VersionTimeline } from "@ui/organisms/version-timeline/VersionTimeline";

import type { NewChange, Proposal, ProposalsResponse } from "@/lib/schemas/proposals";

import { AdvancedDrawer } from "./AdvancedDrawer";
import { ChangeFormDrawer } from "./ChangeFormDrawer";
import type { EntityOption } from "./ChangeFormDrawer";
import { ProposalDetail } from "./ProposalDetail";
import { ProposalFormDrawer } from "./ProposalFormDrawer";
import { PublishDrawer } from "./PublishDrawer";
import { RequestChangesDrawer } from "./RequestChangesDrawer";
import type { DraftChange } from "./PublishDrawer";
import { changeKinds, nextVersionId, timelineVersions } from "./versionsDerive";

/**
 * VersionsTemplate — the Versions & changes page (Q1=C hybrid): proposal UX
 * front-stage (branch banner, per-entity review list, merge with conflict
 * pickers), git semantics behind the Advanced drawer, publishing behind the
 * publish drawer with pre-publish checks + required release note.
 *
 * Data arrives via props; review ticks, merges, created proposals and the
 * published banner are session-local demo state layered over it.
 */
export interface VersionsTemplateProps {
  currentVersion: string;
  versions: ProposalsResponse["versions"];
  proposals: readonly Proposal[];
  tripleDiffs: ProposalsResponse["tripleDiffs"];
  /** Live SHACL warning count — the governance slice's derived stat. */
  warningCount: number;
  /** The real graph entities — feeds the Modify/Remove picker in ChangeFormDrawer. */
  entities: readonly EntityOption[];
  /** POST the change to the proposal branch (real BFF mutation). */
  onStageChange: (proposalId: string, change: NewChange) => Promise<void>;
  /**
   * Human review of one AI-derived change (P5 Ingest) — passed straight through to
   * ProposalDetail; omitted when a caller has not wired review yet.
   */
  onReviewChange?: (
    proposalId: string,
    seq: number,
    status: "accepted" | "rejected",
    reviewNote?: string,
  ) => void;
  /**
   * Send the proposal owner a change-request note (optional — defaults to a
   * session toast the way the other demo flows fake persistence).
   */
  onRequestChanges?: (proposalId: string, note: string, target?: string) => void;
  onViewOnCanvas: (versionId: string) => void;
  onViewRules?: () => void;
  /** Reasons the signed-in role may not stage, merge or publish; `{}` = it may. */
  gates?: Gates;
}

/** Session overlay per proposal id. */
interface Overlay {
  status?: "merged";
  mergedOn?: string;
  softNote?: boolean;
  reviewed?: Readonly<Record<string, boolean>>;
}

function applyOverlay(proposal: Proposal, overlay: Overlay | undefined): Proposal {
  if (overlay === undefined) return proposal;
  return {
    ...proposal,
    status: overlay.status ?? proposal.status,
    mergedOn: overlay.mergedOn ?? proposal.mergedOn,
    changes: proposal.changes.map((c) => ({
      ...c,
      reviewed: overlay.reviewed?.[c.entity] ?? c.reviewed,
    })),
  };
}

/** Publish-drawer rows derived from the session-merged proposals. */
function draftChangesOf(merged: readonly Proposal[]): DraftChange[] {
  return merged.flatMap((p) =>
    p.changes.map((c) => ({
      entity: c.entity,
      note: c.note,
      who: `${p.owner} · via proposal`,
    })),
  );
}

function CurrentVersionCard({
  currentVersion,
  warningCount,
  draftNote,
  onStartProposal,
  onOpenPublish,
  gates = {},
}: Readonly<{
  currentVersion: string;
  warningCount: number;
  draftNote: string;
  onStartProposal: () => void;
  onOpenPublish: () => void;
  gates?: Gates;
}>) {
  const base = useId();
  const stageNote = `${base}-stage`;
  const publishNote = `${base}-publish`;
  const chip = (title: string, label: React.ReactNode) => (
    <span
      title={title}
      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-hover px-2 py-[3px] text-sm text-text"
    >
      <span aria-hidden className="text-success">
        <CheckIcon size={11} strokeWidth={2.4} />
      </span>
      {label}
    </span>
  );
  return (
    <section className="mb-5 flex flex-wrap items-center gap-3.5 rounded-lg border border-border bg-surface p-4">
      <div className="min-w-[220px] flex-1">
        <div className="flex items-center gap-[9px]">
          <span className="font-mono text-[16px] font-bold text-text">
            {currentVersion}
          </span>
          <span className="rounded-full bg-success/12 px-[9px] py-[2px] text-sm font-medium text-success">
            published
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {chip(
            "No entity breaks a rule (SHACL is the rule language). Warnings don't block — this compliance snapshot was frozen when the version published.",
            <>Rules pass (SHACL) · {warningCount} warnings</>,
          )}
          {chip(
            "No two definitions contradict each other — every rule and relationship can be true at once.",
            "OWL consistent",
          )}
          {chip(
            "Every change in this version carries who made it, when, and why (PROV).",
            "Provenance recorded",
          )}
        </div>
        <div className="mt-2 text-sm text-text-muted">{draftNote}</div>
      </div>
      <div className="flex max-w-[300px] flex-none flex-col gap-2">
        <Button
          variant="gradient"
          size="md"
          {...gated(gates.stage, stageNote)}
          onClick={onStartProposal}
        >
          <Icon name="git" size={13} />
          Start a change proposal
        </Button>
        <PermissionNote id={stageNote} reason={gates.stage} />
        <Button size="md" {...gated(gates.publish, publishNote)} onClick={onOpenPublish}>
          Review &amp; publish draft
        </Button>
        <PermissionNote id={publishNote} reason={gates.publish} />
      </div>
    </section>
  );
}

function SectionLabel({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <h2 className="m-0 mb-2.5 mt-5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle first:mt-0">
      {children}
    </h2>
  );
}

export function VersionsTemplate({
  currentVersion,
  versions,
  proposals,
  tripleDiffs,
  warningCount,
  entities,
  onStageChange,
  onReviewChange,
  onRequestChanges,
  onViewOnCanvas,
  onViewRules,
  gates,
}: Readonly<VersionsTemplateProps>) {
  const { toast } = useToast();
  const [overlays, setOverlays] = useState<Readonly<Partial<Record<string, Overlay>>>>(
    {},
  );
  const [created, setCreated] = useState<readonly Proposal[]>([]);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [propFormOpen, setPropFormOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [advDiffKey, setAdvDiffKey] = useState<string | null>(null);
  const [stagingFor, setStagingFor] = useState<string | null>(null);
  const [requestingFor, setRequestingFor] = useState<string | null>(null);
  const [publishedBanner, setPublishedBanner] = useState<string | null>(null);

  const view = useMemo(
    () => [...created, ...proposals].map((p) => applyOverlay(p, overlays[p.id])),
    [created, proposals, overlays],
  );
  const viewing = view.find((p) => p.id === viewingId);
  const sessionMerged = view.filter((p) => overlays[p.id]?.status === "merged");
  const mergedNames = sessionMerged.map((p) => `“${p.name}”`).join(", ");
  const draftNote =
    sessionMerged.length === 0
      ? "Draft: no unpublished changes — merge a proposal to stage the next version."
      : `Draft: ${String(sessionMerged.reduce((n, p) => n + p.changes.length, 0))} changes since ${currentVersion} — merged from ${mergedNames}.`;

  const patchOverlay = (id: string, patch: (cur: Overlay) => Overlay) => {
    setOverlays((cur) => ({ ...cur, [id]: patch(cur[id] ?? {}) }));
  };

  const toggleReviewed = (proposal: Proposal, entity: string, reviewed: boolean) => {
    patchOverlay(proposal.id, (cur) => ({
      ...cur,
      reviewed: { ...cur.reviewed, [entity]: reviewed },
    }));
    const after = proposal.changes.filter((c) =>
      c.entity === entity ? reviewed : c.reviewed,
    ).length;
    if (reviewed && after === proposal.changes.length)
      toast(
        "success",
        `All ${String(after)} changes on “${proposal.name}” reviewed — ready to merge.`,
      );
  };

  const merge = (proposal: Proposal, hadConflicts: boolean) => {
    patchOverlay(proposal.id, (cur) => ({
      ...cur,
      status: "merged",
      mergedOn: "Just now",
      softNote: hadConflicts,
    }));
    toast(
      "success",
      `Merged “${proposal.name}” into main — ${String(proposal.changes.length)} changes now on the draft.`,
      hadConflicts ? { actionLabel: "View in Rules", onAction: onViewRules } : undefined,
    );
  };

  const nextVersion = nextVersionId(currentVersion);

  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="mx-auto max-w-[860px] px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Versions & changes"
          sub="Change happens on proposals — reviewed entity by entity, merged into the draft, then published as a frozen version with a full who-did-what history (PROV-O)."
          actions={
            <Button
              size="md"
              onClick={() => {
                setAdvDiffKey("draft");
              }}
            >
              <Icon name="git" size={13} />
              Advanced
            </Button>
          }
        />
        {publishedBanner !== null && (
          <div
            role="status"
            className="mb-4 flex items-center gap-2.5 rounded-lg border border-success/45 bg-success/8 px-3.5 py-2 text-md text-text"
          >
            <span aria-hidden className="text-success">
              <CheckIcon size={14} strokeWidth={2.2} />
            </span>
            <span>{publishedBanner}</span>
            <IconButton
              size="sm"
              aria-label="Dismiss"
              className="ml-auto"
              onClick={() => {
                setPublishedBanner(null);
              }}
            >
              <Icon name="x" size={12} />
            </IconButton>
          </div>
        )}
        {viewing !== undefined && viewing.status === "open" && (
          <BranchBanner
            proposalName={viewing.name}
            onExit={() => {
              setViewingId(null);
            }}
          />
        )}
        <CurrentVersionCard
          currentVersion={currentVersion}
          warningCount={warningCount}
          draftNote={draftNote}
          onStartProposal={() => {
            setPropFormOpen(true);
          }}
          onOpenPublish={() => {
            setPublishOpen(true);
          }}
          gates={gates}
        />
        <SectionLabel>Proposals</SectionLabel>
        <div>
          {view.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              open={viewingId === proposal.id}
              onOpen={(id) => {
                setViewingId((cur) => (cur === id ? null : id));
              }}
            >
              <ProposalDetail
                proposal={proposal}
                softNote={overlays[proposal.id]?.softNote === true}
                onToggleReviewed={(entity, reviewed) => {
                  toggleReviewed(proposal, entity, reviewed);
                }}
                onReviewChange={
                  onReviewChange === undefined
                    ? undefined
                    : (seq, status, reviewNote) => {
                        onReviewChange(proposal.id, seq, status, reviewNote);
                      }
                }
                onApprove={() => {
                  toast(
                    "success",
                    `Approved — ${String(proposal.approvals + 1)} of 2 required approvals on “${proposal.name}”.`,
                  );
                }}
                onRequestChanges={() => {
                  // Draft → the submit-for-review handoff (no note). Open →
                  // open the note drawer so the reviewer can say what to fix.
                  if (proposal.status === "draft")
                    toast(
                      "info",
                      `${proposal.name} submitted for review — reviewers notified.`,
                    );
                  else setRequestingFor(proposal.id);
                }}
                onOpenDiff={() => {
                  setAdvDiffKey("draft");
                }}
                onStageChange={() => {
                  setStagingFor(proposal.id);
                }}
                onMerge={() => {
                  merge(proposal, proposal.conflicts.length > 0);
                }}
                onViewRules={onViewRules}
                gates={gates}
              />
            </ProposalCard>
          ))}
        </div>
        <SectionLabel>Published versions</SectionLabel>
        <VersionTimeline
          versions={timelineVersions(versions, tripleDiffs, warningCount)}
          onDiff={(id) => {
            setAdvDiffKey(id);
          }}
          onViewOnCanvas={onViewOnCanvas}
        />
      </div>

      <ProposalFormDrawer
        open={propFormOpen}
        onClose={() => {
          setPropFormOpen(false);
        }}
        onCreate={(name, intent) => {
          const proposal: Proposal = {
            id: `p-${String(Date.now())}`,
            name,
            status: "open",
            owner: "Gareth Williams",
            opened: "Just now",
            intent: intent === "" ? "No intent recorded yet." : intent,
            approvals: 0,
            changes: [],
            conflicts: [],
          };
          setCreated((cur) => [proposal, ...cur]);
          setPropFormOpen(false);
          setViewingId(proposal.id);
          toast("success", `Proposal “${name}” created — you're now viewing its branch.`);
        }}
      />
      <PublishDrawer
        open={publishOpen}
        currentVersion={currentVersion}
        nextVersion={nextVersion}
        warningCount={warningCount}
        changes={draftChangesOf(sessionMerged)}
        mergedFrom={sessionMerged[0]?.name}
        onClose={() => {
          setPublishOpen(false);
        }}
        onPublish={() => {
          setPublishOpen(false);
          setPublishedBanner(
            `${nextVersion} published. prov:wasRevisionOf ${currentVersion} recorded · compliance snapshot frozen (SHACL pass, ${String(warningCount)} warnings · OWL consistent) — this prototype keeps showing ${currentVersion} data.`,
          );
          toast(
            "success",
            `${nextVersion} published — changes frozen, team notified, answers re-grounded.`,
          );
        }}
      />
      <AdvancedDrawer
        open={advDiffKey !== null}
        diffKey={advDiffKey ?? "draft"}
        tripleDiffs={tripleDiffs}
        versions={versions}
        proposals={view}
        onClose={() => {
          setAdvDiffKey(null);
        }}
      />
      <RequestChangesDrawer
        open={requestingFor !== null}
        proposalName={view.find((p) => p.id === requestingFor)?.name ?? ""}
        ownerName={view.find((p) => p.id === requestingFor)?.owner ?? "the owner"}
        targets={
          view.find((p) => p.id === requestingFor)?.changes.map((c) => c.entity) ?? []
        }
        onClose={() => {
          setRequestingFor(null);
        }}
        onSubmit={(note, target) => {
          const proposal = view.find((p) => p.id === requestingFor);
          if (requestingFor !== null) onRequestChanges?.(requestingFor, note, target);
          setRequestingFor(null);
          toast(
            "success",
            `Changes requested — ${proposal?.owner ?? "the owner"} notified with your note${
              target === undefined ? "" : ` about “${target}”`
            }.`,
          );
        }}
      />
      <ChangeFormDrawer
        open={stagingFor !== null}
        proposalName={view.find((p) => p.id === stagingFor)?.name ?? ""}
        kinds={changeKinds(view)}
        entities={entities}
        onClose={() => {
          setStagingFor(null);
        }}
        onSubmit={async (change) => {
          if (stagingFor === null) return;
          await onStageChange(stagingFor, change);
          setStagingFor(null);
          toast(
            "success",
            `Staged “${change.entity}” on the proposal — ready for review.`,
          );
        }}
      />
    </main>
  );
}
