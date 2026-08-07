"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@ui/atoms/Button";
import { pluralWord } from "../versions/versionsDerive";
import { cx } from "@ui/atoms/cx";
import { Spinner } from "@ui/atoms/Spinner";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { ConfirmModal } from "@ui/organisms/feedback/ConfirmModal";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { useGates } from "@/app/(workspace)/useGates";
import { api, toProblem } from "@/lib/api/client";
import type {
  ApplyRunResponse,
  DerivationRunDetailView,
  DerivationRunsResponse,
  ExcludeFactsResponse,
  ProofResponse,
} from "@/lib/schemas/reason";

import {
  cardHeadline,
  deriveCards,
  isExpanded,
  pendingAfterTicks,
  resolveActiveId,
  ticksFor,
} from "./derivationsDerive";
import { useAxiomsDrawers, type WhyDrawerSeed } from "./useAxiomsDrawers";
import { flattenProof } from "./whyDerive";
import { WhyDrawer } from "./WhyDrawer";

/**
 * DerivationsPanel — the Rules → Derivations tab (Phase 3b task 2, wired
 * live in Phase 4 task 6).
 * Review is BY RULE, not by fact (Part I §3 decision 3): one card per axiom,
 * its plain-English facts underneath with per-fact tick boxes.
 *
 * Excluding is one-way: `POST .../exclusions` persists an `axiom_exception`
 * keyed by the fact's full conclusion identity (warning 4), and there is no
 * un-exclude route — permanent, immediate and irreversible, so unchecking a
 * box opens a `ConfirmModal` (council remediation T10, finding 2) instead of
 * firing the mutation straight away; only a confirmed exclusion ticks the
 * fact and posts. The box then disables itself once the refetch shows
 * `status: "excluded"`. `ticked` therefore only covers the gap between
 * confirm and refetch (an in-flight/optimistic overlay), not a staged
 * multi-fact batch.
 *
 * Apply is ONE button at the PANEL level, not one per card: `apply.ts`
 * (task 3, frozen) stages the run's entire pending set as a single
 * proposal, one ADD change per axiom. A per-card Apply would need to
 * permanently exclude every other card's facts just to scope the call,
 * which is the wrong tool — ticks already persist their own exclusions via
 * direct `POST /exclusions` calls, so panel Apply sends `{}` and gets
 * whatever survived. (The Phase 3b guide's per-card disabled button is
 * superseded by this — THE LAW: deleted in this same change.)
 *
 * Self-contained rather than props-driven like its sibling panels: the
 * template that hosts it (AxiomsTemplate.tsx) and its route container
 * (rules/page.tsx) are shared files this worktree does not touch, and this
 * tab needs its own data (the run picker, the selected run's facts) that no
 * other tab reads. "Edit rule and re-preview" reuses the existing `?axiom=`
 * deep link plus a `&repreview=1` flag rules/page.tsx reads to start a new
 * run and land back here on it once the rule is saved.
 */
interface ExcludeTarget {
  axiomIri: string;
  seq: number;
  sentence: string;
}

/** Confirm-before-exclude state, pulled out of `DerivationsPanel`'s own body
 *  to keep its complexity under the lint ceiling (.SPEC.md §11) — same
 *  reasoning as `resolveActiveId`/`ticksFor` in `derivationsDerive.ts`.
 *  Excluding is permanent (council remediation T10, finding 2): nothing
 *  ticks or posts until `confirm` runs. */
function useExcludeConfirm(
  mutate: (seq: number) => void,
  setTicked: (
    updater: (
      cur: Readonly<Record<string, ReadonlySet<number>>>,
    ) => Readonly<Record<string, ReadonlySet<number>>>,
  ) => void,
) {
  const [excluding, setExcluding] = useState<ExcludeTarget | null>(null);
  return {
    excluding,
    request: setExcluding,
    cancel: () => {
      setExcluding(null);
    },
    confirm: () => {
      if (excluding === null) return;
      const target = excluding;
      setTicked((cur) => {
        const next = new Set(cur[target.axiomIri] ?? []);
        next.add(target.seq);
        return { ...cur, [target.axiomIri]: next };
      });
      mutate(target.seq);
    },
  };
}

