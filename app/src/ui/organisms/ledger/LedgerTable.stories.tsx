import { useState } from "react";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import activityJson from "@seed/data/activity.json";

import {
  LedgerTable,
  type LedgerEntry,
  type LedgerFilters,
  type ProvAgent,
} from "./LedgerTable";

/* Bellbird fixture — src/data/activity.json (the mock's PROV_LOG). */
const AGENTS = activityJson.agents as Record<string, ProvAgent>;
const LOG = activityJson.log as unknown as readonly LedgerEntry[];

const AGENT_OPTIONS = ["All agents", ...Object.keys(AGENTS)];
const TYPE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "publish", label: "Publish" },
  { value: "merge", label: "Merge" },
  { value: "edit", label: "Edit" },
  { value: "ai", label: "AI draft" },
  { value: "ingest", label: "Import" },
  { value: "reasoning", label: "Reasoning" },
  { value: "interview", label: "Interview" },
  { value: "term", label: "Term" },
  { value: "member", label: "Member" },
] as const;

const DEFAULT_FILTERS: LedgerFilters = {
  agent: "All agents",
  type: "all",
  from: "2026-07-17",
  to: "2026-07-23",
};

/** Demo container — owns filter state and does the filtering (the mock's provFiltered). */
function LedgerDemo({
  initialFilters = DEFAULT_FILTERS,
  onFilterChange,
  onReset,
}: Readonly<{
  initialFilters?: LedgerFilters;
  onFilterChange?: (next: LedgerFilters) => void;
  onReset?: () => void;
}>) {
  const [filters, setFilters] = useState(initialFilters);
  const entries = LOG.filter(
    (e) =>
      (filters.agent === "All agents" || e.agent === filters.agent) &&
      (filters.type === "all" || e.type === filters.type) &&
      e.date >= filters.from &&
      e.date <= filters.to,
  );
  return (
    <LedgerTable
      entries={entries}
      totalCount={LOG.length}
      agents={AGENTS}
      agentOptions={AGENT_OPTIONS}
      typeOptions={TYPE_OPTIONS}
      filters={filters}
      onFilterChange={(next) => {
        setFilters(next);
        onFilterChange?.(next);
      }}
      onReset={() => {
        setFilters(DEFAULT_FILTERS);
        onReset?.();
      }}
      pagination={
        <button
          type="button"
          className="h-[26px] min-w-[26px] rounded-md border border-accent/30 bg-accent-soft text-sm font-semibold text-accent"
        >
          1
        </button>
      }
    />
  );
}

const meta = {
  title: "Organisms/LedgerTable",
  component: LedgerDemo,
  args: { onFilterChange: fn(), onReset: fn() },
} satisfies Meta<typeof LedgerDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The full 7-day Bellbird history: 18 activities, humans and software agents. */
export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Published v14")).toBeVisible();
    // MCP agent cell carries its qualified type.
    await expect(
      canvas.getAllByText("prov:SoftwareAgent · MCP").length,
    ).toBeGreaterThan(0);
    await expect(canvas.getByText(/Showing 1–18 of 18/)).toBeVisible();
  },
};

/** Expanding a row reveals the PROV sentence and the prov:hadPlan block. */
export const ExpandRow: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByText("AI drafted rule DatasetClassificationShape"),
    );
    await expect(
      canvas.getByText(/prov:wasAssociatedWith weave:weave-agent/),
    ).toBeVisible();
    await expect(
      canvas.getByText(/prov:actedOnBehalfOf → Gareth Williams/),
    ).toBeVisible();
    // The plan is behind a <details> toggle.
    await userEvent.click(canvas.getByText(/View plan \(prov:hadPlan\)/));
    await expect(canvas.getByText(/Draft a SHACL NodeShape/)).toBeVisible();
    // Clicking again collapses the detail row.
    await userEvent.click(
      canvas.getByText("AI drafted rule DatasetClassificationShape"),
    );
    expect(canvas.queryByText(/prov:wasAssociatedWith weave:weave-agent/)).toBeNull();
  },
};

/** Type chips narrow the table via the container's filter callback. */
export const FilterByType: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Publish" }));
    await expect(args.onFilterChange).toHaveBeenCalledWith(
      expect.objectContaining({ type: "publish" }),
    );
    await expect(canvas.getByText(/Showing 1–1 of 18/)).toBeVisible();
    await expect(canvas.getByText("Published v14")).toBeVisible();
    expect(canvas.queryByText("Merged proposal “Supplier onboarding”")).toBeNull();
  },
};

/** Agent select narrows to one agent's activities. */
export const FilterByAgent: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(
      canvas.getByLabelText("Agent"),
      "Claude Desktop · MCP client",
    );
    await expect(canvas.getByText(/Showing 1–2 of 18/)).toBeVisible();
  },
};

/** No matches: empty state with a working "Clear filters". */
export const EmptyState: Story = {
  args: {
    initialFilters: { ...DEFAULT_FILTERS, from: "2020-01-01", to: "2020-01-02" },
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.getByText("No activities match these filters."),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }));
    await expect(args.onReset).toHaveBeenCalledOnce();
    await expect(canvas.getByText("Published v14")).toBeVisible();
  },
};
