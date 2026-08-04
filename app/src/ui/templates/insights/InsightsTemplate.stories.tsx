import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { InsightCard } from "@/lib/schemas/insights";

import { InsightsTemplate } from "./InsightsTemplate";

const CARDS: InsightCard[] = [
  {
    id: "card-1",
    kind: "suggested-link",
    title: "Cold brew batch probably serves the Loyalty growth initiative",
    rationale:
      "Two interview claims describe cold brew driving repeat visits, and the entity connects to nothing in the model.",
    citations: [
      {
        source: "entity",
        ref: "https://ont.bellbird.coffee/task/cold-brew-batch",
        label: "Cold brew batch",
      },
      { source: "claim", ref: "412", label: "Regulars come back for the cold brew" },
    ],
    change: {
      entity: "Cold brew batch",
      kind: "task",
      tag: "ADD",
      note: "Cold brew batch probably serves the Loyalty growth initiative",
      triples: [
        {
          op: "add",
          s: "https://ont.bellbird.coffee/task/cold-brew-batch",
          p: "https://ont.bellbird.coffee/serving",
          o: { type: "iri", value: "https://ont.bellbird.coffee/goal/loyalty-growth" },
        },
      ],
    },
  },
  {
    id: "card-2",
    kind: "structure",
    title: "Cash-up and End-of-day reconciliation look like one concept, named twice",
    rationale:
      "The labels are one edit apart after normalising, and the same wiki page describes both.",
    citations: [
      {
        source: "wiki",
        ref: "operations/close-of-day",
        label: "operations/close-of-day",
      },
    ],
    change: null,
  },
];

const meta = {
  title: "Templates/InsightsTemplate",
  component: InsightsTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <ToastProvider>
        <Story />
      </ToastProvider>
    ),
  ],
  args: {
    run: {
      status: "done",
      startedAt: "2026-07-31T09:00:00Z",
      requestedBy: "Jordan Ellis",
      failureReason: null,
      cards: CARDS,
    },
    busy: false,
    proposals: [
      { id: "menu", name: "Menu refresh Q3" },
      { id: "loyalty", name: "Loyalty tier rework" },
    ],
    now: new Date("2026-07-31T11:00:00Z"),
    onRun: fn(),
    onPromote: fn(),
  },
} satisfies Meta<typeof InsightsTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText("2 hours ago")).toBeInTheDocument();
    // A card with no promotable change says so rather than offering a dead button.
    await expect(canvas.getByText("advice only")).toBeInTheDocument();
    await expect(canvas.getAllByRole("button", { name: "Promote" })).toHaveLength(1);
    await expect(canvas.getByTitle("operations/close-of-day")).toBeInTheDocument();
  },
};

export const PromoteFlow: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Promote" }));
    const dialog = await waitFor(() => {
      const el = document.querySelector("dialog[open]");
      if (!el) throw new Error("drawer not open");
      return within(el as HTMLElement);
    });
    await expect(dialog.getByLabelText("Proposal")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Stage on this proposal" }));
    await waitFor(() => {
      expect(args.onPromote).toHaveBeenCalledWith(CARDS[0], "menu");
    });
  },
};

export const NeverRun: Story = {
  args: { run: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Never run.")).toBeInTheDocument();
    await expect(canvas.getByText("No suggestions yet")).toBeInTheDocument();
  },
};

export const Degraded: Story = {
  args: {
    run: {
      status: "degraded",
      startedAt: "2026-07-31T10:55:00Z",
      requestedBy: "Jordan Ellis",
      failureReason:
        "Ollama did not answer for 'qwen3.5' within 120000ms (waited 120.0s). A likely cause on Ollama is the model loading at a large configured context (OLLAMA_CONTEXT_LENGTH).",
      cards: [],
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Ollama did not answer/)).toBeInTheDocument();
  },
};

export const ReaderCannotPromote: Story = {
  args: { gates: { stage: "A Contributor stages changes on a proposal." } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Promote" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};
