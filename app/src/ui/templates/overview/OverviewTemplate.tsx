"use client";

import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { gated, PermissionNote } from "@ui/atoms/PermissionNote";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";

import type { Gates } from "../permissions";

/**
 * OverviewTemplate — the mock's `#sub-overview`: stratum-grouped kind tiles
 * ("Jump into the model"), the Model-health side card and the Recent-changes
 * side card. Pure presentation — every count arrives via props, derived by the
 * route container from the BFF slices.
 */
export interface OverviewKindTile {
  id: string;
  label: string;
  /** Kind hue from the graph meta (hex). */
  color: string;
  description: string;
  count: number;
}

export interface OverviewStratum {
  id: string;
  label: string;
  /** Stratum hue, e.g. `var(--color-stratum-generics)`. */
  color: string;
  description: string;
  entityCount: number;
  kinds: readonly OverviewKindTile[];
}

export type OverviewHealthTone = "default" | "ok" | "warn" | "bad";

export interface OverviewHealthRow {
  id: string;
  label: string;
  value: string;
  tone?: OverviewHealthTone;
  /** Plain-language hover explainer (the mock's native `title` tips). */
  explainer?: string;
}

export interface OverviewChange {
  id: string;
  /** Dot hue for the change row. */
  color: string;
  text: string;
  when: string;
}

/** One drift finding, rendered as a claim card (never auto-applies anything). */
export interface OverviewDriftFinding {
  id: string;
  /** Plain-language sentence (renderClaimSentence, or a mechanical template). */
  sentence: string;
  detail: string;
  quote?: string;
  onDismiss: () => void;
}

export type DriftRunState = "idle" | "running" | "done" | "degraded";

export interface OverviewTemplateProps {
  /** Workspace display name — Better Auth's `organization.name`, fetched once by the shell. */
  workspaceName: string;
  entityCount: number;
  kindCount: number;
  currentVersion: string;
  strata: readonly OverviewStratum[];
  health: readonly OverviewHealthRow[];
  recentChanges: readonly OverviewChange[];
  onOpenKind: (kindId: string) => void;
  gates?: Gates;
  driftRunState: DriftRunState;
  /** The caught error's message for a 'degraded' drift run; `null` otherwise, and
   * for a run recorded before this was captured. */
  driftFailureReason: string | null;
  driftFindings: readonly OverviewDriftFinding[];
  onCheckModelHealth: () => void;
}

const TONE_CLASSES: Record<OverviewHealthTone, string> = {
  default: "text-text",
  ok: "text-success",
  warn: "text-warn",
  bad: "text-danger",
};

function KindTile({
  tile,
  onOpen,
}: Readonly<{ tile: OverviewKindTile; onOpen: () => void }>) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="bg-surface border border-border rounded-lg p-3 text-left cursor-pointer transition-colors duration-150 hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="flex items-center gap-2">
        <span
          aria-hidden
          className="inline-flex w-[22px] h-[22px] rounded-md items-center justify-center"
          style={{
            background: `color-mix(in srgb, ${tile.color} 22%, transparent)`,
            color: tile.color,
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="12" cy="12" r="6" />
          </svg>
        </span>
        <span className="text-md font-semibold text-text">{tile.label}</span>
      </span>
      <span className="block mt-1.5 text-sm leading-normal text-text-muted">
        {tile.description}
      </span>
      <span className="block mt-2 font-mono text-[24px] font-semibold text-text">
        {tile.count}
      </span>
      <span className="block text-xs text-text-subtle">
        {tile.count === 1 ? "instance" : "instances"} · browse →
      </span>
    </button>
  );
}

/** 'degraded' has no static line: driftStatusLabel reads the run's own reason. */
const DRIFT_STATUS_LABEL: Record<Exclude<DriftRunState, "degraded">, string> = {
  idle: "Not yet run",
  running: "Checking…",
  done: "Checked",
};

/** A run from before failureReason was captured has nothing better to show. */
const DRIFT_DEGRADED_FALLBACK =
  "Checked (contradiction check skipped, and no reason was recorded)";

function driftStatusLabel(state: DriftRunState, reason: string | null): string {
  if (state === "degraded")
    return reason === null ? DRIFT_DEGRADED_FALLBACK : `Checked (${reason})`;
  return DRIFT_STATUS_LABEL[state];
}

