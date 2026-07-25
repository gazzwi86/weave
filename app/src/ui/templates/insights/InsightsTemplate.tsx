"use client";

import { useState } from "react";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { Icon } from "@ui/atoms/Icon";
import { Select } from "@ui/atoms/select/Select";
import { EmptyState } from "@ui/molecules/empty-state/EmptyState";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { Drawer } from "@ui/organisms/feedback/Drawer";
import { useToast } from "@ui/organisms/feedback/ToastProvider";

import { INSIGHTS, LAST_RUN, REASONER_PROFILE } from "./insightsData";
import type { Insight } from "./insightsData";

/**
 * InsightsTemplate — the mock's `#sub-ce-reasoning` screen: reasoner run
 * panel (profile chip, last run, +N-inferred-links chip derived from the
 * insight list), consistency banner, and the insights feed — each card with
 * a Why→justification expansion and an Apply→pick-a-proposal flow (Drawer +
 * toast). Insights are canned (`insightsData.ts`) until a BFF reasoner slice
 * exists; the graph version and proposal options are data-derived props.
 */
export interface InsightProposalOption {
  id: string;
  name: string;
}

export interface InsightsTemplateProps {
  /** Published graph version the reasoner ran against (explore-graph slice). */
  currentVersion: string;
  /** Open proposals for the Apply flow. */
  proposals: readonly InsightProposalOption[];
  insights?: readonly Insight[];
  onOpenEntity?: (id: string) => void;
  onViewCanvas?: () => void;
}

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-raised px-2 py-0.5 font-mono text-xs text-text-muted";

function InsightCard({
  insight,
  open,
  onToggleWhy,
  onApply,
  onOpenEntity,
}: Readonly<{
  insight: Insight;
  open: boolean;
  onToggleWhy: () => void;
  onApply: () => void;
  onOpenEntity?: (id: string) => void;
}>) {
  return (
    <div className="mb-2.5 rounded-lg border border-border bg-surface px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden
          className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-[7px] bg-accent-soft text-accent"
        >
          <Icon name="brain" size={12} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-md font-semibold text-text">{insight.claim}</div>
          <div className="mt-0.5 font-mono text-sm text-text-subtle">⊨ {insight.how}</div>
        </div>
        <Button aria-expanded={open} onClick={onToggleWhy}>
          Why
        </Button>
        <Button variant="line" onClick={onApply}>
          Apply
        </Button>
      </div>
      {open && (
        <div className="mt-3 border-t border-border-soft pt-2.5">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-[.06em] text-text-subtle">
            Justification — minimal axiom set
          </div>
          {insight.steps.map((step, i) => (
            <div key={step.text} className="flex gap-2 py-1 text-md text-text-muted">
              <span className="font-mono text-sm text-text-subtle">{i + 1}.</span>
              <span>
                {step.text}{" "}
                <button
                  type="button"
                  onClick={() => onOpenEntity?.(step.entityId)}
                  className="cursor-pointer border-none bg-transparent p-0 font-[inherit] text-[length:inherit] text-accent hover:underline"
                >
                  {step.entityLabel} →
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function InsightsTemplate({
  currentVersion,
  proposals,
  insights = INSIGHTS,
  onOpenEntity,
  onViewCanvas,
}: Readonly<InsightsTemplateProps>) {
  const { toast } = useToast();
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [applyIdx, setApplyIdx] = useState<number | null>(null);
  const [proposalId, setProposalId] = useState(proposals[0]?.id ?? "new");

  const applying = applyIdx === null ? undefined : insights[applyIdx];

  const applyInference = () => {
    const name =
      proposals.find((p) => p.id === proposalId)?.name ?? "Reasoner suggestions";
    setApplyIdx(null);
    toast("success", `Added to proposal “${name}” as an ADD change.`);
  };

  return (
    <div className="mx-auto max-w-[820px] px-8 py-7">
      <PageHeader
        eyebrow="Constitution"
        title="Insights"
        sub="What the model works out on its own. Every inference comes with its justification, and can be applied as a change on a proposal — or overlaid on the Explore canvas as dashed “inferred” links."
      />
      <div className="mb-3 flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-md">
        <span
          className={CHIP}
          title="The reasoning ruleset used. OWL 2 RL is a fast, rule-based profile — a good fit for business models."
        >
          profile · {REASONER_PROFILE}
        </span>
        <span className="text-text-muted">
          Last run <b className="text-text">{LAST_RUN.when}</b> · {LAST_RUN.seconds}s
        </span>
        <span
          className={cx(CHIP, "border-accent/45 text-accent")}
          title="Connections the reasoner worked out that nobody typed in — e.g. the barista serves Front of House because they perform its tasks."
        >
          +{insights.length} inferred links
        </span>
        <span className="flex-1" />
        <Button
          onClick={() => {
            toast(
              "success",
              `Reasoner re-run on the ${currentVersion} graph — no new inferences, still consistent.`,
            );
          }}
        >
          Run again
        </Button>
        <Button
          onClick={() => {
            onViewCanvas?.();
            toast(
              "info",
              "Turn on “Inferred links” in the Explore legend to see these as dashed edges.",
            );
          }}
        >
          View on canvas
        </Button>
      </div>
      <div className="mb-5 flex items-center gap-2.5 rounded-lg border border-success/35 bg-success/8 px-3.5 py-2.5 text-md text-text-muted">
        <span aria-hidden className="text-success">
          <Icon name="check-all" size={14} strokeWidth={2.2} />
        </span>
        <span>
          <b className="text-text">Consistent</b> — no contradictions, no unsatisfiable
          types in the {currentVersion} graph.
        </span>
      </div>
      <h6 className="mb-2.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
        Insights — inferred, not asserted
      </h6>
      {insights.length === 0 ? (
        <EmptyState icon="brain" title="Nothing inferred">
          The reasoner found no new connections on the {currentVersion} graph — as the
          model grows richer, inferences will appear here.
        </EmptyState>
      ) : (
        insights.map((insight, i) => (
          <InsightCard
            key={insight.claim}
            insight={insight}
            open={openIdx === i}
            onToggleWhy={() => {
              setOpenIdx(openIdx === i ? null : i);
            }}
            onApply={() => {
              setApplyIdx(i);
            }}
            onOpenEntity={onOpenEntity}
          />
        ))
      )}
      <Drawer
        open={applying !== undefined}
        title="Apply inference as a change"
        icon={
          <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
            <Icon name="brain" size={14} />
          </span>
        }
        onClose={() => {
          setApplyIdx(null);
        }}
        footer={
          <>
            <Button
              size="md"
              onClick={() => {
                setApplyIdx(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="gradient" size="md" onClick={applyInference}>
              Apply as ADD change
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 p-5">
          <p className="m-0 text-md leading-[1.6] text-text-muted">
            Materialise the inference as an asserted change on a proposal — it goes
            through the same review, rules and provenance as any manual edit.
          </p>
          {applying !== undefined && (
            <blockquote className="m-0 rounded-md border border-border-soft bg-raised px-3 py-2.5 text-md text-text">
              “{applying.claim}”
            </blockquote>
          )}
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
            <option value="new">+ New proposal — “Reasoner suggestions”</option>
          </Select>
        </div>
      </Drawer>
    </div>
  );
}
