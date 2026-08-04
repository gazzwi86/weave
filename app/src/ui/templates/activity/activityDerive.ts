/**
 * Pure derivations over the /api/v1/activity slice — every number the
 * Activity screens display comes from these (binding data-integrity rule).
 * Exported from the template layer so containers and stories share one
 * implementation.
 */
import type { LedgerEntry, ProvAgent } from "@ui/organisms/ledger/LedgerTable";

export type AgentKind = "person" | "ai" | "mcp";

/** A ledger entry that also carries its 7-day timeline position. */
export interface TimelineEntry extends LedgerEntry {
  /** 0–6 index on the 7-day axis. */
  day: number;
  /** Fraction within the day. */
  dayFraction: number;
}

export function agentKind(agent: ProvAgent): AgentKind {
  if (agent.type === "Person") return "person";
  return agent.mcp === true ? "mcp" : "ai";
}

export interface ActivityStats {
  total: number;
  human: number;
  ai: number;
  mcp: number;
  entitiesTouched: number;
  merged: number;
}

export function deriveActivityStats(
  items: readonly LedgerEntry[],
  agents: Readonly<Record<string, ProvAgent>>,
): ActivityStats {
  const kinds = items.map((e) =>
    agentKind(agents[e.agent] ?? { initials: "?", type: "Person" }),
  );
  const entities = new Set(items.flatMap((e) => [...e.used, ...e.generated]));
  return {
    total: items.length,
    human: kinds.filter((k) => k === "person").length,
    ai: kinds.filter((k) => k === "ai").length,
    mcp: kinds.filter((k) => k === "mcp").length,
    entitiesTouched: entities.size,
    merged: items.filter((e) => e.type === "merge").length,
  };
}

export interface AgentBar {
  name: string;
  count: number;
  kind: AgentKind;
}

/** Per-agent activity counts, busiest first (mock's "Activity by agent"). */
export function deriveAgentBars(
  items: readonly LedgerEntry[],
  agents: Readonly<Record<string, ProvAgent>>,
): AgentBar[] {
  const counts = new Map<string, number>();
  for (const e of items) counts.set(e.agent, (counts.get(e.agent) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({
      name,
      count,
      kind: agentKind(agents[name] ?? { initials: "?", type: "Person" }),
    }));
}

export interface InferenceRun {
  id: string;
  when: string;
  /** Which advisor ran, e.g. "corpus advisor" — parsed off the activity name. */
  profile: string;
  /** What the run read, e.g. "v14". */
  scope: string;
  /** Cards produced, parsed from prov:generated. */
  inferred: number;
}

/**
 * Runs ARE the ledger's reasoning activities — one source of truth, so the runs
 * table always agrees with the history.
 *
 * "Reasoning" covers two different producers of the same ledger row shape: an
 * AI advisor reading the corpus and suggesting something (`lib/insights`), and
 * `lib/reason`'s OWL 2 RL derivation loop materialising entailed facts. This
 * function does not (and should not) distinguish them — both write a
 * `label`/`used`/`generated` row the same way, and the runs page has no reason
 * to care which one produced a given row.
 */
export function deriveRuns(items: readonly LedgerEntry[]): InferenceRun[] {
  return items
    .filter((e) => e.type === "reasoning")
    .map((e) => ({
      id: e.id,
      when: e.when,
      profile: e.activity.split("·")[1]?.trim() ?? e.activity,
      scope: e.used[0] ?? "—",
      inferred: Number.parseInt(e.generated[0] ?? "0", 10) || 0,
    }));
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Seven "Jul 17"-style axis labels starting at the range's from date. */
export function axisLabels(fromIso: string): string[] {
  const start = new Date(`${fromIso}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start.getTime() + i * 86_400_000);
    return `${MONTHS[d.getUTCMonth()] ?? "?"} ${String(d.getUTCDate())}`;
  });
}
