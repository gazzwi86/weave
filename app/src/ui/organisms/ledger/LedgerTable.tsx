"use client";

import { useState, type ReactNode } from "react";

import { Avatar } from "@ui/atoms/Avatar";
import { Button } from "@ui/atoms/Button";
import { cx } from "@ui/atoms/cx";
import { KChip } from "@ui/atoms/KChip";

import { provSentence, type LedgerEntry } from "./provSentence";

export type { LedgerEntry } from "./provSentence";

/**
 * LedgerTable — the mock's PROV history (`#sub-aud-ledger`): filter form
 * (agent / activity-type chips / date range), `.data-table` of activities with
 * agent cells, used→generated chips, and an expandable PROV-sentence detail
 * with a "view plan" mono block. Filtering itself is the container's job —
 * this organism renders the controls and reports changes.
 */
export interface ProvAgent {
  initials: string;
  type: "Person" | "SoftwareAgent";
  mcp?: boolean;
}

export interface LedgerFilters {
  /** Agent name or "All agents". */
  agent: string;
  /** Activity type value or "all". */
  type: string;
  /** ISO dates for the range inputs. */
  from: string;
  to: string;
}

export interface LedgerTableProps {
  /** Already filtered by the container. */
  entries: readonly LedgerEntry[];
  /** Unfiltered count, for "Showing 1–n of m". */
  totalCount: number;
  agents: Readonly<Record<string, ProvAgent>>;
  /** Options for the agent select — include "All agents" first. */
  agentOptions: readonly string[];
  /** Options for the type chips — include { value: "all", label: "All" } first. */
  typeOptions: readonly { value: string; label: string }[];
  filters: LedgerFilters;
  onFilterChange: (next: LedgerFilters) => void;
  onReset: () => void;
  /** Page buttons slot, rendered right of the count. */
  pagination?: ReactNode;
}

const FF_LABEL =
  "text-xs font-semibold uppercase tracking-[0.05em] text-text-subtle";
const FF_INPUT =
  "h-8 rounded-md border border-border-strong bg-raised px-2 text-md text-text outline-none focus:border-accent focus:shadow-[0_0_0_3px_rgb(34_211_238/0.12)]";

export function LedgerTable({
  entries,
  totalCount,
  agents,
  agentOptions,
  typeOptions,
  filters,
  onFilterChange,
  onReset,
  pagination,
}: Readonly<LedgerTableProps>) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3.5 rounded-lg border border-border bg-surface p-3.5">
        <label className="flex w-[170px] flex-col gap-[5px]">
          <span className={FF_LABEL}>Agent</span>
          <select
            className={FF_INPUT}
            value={filters.agent}
            onChange={(e) => onFilterChange({ ...filters, agent: e.target.value })}
          >
            {agentOptions.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <div className="flex min-w-[300px] flex-1 flex-col gap-[5px]">
          <span className={FF_LABEL}>Activity type</span>
          <div className="flex flex-wrap gap-[5px] pt-1">
            {typeOptions.map((t) => (
              <KChip
                key={t.value}
                label={t.label}
                active={filters.type === t.value}
                dimmed={filters.type !== t.value}
                onClick={() => onFilterChange({ ...filters, type: t.value })}
              />
            ))}
          </div>
        </div>
        <label className="flex w-32 flex-col gap-[5px]">
          <span className={FF_LABEL}>From</span>
          <input
            type="date"
            className={FF_INPUT}
            value={filters.from}
            onChange={(e) => onFilterChange({ ...filters, from: e.target.value })}
          />
        </label>
        <label className="flex w-32 flex-col gap-[5px]">
          <span className={FF_LABEL}>To</span>
          <input
            type="date"
            className={FF_INPUT}
            value={filters.to}
            onChange={(e) => onFilterChange({ ...filters, to: e.target.value })}
          />
        </label>
        <Button variant="line" size="md" onClick={onReset}>
          Reset
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <table className="w-full border-collapse text-md">
          <thead>
            <tr>
              <Th className="w-[34px]" />
              <Th>Activity</Th>
              <Th className="w-[170px]">Agent</Th>
              <Th className="w-[150px]">On behalf of</Th>
              <Th className="w-[120px]">When</Th>
              <Th className="w-[300px]">Used → Generated</Th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <div className="px-5 py-[34px] text-center text-md text-text-muted">
                    No activities match these filters.
                    <br />
                    <Button className="mt-3" onClick={onReset}>
                      Clear filters
                    </Button>
                  </div>
                </td>
              </tr>
            ) : (
              entries.map((e) => (
                <LedgerRow
                  key={e.id}
                  entry={e}
                  agent={agents[e.agent]}
                  open={expanded.has(e.id)}
                  onToggle={() => toggle(e.id)}
                />
              ))
            )}
          </tbody>
        </table>
        <div className="flex items-center gap-1 border-t border-border px-3 py-2.5 text-md text-text-subtle">
          <span>
            {entries.length === 0
              ? `Showing 0 of ${String(totalCount)}`
              : `Showing 1–${String(entries.length)} of ${String(totalCount)}`}
          </span>
          <div className="ml-auto flex gap-[3px]">{pagination}</div>
        </div>
      </div>
    </div>
  );
}