export function DerivationsPanel() {
  /*
   * Self-fetching panel, so no `editGate` arrives from the template. Applying a
   * run stages a proposal, which is a Steward action, and this button asked
   * nobody before doing it.
   */
  const gates = useGates();
  const applyReason = gates.stage;
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { why, openWhy, closeWhy } = useAxiomsDrawers();

  const runsQuery = useQuery({
    queryKey: ["derivation-runs"],
    queryFn: () => api<DerivationRunsResponse>("/api/v1/derivations/runs"),
  });
  const runs = runsQuery.data?.data.runs ?? [];
  // "Edit rule and re-preview" (rules/page.tsx) lands back here on the run it
  // just started via `?run=<id>`; a plain tab switch has no `run` param and
  // falls through to `resolveActiveId`'s latest-done default, unchanged.
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    searchParams.get("run"),
  );
  const activeId = resolveActiveId(selectedId, runs);

  const detailQuery = useQuery({
    queryKey: ["derivation-run", activeId],
    queryFn: () =>
      api<DerivationRunDetailView>(`/api/v1/derivations/runs/${activeId ?? ""}`),
    enabled: activeId !== null,
  });

  const [ticked, setTicked] = useState<Readonly<Record<string, ReadonlySet<number>>>>({});
  const [expanded, setExpanded] = useState<Readonly<Record<string, boolean>>>({});

  const exclude = useMutation({
    mutationFn: (seq: number) =>
      api<ExcludeFactsResponse>(`/api/v1/derivations/runs/${activeId ?? ""}/exclusions`, {
        method: "POST",
        body: JSON.stringify({ seqs: [seq] }),
      }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["derivation-run", activeId] }),
  });
  const excludeConfirm = useExcludeConfirm(exclude.mutate, setTicked);

  const apply = useMutation({
    mutationFn: () =>
      api<ApplyRunResponse>(`/api/v1/derivations/runs/${activeId ?? ""}/apply`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (result) => {
      toast("success", `Applied ${String(result.data.applied)} facts as one proposal.`, {
        actionLabel: "View on Versions",
        onAction: () => {
          router.push("/versions");
        },
      });
    },
    onError: (error: unknown) => {
      toast("error", toProblem(error).detail ?? "Apply failed.");
    },
  });

  const proofQuery = useQuery({
    queryKey: ["derivation-proof", why.seed?.runId, why.seed?.seq],
    queryFn: () =>
      api<ProofResponse>(
        `/api/v1/derivations/runs/${why.seed?.runId ?? ""}/facts/${String(why.seed?.seq ?? 0)}/proof`,
      ),
    enabled: why.open && why.seed !== null,
  });

  if (runsQuery.isPending) {
    return <RunsLoading />;
  }
  if (runsQuery.isError) {
    return <RunsError detail={toProblem(runsQuery.error).detail} />;
  }
  if (runs.length === 0) {
    return (
      <EmptyState icon="zap" title="No derivation runs yet">
        A derivation works out new facts from facts already in the model. Nothing is
        written until a run is applied, and a run applies as one proposal.
      </EmptyState>
    );
  }

  const detail = detailQuery.data?.data;
  const cards = detail === undefined ? [] : deriveCards(detail);
  const totalPending = cards.reduce(
    (sum, card) => sum + pendingAfterTicks(card, ticksFor(ticked, card.axiomIri)).length,
    0,
  );
  const showApply = detail !== undefined && cards.length > 0;
  const cardsEmpty = detail !== undefined && cards.length === 0;

  return (
    <div>
      <p className="mb-4 mt-0 text-md text-text-muted">
        A derivation works out new facts from facts already in the model. Nothing is
        written until a run is applied, and a run applies as one proposal.
      </p>
      <div className="mb-4 flex items-center gap-2">
        <label htmlFor="derivation-run-picker" className="text-sm text-text-subtle">
          Run
        </label>
        <select
          id="derivation-run-picker"
          className="rounded-md border border-border bg-raised px-2 py-1.5 text-sm text-text"
          value={activeId ?? ""}
          onChange={(event) => {
            setSelectedId(event.target.value);
          }}
        >
          {runs.map((run) => (
            <option key={run.id} value={run.id}>
              {run.startedAt} — {run.status}
            </option>
          ))}
        </select>
        <ApplyButton
          visible={showApply}
          pending={totalPending}
          busy={apply.isPending}
          reason={applyReason}
          onApply={() => void apply.mutateAsync()}
        />
      </div>
      <RunDetailStatus query={detailQuery} cardsEmpty={cardsEmpty} />
      {cards.map((card) => (
        <DerivationCardView
          key={card.axiomIri}
          runId={activeId ?? ""}
          card={card}
          ticked={ticksFor(ticked, card.axiomIri)}
          expanded={isExpanded(expanded, card.axiomIri)}
          onToggleExpanded={(open) => {
            setExpanded((cur) => ({ ...cur, [card.axiomIri]: open }));
          }}
          onExcludeFact={(seq, sentence) => {
            excludeConfirm.request({ axiomIri: card.axiomIri, seq, sentence });
          }}
          onWhy={(seed) => {
            openWhy(seed);
          }}
          onEditRule={() => {
            router.push(
              `/rules?tab=checks&axiom=${encodeURIComponent(card.axiomIri)}&repreview=1`,
            );
          }}
        />
      ))}
      <WhyDrawerContainer
        why={why}
        proofQuery={proofQuery}
        onClose={closeWhy}
        onEditRule={(axiomIri) => {
          closeWhy();
          router.push(`/rules?tab=checks&axiom=${encodeURIComponent(axiomIri)}`);
        }}
      />
      <ExcludeConfirmDialog excludeConfirm={excludeConfirm} />
    </div>
  );
}

