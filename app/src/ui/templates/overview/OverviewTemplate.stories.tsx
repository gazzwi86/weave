import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { OverviewTemplate } from "./OverviewTemplate";
import type { OverviewStratum } from "./OverviewTemplate";

// Bellbird slice of the graph meta — counts mirror graph.json's per-kind tallies.
const STRATA: OverviewStratum[] = [
  {
    id: "generics",
    label: "Generics",
    color: "var(--color-stratum-generics)",
    description:
      "Who we are and why — domains, capabilities, actors, and the drivers that shape everything below.",
    entityCount: 13,
    kinds: [
      {
        id: "domain",
        label: "Domain",
        color: "#9054FF",
        description:
          "A big area of the business that groups everything under it — e.g. Front of House.",
        count: 3,
      },
      {
        id: "actor",
        label: "Actor",
        color: "#C084FC",
        description: "A person or role that does, owns or approves work — e.g. Barista.",
        count: 5,
      },
      {
        id: "driver",
        label: "Driver",
        color: "#E879F9",
        description:
          "Something pushing the business in a direction — an ambition, trend or pressure. E.g. Loyalty growth.",
        count: 1,
      },
      {
        id: "constraint",
        label: "Constraint",
        color: "#FB7185",
        description:
          "A rule the business must not break — a law, regulation or hard policy. E.g. PCI-DSS compliance.",
        count: 3,
      },
    ],
  },
  {
    id: "triggers",
    label: "Triggers",
    color: "var(--color-stratum-triggers)",
    description: "What happens — the events, tasks and flows of the working day (BPMN).",
    entityCount: 9,
    kinds: [
      {
        id: "task",
        label: "Task",
        color: "#F59E0B",
        description:
          "One unit of work in a flow, done by a person or a system (BPMN task) — e.g. make drink.",
        count: 4,
      },
      {
        id: "event",
        label: "Event",
        color: "#FBBF24",
        description:
          "Something that happens — starts, ends or redirects a flow, e.g. an order being placed.",
        count: 3,
      },
    ],
  },
];

const meta = {
  title: "Templates/OverviewTemplate",
  component: OverviewTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    workspaceName: "Bellbird Coffee",
    entityCount: 43,
    kindCount: 21,
    currentVersion: "v14",
    strata: STRATA,
    health: [
      {
        id: "violations",
        label: "Rule violations (SHACL)",
        value: "2",
        tone: "bad",
        explainer: "Entities currently breaking a rule — blocks publishing.",
      },
      { id: "warnings", label: "Rule warnings (SHACL)", value: "3", tone: "warn" },
      { id: "owl", label: "OWL consistency", value: "not checked" },
      { id: "version", label: "Published version", value: "v14 · Today 09:12" },
    ],
    recentChanges: [
      {
        id: "act-002",
        color: "var(--color-stratum-triggers)",
        text: "Edited “End-of-day reconciliation” — Xero handoff step added",
        when: "Today 09:02 · Gareth Williams",
      },
      {
        id: "act-005",
        color: "var(--color-stratum-generics)",
        text: "“PCI-DSS compliance” now dictates Payments API",
        when: "Yesterday · Matty Young",
      },
      {
        id: "act-007",
        color: "var(--color-accent)",
        text: "Glossary term “Par level” confirmed",
        when: "Yesterday · Jordan Barnard",
      },
    ],
    onOpenKind: fn(),
    driftRunState: "done",
    driftFailureReason: null,
    driftFindings: [
      {
        id: "f1",
        sentence: "Cupping is a glossary term nothing in the model points to.",
        detail: "cupping describes nothing and is not referenced by any other term",
        onDismiss: fn(),
      },
    ],
    onCheckModelHealth: fn(),
  },
} satisfies Meta<typeof OverviewTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    // Derived copy renders and tiles navigate to the filtered Entities list.
    await expect(canvas.getByText(/43 entities across 21 types/)).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Driver/ }));
    await expect(args.onOpenKind).toHaveBeenCalledWith("driver");
  },
};

export const NoRecentActivity: Story = {
  args: { recentChanges: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No recent activity.")).toBeInTheDocument();
  },
};

export const DriftDegraded: Story = {
  args: {
    driftRunState: "degraded",
    driftFailureReason:
      "Ollama did not answer for 'qwen3.5' within 120000ms (waited 120.0s). A likely cause on Ollama is the model loading at a large configured context (OLLAMA_CONTEXT_LENGTH).",
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText(/Drift check: Checked \(Ollama did not answer/),
    ).toBeInTheDocument();
  },
};
