"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Spinner } from "@ui/atoms/Spinner";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";

import { api, toProblem } from "@/lib/api/client";
import type {
  DerivationRunDetailView,
  DerivationRunsResponse,
} from "@/lib/schemas/reason";

import {
  cardHeadline,
  deriveCards,
  isExpanded,
  pendingAfterTicks,
  resolveActiveId,
  ticksFor,
} from "./derivationsDerive";

/**
 * DerivationsPanel — the Rules → Derivations tab (Phase 3b task 2,
 * .claude/plans/axioms-and-reasoner.md §19.6). Review is BY RULE, not by
 * fact (Part I §3 decision 3): one card per axiom, its plain-English facts
 * underneath with per-fact tick boxes, an Apply button whose count updates
 * live and stays disabled — apply lands with the review loop in Phase 4.
 *
 * Self-contained rather than props-driven like its sibling panels: the
 * template that hosts it (AxiomsTemplate.tsx) and its route container
 * (rules/page.tsx) are shared files this worktree does not touch, and this
 * tab needs its own data (the run picker, the selected run's facts) that no
 * other tab reads. "Edit rule and re-preview" reuses the existing `?axiom=`
 * deep link (rules/page.tsx already opens the check drawer from it) instead
 * of wiring a new callback through those shared files.
 */
export function DerivationsPanel() {
  const router = useRouter();
  const runsQuery = useQuery({
    queryKey: ["derivation-runs"],
    queryFn: () => api<DerivationRunsResponse>("/api/v1/derivations/runs"),
  });
  const runs = runsQuery.data?.data.runs ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeId = resolveActiveId(selectedId, runs);

  const detailQuery = useQuery({
    queryKey: ["derivation-run", activeId],
    queryFn: () =>
      api<DerivationRunDetailView>(`/api/v1/derivations/runs/${activeId ?? ""}`),
    enabled: activeId !== null,
  });

  const [ticked, setTicked] = useState<Readonly<Record<string, ReadonlySet<number>>>>({});
  const [expanded, setExpanded] = useState<Readonly<Record<string, boolean>>>({});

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
      </div>
      {detailQuery.isPending && <RunsLoading label="Loading run" />}
      {detailQuery.isError && <RunsError detail={toProblem(detailQuery.error).detail} />}
      {detail !== undefined && cards.length === 0 && (
        <EmptyState icon="zap" title="This run derived nothing">
          No rule fired on this graph.
        </EmptyState>
      )}
      {cards.map((card) => (
        <DerivationCardView
          key={card.axiomIri}
          card={card}
          ticked={ticksFor(ticked, card.axiomIri)}
          expanded={isExpanded(expanded, card.axiomIri)}
          onToggleExpanded={(open) => {
            setExpanded((cur) => ({ ...cur, [card.axiomIri]: open }));
          }}
          onToggleFact={(seq, keep) => {
            setTicked((cur) => {
              const next = new Set(cur[card.axiomIri] ?? []);
              if (keep) next.delete(seq);
              else next.add(seq);
              return { ...cur, [card.axiomIri]: next };
            });
          }}
          onEditRule={() => {
            router.push(`/rules?tab=checks&axiom=${encodeURIComponent(card.axiomIri)}`);
          }}
        />
      ))}
    </div>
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
  card: ReturnType<typeof deriveCards>[number];
  ticked: ReadonlySet<number>;
  expanded: boolean;
  onToggleExpanded: (open: boolean) => void;
  onToggleFact: (seq: number, keep: boolean) => void;
  onEditRule: () => void;
}

function DerivationCardView({
  card,
  ticked,
  expanded,
  onToggleExpanded,
  onToggleFact,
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
          Preview the {card.facts.length} facts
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
                  disabled={persisted}
                  aria-label={`Keep "${fact.sentence}"`}
                  onChange={(event) => {
                    onToggleFact(fact.seq, event.target.checked);
                  }}
                />
                <span
                  className={excluded ? "text-text-subtle line-through" : "text-text"}
                >
                  {fact.sentence}
                </span>
                {persisted && (
                  <span className="ml-auto font-mono text-2xs text-text-subtle">
                    excluded — kept as an exception, never re-proposed
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </details>
      <div className="mt-3 flex gap-2">
        <Button variant="ghost" onClick={onEditRule}>
          Edit rule and re-preview
        </Button>
        <Button
          variant="gradient"
          disabled
          title="Apply lands with the review loop (Phase 4)."
        >
          Apply {pending.length} facts as one proposal
        </Button>
      </div>
    </div>
  );
}
