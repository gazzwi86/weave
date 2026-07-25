import { describe, expect, it, vi } from "vitest";

import { render, screen, fireEvent } from "@testing-library/react";

import { LedgerTable, type LedgerFilters } from "./LedgerTable";
import { provSentence, provSlug, type LedgerEntry } from "./provSentence";

describe("provSlug", () => {
  it("slugifies like the mock", () => {
    expect(provSlug("Weave agent")).toBe("weave-agent");
    expect(provSlug("Published v14")).toBe("published-v14");
    expect(provSlug("Claude Desktop · MCP client")).toBe("claude-desktop-mcp-client");
  });
});

describe("provSentence", () => {
  const base: LedgerEntry = {
    id: "e1",
    activity: "Published v14",
    type: "publish",
    agent: "Gareth Williams",
    when: "Today 09:12",
    date: "2026-07-23",
    used: ["draft (6 changes)"],
    generated: ["v14"],
  };

  it("renders the core PROV statement", () => {
    const s = provSentence(base);
    expect(s).toContain("weave:published-v14 a prov:Activity");
    expect(s).toContain("prov:wasAssociatedWith weave:gareth-williams");
    expect(s).toContain("prov:used weave:draft-6-changes");
    expect(s).toContain("prov:generated weave:v14");
    expect(s).toContain('prov:endedAtTime "2026-07-23"^^xsd:date .');
    expect(s).not.toContain("actedOnBehalfOf");
    expect(s).not.toContain("hadPlan");
  });

  it("adds qualified association, plan and revision when present", () => {
    const s = provSentence({
      ...base,
      onBehalfOf: "Matty Young",
      plan: "Do the thing.",
      revisionOf: "v13",
    });
    expect(s).toContain("prov:actedOnBehalfOf weave:matty-young");
    expect(s).toContain("prov:hadPlan weave:plan-published-v14");
    expect(s).toContain("weave:v14 prov:wasRevisionOf weave:v13 .");
  });
});

const AGENTS = {
  "Gareth Williams": { initials: "GW", type: "Person" },
  "Weave agent": { initials: "AI", type: "SoftwareAgent" },
  "Claude Desktop · MCP client": {
    initials: "CD",
    type: "SoftwareAgent",
    mcp: true,
  },
} as const;

const ENTRIES: readonly LedgerEntry[] = [
  {
    id: "e1",
    activity: "Published v14",
    type: "publish",
    agent: "Gareth Williams",
    when: "Today 09:12",
    date: "2026-07-23",
    used: ["draft (6 changes)", "second thing"],
    generated: ["v14"],
    revisionOf: "v13",
  },
  {
    id: "e2",
    activity: "AI drafted rule",
    type: "ai",
    agent: "Weave agent",
    onBehalfOf: "Gareth Williams",
    when: "Today 08:30",
    date: "2026-07-23",
    used: [],
    generated: ["DatasetClassificationShape (draft)"],
    plan: "Draft a SHACL NodeShape.",
  },
];

const FILTERS: LedgerFilters = {
  agent: "All agents",
  type: "all",
  from: "2026-07-17",
  to: "2026-07-23",
};

function renderTable(
  overrides: Partial<Parameters<typeof LedgerTable>[0]> = {},
) {
  const onFilterChange = vi.fn();
  const onReset = vi.fn();
  render(
    <LedgerTable
      entries={ENTRIES}
      totalCount={18}
      agents={AGENTS}
      agentOptions={["All agents", "Gareth Williams"]}
      typeOptions={[
        { value: "all", label: "All" },
        { value: "publish", label: "Publish" },
      ]}
      filters={FILTERS}
      onFilterChange={onFilterChange}
      onReset={onReset}
      {...overrides}
    />,
  );
  return { onFilterChange, onReset };
}

describe("LedgerTable", () => {
  it("renders agent cells with prov types, on-behalf-of and used→generated chips", () => {
    renderTable();
    expect(screen.getByText("prov:Person")).toBeTruthy();
    expect(screen.getByText("prov:SoftwareAgent")).toBeTruthy();
    // Overflow count on the used chip.
    expect(screen.getByText("draft (6 changes) +1")).toBeTruthy();
    expect(screen.getByText("Showing 1–2 of 18")).toBeTruthy();
  });

  it("expands a row to the PROV sentence and collapses it again", () => {
    renderTable();
    fireEvent.click(screen.getByText("Published v14"));
    expect(
      screen.getByText(/prov:wasAssociatedWith weave:gareth-williams/),
    ).toBeTruthy();
    expect(screen.getByText(/prov:wasRevisionOf weave:v13/)).toBeTruthy();
    fireEvent.click(screen.getByText("Published v14"));
    expect(
      screen.queryByText(/prov:wasAssociatedWith weave:gareth-williams/),
    ).toBeNull();
  });

  it("expands via keyboard Enter", () => {
    renderTable();
    const row = screen.getByText("AI drafted rule").closest("tr");
    expect(row).not.toBeNull();
    if (row) fireEvent.keyDown(row, { key: "Enter" });
    expect(
      screen.getByText("View plan (prov:hadPlan) — the prompt this agent followed"),
    ).toBeTruthy();
  });

  it("reports filter changes for agent, type chip and dates", () => {
    const { onFilterChange } = renderTable();
    fireEvent.change(screen.getByLabelText("Agent"), {
      target: { value: "Gareth Williams" },
    });
    expect(onFilterChange).toHaveBeenCalledWith({
      ...FILTERS,
      agent: "Gareth Williams",
    });
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(onFilterChange).toHaveBeenCalledWith({ ...FILTERS, type: "publish" });
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2026-07-20" },
    });
    expect(onFilterChange).toHaveBeenCalledWith({ ...FILTERS, from: "2026-07-20" });
  });

  it("shows the empty state with a clear-filters action", () => {
    const { onReset } = renderTable({ entries: [] });
    expect(screen.getByText("No activities match these filters.")).toBeTruthy();
    expect(screen.getByText("Showing 0 of 18")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onReset).toHaveBeenCalledOnce();
  });
});