function Th({
  children,
  className,
}: Readonly<{ children?: ReactNode; className?: string }>) {
  return (
    <th
      className={cx(
        "border-b border-border px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-[0.05em] text-text-subtle",
        className,
      )}
    >
      {children}
    </th>
  );
}

const TD = "border-b border-border px-3 py-[9px] text-text";

/** The mock's `.agent-cell`: avatar variant per prov agent type + mono subtitle. */
function AgentCell({
  name,
  agent,
}: Readonly<{ name: string; agent: ProvAgent | undefined }>) {
  const isAI = agent?.type === "SoftwareAgent";
  let variant: "person" | "ai" | "mcp" = "person";
  let provType = "prov:Person";
  if (isAI) {
    variant = agent.mcp ? "mcp" : "ai";
    provType = agent.mcp ? "prov:SoftwareAgent · MCP" : "prov:SoftwareAgent";
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Avatar name={name} variant={variant} size={24} />
      <span className="overflow-hidden text-ellipsis whitespace-nowrap text-md font-medium">
        {name}
        <span className="block font-mono text-2xs text-text-subtle">
          {provType}
        </span>
      </span>
    </div>
  );
}

function UsedGenerated({
  used,
  generated,
}: Readonly<{ used: readonly string[]; generated: readonly string[] }>) {
  const chip = (items: readonly string[], gen: boolean) =>
    items.length > 0 && (
      <span
        className={cx(
          "inline-block max-w-[220px] overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] px-[7px] py-0.5 align-middle font-mono text-xs",
          gen ? "bg-success/10 text-success" : "bg-overlay text-text-muted",
        )}
      >
        {items[0]}
        {items.length > 1 ? ` +${String(items.length - 1)}` : ""}
      </span>
    );
  return (
    <>
      {chip(used, false)}
      <span className="px-[3px] text-xs text-text-subtle">→</span>
      {chip(generated, true)}
    </>
  );
}

function LedgerRow({
  entry,
  agent,
  open,
  onToggle,
}: Readonly<{
  entry: LedgerEntry;
  agent: ProvAgent | undefined;
  open: boolean;
  onToggle: () => void;
}>) {
  return (
    <>
      <tr
        tabIndex={0}
        aria-expanded={open}
        className="cursor-pointer transition-colors duration-100 hover:bg-hover"
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === "Enter") onToggle();
        }}
      >
        <td className={TD}>
          <span
            aria-hidden
            className={cx(
              "inline-flex transition-transform duration-150",
              open && "rotate-90",
            )}
          >
            {/* chevron-right, verbatim from the mock's ledger rows */}
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </span>
        </td>
        <td className={cx(TD, "font-semibold")}>{entry.activity}</td>
        <td className={TD}>
          <AgentCell name={entry.agent} agent={agent} />
        </td>
        <td className={cx(TD, "text-text-muted")}>
          {entry.onBehalfOf ?? <span className="text-text-subtle">—</span>}
        </td>
        <td className={cx(TD, "font-mono text-sm text-text-subtle")}>
          {entry.when}
        </td>
        <td className={TD}>
          <UsedGenerated used={entry.used} generated={entry.generated} />
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className={TD}>
            <div className="py-3.5 pl-8 pr-4">
              <div className="mb-2.5 grid grid-cols-[110px_1fr] gap-x-3.5 gap-y-[5px] text-sm">
                <span className="text-text-subtle">Agent</span>
                <span className="break-all font-mono text-[12px] text-[#9fd8e8]">
                  {entry.agent} · prov:{agent?.type ?? "Agent"}
                  {entry.onBehalfOf !== undefined &&
                    ` · prov:actedOnBehalfOf → ${entry.onBehalfOf}`}
                </span>
                <span className="text-text-subtle">Used</span>
                <span className="break-all font-mono text-[12px] text-[#9fd8e8]">
                  {entry.used.join(" · ") || "—"}
                </span>
                <span className="text-text-subtle">Generated</span>
                <span className="break-all font-mono text-[12px] text-[#9fd8e8]">
                  {entry.generated.join(" · ") || "—"}
                </span>
              </div>
              <pre className="overflow-x-auto rounded-md border border-border bg-surface px-3 py-2.5 font-mono text-xs leading-[1.6] text-text-muted">
                {provSentence(entry)}
              </pre>
              {entry.plan !== undefined && (
                // ponytail: native <details> — plan visibility needs no React state
                <details className="mt-2.5">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-[5px] font-mono text-xs text-accent hover:underline">
                    View plan (prov:hadPlan) — the prompt this agent followed
                  </summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-md border border-border bg-surface px-3 py-2.5 font-mono text-xs leading-[1.6] text-[#C4B5FD]">
                    {entry.plan}
                  </pre>
                </details>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
