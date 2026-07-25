"use client";

import { cx } from "@ui/atoms/cx";
import { PageHeader } from "@ui/molecules/page-header/PageHeader";
import { SideCard } from "@ui/molecules/side-card/SideCard";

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

export interface OverviewTemplateProps {
  entityCount: number;
  kindCount: number;
  currentVersion: string;
  strata: readonly OverviewStratum[];
  health: readonly OverviewHealthRow[];
  recentChanges: readonly OverviewChange[];
  onOpenKind: (kindId: string) => void;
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
      <span className="block mt-2 font-mono text-[20px] font-semibold text-text">
        {tile.count}
      </span>
      <span className="block text-xs text-text-subtle">
        {tile.count === 1 ? "instance" : "instances"} · browse →
      </span>
    </button>
  );
}

export function OverviewTemplate({
  entityCount,
  kindCount,
  currentVersion,
  strata,
  health,
  recentChanges,
  onOpenKind,
}: Readonly<OverviewTemplateProps>) {
  return (
    <main className="h-full min-h-0 overflow-y-auto bg-bg">
      <div className="max-w-[1140px] mx-auto px-6 py-6">
        <PageHeader
          eyebrow="Constitution"
          title="Overview"
          sub={
            <>
              The living model of how Bellbird Coffee runs — {entityCount} entities
              across {kindCount} types in four strata, published {currentVersion}.
            </>
          }
        />
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
          <div>
            <h6 className="m-0 mb-2.5 text-sm font-semibold uppercase tracking-[.06em] text-text-subtle">
              Jump into the model
            </h6>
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
                    className={cx(
                      "font-semibold",
                      TONE_CLASSES[row.tone ?? "default"],
                    )}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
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
                    <span className="block text-sm text-text-subtle">
                      {change.when}
                    </span>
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