/** The confirm-before-exclude dialog, pulled out of `DerivationsPanel`'s own
 *  return so its `??` fallback doesn't count toward the parent's cyclomatic
 *  complexity ceiling — same reasoning as `WhyDrawerContainer` below. */
function ExcludeConfirmDialog({
  excludeConfirm,
}: Readonly<{
  excludeConfirm: ReturnType<typeof useExcludeConfirm>;
}>) {
  const sentence = excludeConfirm.excluding?.sentence ?? "";
  return (
    <ConfirmModal
      open={excludeConfirm.excluding !== null}
      title="Exclude this fact?"
      body={
        <>
          Excluding is permanent. &ldquo;{sentence}&rdquo; will never be proposed again by
          this rule.
        </>
      }
      confirmLabel="Exclude"
      onConfirm={excludeConfirm.confirm}
      onClose={excludeConfirm.cancel}
    />
  );
}

function ApplyButton({
  visible,
  pending,
  busy,
  reason,
  onApply,
}: Readonly<{
  visible: boolean;
  pending: number;
  busy: boolean;
  reason?: string;
  onApply: () => void;
}>) {
  if (!visible) return null;
  const noteId = "derivations-apply-note";
  return (
    <span className="ml-auto flex items-center gap-2">
      <PermissionNote id={noteId} reason={reason} />
      <Button
        variant="gradient"
        // The gate is `gated()`'s job; this only covers real in-flight state.
        disabled={reason === undefined && (busy || pending === 0)}
        {...gated(reason, noteId)}
        onClick={onApply}
      >
        Apply {String(pending)} facts as one proposal
      </Button>
    </span>
  );
}

function RunDetailStatus({
  query,
  cardsEmpty,
}: Readonly<{
  query: { isPending: boolean; isError: boolean; error: unknown };
  cardsEmpty: boolean;
}>) {
  if (query.isPending) return <RunsLoading label="Loading run" />;
  if (query.isError) return <RunsError detail={toProblem(query.error).detail} />;
  if (cardsEmpty) {
    return (
      <EmptyState icon="zap" title="This run derived nothing">
        No rule fired on this graph.
      </EmptyState>
    );
  }
  return null;
}

function WhyDrawerContainer({
  why,
  proofQuery,
  onClose,
  onEditRule,
}: Readonly<{
  why: ReturnType<typeof useAxiomsDrawers>["why"];
  proofQuery: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    data: { data: ProofResponse } | undefined;
  };
  onClose: () => void;
  onEditRule: (axiomIri: string) => void;
}>) {
  const seed = why.seed;
  return (
    <WhyDrawer
      open={why.open}
      factSentence={seed?.sentence ?? ""}
      loading={proofQuery.isPending}
      error={proofQuery.isError ? toProblem(proofQuery.error).detail : undefined}
      rows={proofQuery.data === undefined ? [] : flattenProof(proofQuery.data.data.proof)}
      onClose={onClose}
      onEditRule={seed === null ? undefined : () => onEditRule(seed.axiomIri)}
    />
  );
}

