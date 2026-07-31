"use client";

import { useId, useMemo, useState } from "react";

import { Button } from "@ui/atoms/Button";
import { Icon } from "@ui/atoms/Icon";
import { PermissionNote, gated } from "@ui/atoms/PermissionNote";

import type { Gates } from "../permissions";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { CheckIcon } from "@ui/molecules/mutation-card/icons";
import { useToast } from "@ui/organisms/feedback/ToastProvider";
import { BranchBanner } from "@ui/organisms/proposals/BranchBanner";
import { ProposalCard } from "@ui/organisms/proposals/ProposalCard";
import { VersionTimeline } from "@ui/organisms/version-timeline/VersionTimeline";
import { useOpenOnToken } from "@ui/templates/workspace-shell/useOpenOnToken";

import type {
  MergeResponse,
  NewChange,
  NewProposal,
  Proposal,
  ProposalsResponse,
} from "@/lib/schemas/proposals";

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
 * Data arrives entirely via props — create/merge/publish are real BFF mutations
 * the caller owns (POST /api/v1/proposals, /proposals/\{id\}/merge, /versions); a
 * refetch of the `proposals` slice after each is what moves a card from "open"
 * to "merged" or freezes a new version onto the timeline, same as `onStageChange`
 * already worked before this change. The one thing kept as local state is the
 * per-entity "reviewed" checkbox and the last merge attempt's blocking violations
 * — see the comments below on each for why.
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
  /** Global "New proposal" token (`?newProposal=<uuid>`, Topbar/palette) — opens
   *  the proposal form drawer, same query-token convention as Explore's New
   *  entity/relationship. */
  openNewProposalToken?: string;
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
  /** POST /api/v1/proposals — "Start a change proposal". Resolves the created row. */
  onCreateProposal: (proposal: NewProposal) => Promise<Proposal>;
  /**
   * POST /api/v1/proposals/\{id\}/merge. A blocked merge (`merged: false`) resolves
   * normally — it is not thrown as an error — so the caller can name the SHACL
   * violations inline.
   */
  onMerge: (proposalId: string) => Promise<MergeResponse>;
  /** POST /api/v1/versions — the release note the publish drawer collects. */
  onPublish: (releaseNote: string) => Promise<void>;
  onViewOnCanvas: (versionId: string) => void;
  onViewRules?: () => void;
  /** Reasons the signed-in role may not stage, merge or publish; `{}` = it may. */
  gates?: Gates;
}

/**
 * `reviewed` (the changelog's mark-reviewed checkbox) has no BFF mutation to
 * persist it — `ProposalChangeSchema.reviewed` is set once at stage time and
 * there is no PATCH for it (unlike the AI-review `status` tri-state, which
 * does: `PATCH .../changes/{seq}`). Left as session-local UI state, same as
 * before; not superseded by this change, since nothing here builds that route.
 * ponytail: add PATCH .../changes/\{seq\}/reviewed if this needs to survive a
 * refresh.
 */
interface ReviewOverlay {
  reviewed?: Readonly<Record<string, boolean>>;
}

function applyOverlay(proposal: Proposal, overlay: ReviewOverlay | undefined): Proposal {
  if (overlay === undefined) return proposal;
  return {
    ...proposal,
    changes: proposal.changes.map((c) => ({
      ...c,
      reviewed: overlay.reviewed?.[c.entity] ?? c.reviewed,
    })),
  };
}