export function OverviewTemplate({
  workspaceName,
  entityCount,
  kindCount,
  currentVersion,
  strata,
  health,
  recentChanges,
  onOpenKind,
  gates = {},
  driftRunState,
  driftFailureReason,
  driftFindings,
  onCheckModelHealth,
}: Readonly<OverviewTemplateProps>) {
  const driftNote = "drift-check-note";
  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="max-w-[1140px] mx-auto px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Overview"
          sub={
            <>
              The living model of how {workspaceName} runs — {entityCount} entities across{" "}
              {kindCount} types in four strata, published {currentVersion}.
            </>
          }
        />
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
          <div>
            <h2 className="m-0 mb-2.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
              Jump into the model
            </h2>
            {strata.map((stratum) => (
              <section key={stratum.id} aria-label={stratum.label}>
                <div
                  className="flex items-baseline gap-2 mt-4 mb-1 text-md font-semibold"
                  style={{ color: stratum.color }}
                >
                  {stratum.label}
                  <span className="text-sm font-normal text-text-subtle">
                    {stratum.entityCount} entities
                  </span>
                </div>
                <p className="m-0 mb-2.5 text-sm leading-normal text-text-muted">
                  {stratum.description}
                </p>
                <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
                  {stratum.kinds.map((tile) => (
                    <KindTile
                      key={tile.id}
                      tile={tile}
                      onOpen={() => {
                        onOpenKind(tile.id);
                      }}
                    />
                  ))}
                </div>
              </section>
            ))}
            {driftFindings.length > 0 && (
              <section aria-label="Drift findings">
                <h2 className="m-0 mb-2.5 mt-6 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
                  Drift findings
                </h2>
                <div className="flex flex-col gap-2.5">
                  {driftFindings.map((finding) => (
                    <div
                      key={finding.id}
                      className="bg-surface border border-border rounded-lg p-3"
                    >
                      <p className="m-0 text-md text-text">{finding.sentence}</p>
                      <p className="m-0 mt-1 text-sm text-text-muted">{finding.detail}</p>
                      {finding.quote !== undefined && (
                        <blockquote className="m-0 mt-1.5 pl-2.5 border-l-2 border-border-strong text-sm text-text-subtle italic">
                          &ldquo;{finding.quote}&rdquo;
                        </blockquote>
                      )}
                      <Button
                        size="sm"
                        className="mt-2"
                        {...gated(gates.shape, `${driftNote}-${finding.id}`)}
                        onClick={finding.onDismiss}
                      >
                        Dismiss
                      </Button>
                      <PermissionNote
                        id={`${driftNote}-${finding.id}`}
                        reason={gates.shape}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
          <div>
            <SideCard title="Model health" icon="shield">
              {health.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-3 py-1.5 text-md border-b border-border-soft last:border-b-0"
                >
                  <span className="text-text-muted" title={row.explainer}>
                    {row.label}
                  </span>
                  <span
                    className={cx("font-semibold", TONE_CLASSES[row.tone ?? "default"])}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
              <div className="pt-2.5 mt-1 border-t border-border-soft">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-text-subtle">
                    Drift check: {driftStatusLabel(driftRunState, driftFailureReason)}
                  </span>
                  <Button
                    size="sm"
                    {...gated(gates.shape, driftNote)}
                    onClick={onCheckModelHealth}
                  >
                    Check model health
                  </Button>
                </div>
                <PermissionNote id={driftNote} reason={gates.shape} />
              </div>
            </SideCard>
            <SideCard title="Recent changes" icon="git">
              {recentChanges.length === 0 && (
                <p className="m-0 text-md text-text-subtle">No recent activity.</p>
              )}
              {recentChanges.map((change) => (
                <div key={change.id} className="flex gap-2.5 py-1.5 text-md">
                  <span
                    aria-hidden
                    className="mt-1.5 w-2 h-2 rounded-full shrink-0"
                    style={{ background: change.color }}
                  />
                  <div className="min-w-0">
                    <span className="text-text">{change.text}</span>
                    <span className="block text-sm text-text-subtle">{change.when}</span>
                  </div>
                </div>
              ))}
            </SideCard>
          </div>
        </div>
      </div>
    </main>
  );
}