function RunsLoading({
  label = "Loading derivation runs",
}: Readonly<{ label?: string }>) {
  return (
    <div className="flex items-center gap-2.5 py-8 text-md text-text-muted">
      <Spinner size={18} label={label} />
      {label}…
    </div>
  );
}

function RunsError({ detail }: Readonly<{ detail?: string }>) {
  return (
    <EmptyState icon="shield" title="Could not load derivation runs">
      {detail ?? "Try again."}
    </EmptyState>
  );
}

interface DerivationCardViewProps {
  runId: string;
  card: ReturnType<typeof deriveCards>[number];
  ticked: ReadonlySet<number>;
  expanded: boolean;
  onToggleExpanded: (open: boolean) => void;
  onExcludeFact: (seq: number, sentence: string) => void;
  onWhy: (seed: WhyDrawerSeed) => void;
  onEditRule: () => void;
}

function DerivationCardView({
  runId,
  card,
  ticked,
  expanded,
  onToggleExpanded,
  onExcludeFact,
  onWhy,
  onEditRule,
}: Readonly<DerivationCardViewProps>) {
  const pending = pendingAfterTicks(card, ticked);
  return (
    <div className="mb-4 rounded-lg border border-border bg-surface p-3">
      <div className="mb-1 flex items-center gap-2">
        <b className="text-md text-text">{card.label}</b>
        <span className="rounded-full bg-overlay px-2 py-0.5 text-2xs uppercase tracking-[.06em] text-text-subtle">
          derivation
        </span>
        <span
          className={cx(
            "ml-auto font-mono text-2xs",
            card.monotonic ? "text-success" : "text-danger",
          )}
          title={
            card.monotonic
              ? "Monotonicity check — this rule only adds facts, so the reasoner is guaranteed to finish."
              : (card.monotonicDetail ?? "Not monotone.")
          }
        >
          {card.monotonic ? "safe · only adds facts" : "blocked · not monotone"}
        </span>
      </div>
      <p className="mb-2 text-sm text-text-muted">{cardHeadline(card)}</p>
      <details
        open={expanded}
        onToggle={(event) => {
          onToggleExpanded((event.target as HTMLDetailsElement).open);
        }}
      >
        <summary className="cursor-pointer text-sm text-accent">
          Preview {pluralWord(card.facts.length, "fact")} — keeping {pending.length}
        </summary>
        <div className="mt-2 flex flex-col gap-1">
          {card.facts.map((fact) => {
            const persisted = fact.status === "excluded";
            const excluded = persisted || ticked.has(fact.seq);
            return (
              <label
                key={fact.seq}
                className="flex items-center gap-2 border-b border-border-soft py-1 text-sm"
              >
                <input
                  type="checkbox"
                  checked={!excluded}
                  disabled={excluded}
                  aria-label={`Keep "${fact.sentence}"`}
                  onChange={(event) => {
                    if (!event.target.checked) onExcludeFact(fact.seq, fact.sentence);
                  }}
                />
                <span
                  className={excluded ? "text-text-subtle line-through" : "text-text"}
                >
                  {fact.sentence}
                </span>
                <button
                  type="button"
                  className="ml-auto font-mono text-2xs text-accent underline-offset-2 hover:underline"
                  onClick={() => {
                    onWhy({
                      runId,
                      seq: fact.seq,
                      sentence: fact.sentence,
                      axiomIri: card.axiomIri,
                    });
                  }}
                >
                  {persisted
                    ? "excluded — kept as an exception, never re-proposed"
                    : "Why?"}
                </button>
              </label>
            );
          })}
        </div>
      </details>
      <div className="mt-3 flex gap-2">
        <Button variant="ghost" onClick={onEditRule}>
          Edit rule and re-preview
        </Button>
      </div>
    </div>
  );
}