/**
 * Publish-drawer rows derived from every merged-but-unpublished proposal.
 *
 * ponytail: "unpublished" here means status === "merged", full stop — nothing in
 * the schema links a proposal to the version it was frozen into, so a proposal
 * merged before an EARLIER publish looks identical to one merged after it. Upgrade
 * path: a `published_in_version_id` column on `proposal`, set inside
 * `publishVersion`'s transaction (src/lib/store/versions.ts) the same run it mints
 * the version row.
 */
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
  openNewProposalToken,
  onStageChange,
  onReviewChange,
  onRequestChanges,
  onCreateProposal,
  onMerge,
  onPublish,
  onViewOnCanvas,
  onViewRules,
  gates,
}: Readonly<VersionsTemplateProps>) {
  const { toast } = useToast();
  const [overlays, setOverlays] = useState<
    Readonly<Partial<Record<string, ReviewOverlay>>>
  >({});
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [propFormOpen, setPropFormOpen] = useState(false);
  useOpenOnToken(openNewProposalToken, () => {
    setPropFormOpen(true);
  });
  const [publishOpen, setPublishOpen] = useState(false);
  const [advDiffKey, setAdvDiffKey] = useState<string | null>(null);
  const [stagingFor, setStagingFor] = useState<string | null>(null);
  const [requestingFor, setRequestingFor] = useState<string | null>(null);
  // The LAST merge attempt's response per proposal id — a blocked merge (`merged:
  // false`) is a normal outcome, named here, not thrown as a toast error. Cleared
  // the moment a merge on that proposal goes through.
  const [blocking, setBlocking] = useState<
    Readonly<Partial<Record<string, MergeResponse["blocking"]>>>
  >({});

  const view = useMemo(
    () => proposals.map((p) => applyOverlay(p, overlays[p.id])),
    [proposals, overlays],
  );
  const viewing = view.find((p) => p.id === viewingId);
  const merged = view.filter((p) => p.status === "merged");
  const mergedNames = merged.map((p) => `“${p.name}”`).join(", ");
  const draftNote =
    merged.length === 0
      ? "Draft: no unpublished changes — merge a proposal to stage the next version."
      : `Draft: ${String(merged.reduce((n, p) => n + p.changes.length, 0))} changes since ${currentVersion} — merged from ${mergedNames}.`;

  const toggleReviewed = (proposal: Proposal, entity: string, reviewed: boolean) => {
    setOverlays((cur) => ({
      ...cur,
      [proposal.id]: { reviewed: { ...cur[proposal.id]?.reviewed, [entity]: reviewed } },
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

  const handleMerge = async (proposal: Proposal) => {
    try {
      const result = await onMerge(proposal.id);
      if (result.merged) {
        setBlocking((cur) => ({ ...cur, [proposal.id]: undefined }));
        toast(
          "success",
          `Merged “${proposal.name}” into main — ${String(result.added)} triples added${
            result.removed > 0 ? `, ${String(result.removed)} removed` : ""
          }.`,
        );
      } else {
        // Refused, not failed — named inline on the proposal, no toast.
        setBlocking((cur) => ({ ...cur, [proposal.id]: result.blocking }));
      }
    } catch (error) {
      // A real failure (already merged, forbidden, network) — unlike a refused
      // gate above, this IS an error, so it gets the toast the others get.
      toast("error", error instanceof Error ? error.message : "Could not merge.");
    }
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
                softNote={proposal.status === "merged" && proposal.conflicts.length > 0}
                blocking={blocking[proposal.id]}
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
                  void handleMerge(proposal);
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
          void (async () => {
            try {
              const created = await onCreateProposal({
                name,
                intent: intent === "" ? undefined : intent,
              });
              setPropFormOpen(false);
              setViewingId(created.id);
              toast(
                "success",
                `Proposal “${name}” created — you're now viewing its branch.`,
              );
            } catch (error) {
              toast(
                "error",
                error instanceof Error ? error.message : "Could not create the proposal.",
              );
            }
          })();
        }}
      />
      <PublishDrawer
        open={publishOpen}
        currentVersion={currentVersion}
        nextVersion={nextVersion}
        warningCount={warningCount}
        changes={draftChangesOf(merged)}
        mergedFrom={merged[0]?.name}
        onClose={() => {
          setPublishOpen(false);
        }}
        onPublish={(releaseNote) => {
          void (async () => {
            try {
              await onPublish(releaseNote);
              setPublishOpen(false);
              toast(
                "success",
                `${nextVersion} published — prov:wasRevisionOf ${currentVersion} recorded, changes frozen, answers re-grounded.`,
              );
            } catch (error) {
              toast(
                "error",
                error instanceof Error ? error.message : "Could not publish the version.",
              );
            }
          })();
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
