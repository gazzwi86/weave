import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { ASK_EXAMPLES } from "./askExamples";
import { AskTemplate } from "./AskTemplate";
import type { AskResult } from "./AskTemplate";

const SELECT_EXAMPLE = ASK_EXAMPLES[0];

// Result props mirror what the container derives from graph.json edges.
const SELECT_RESULT: AskResult = {
  shape: "select",
  summary:
    "Square POS serves the order and reconciliation flows and manages the sales and menu data.",
  rows: [
    {
      key: "sub-order",
      target: "Order handling",
      kindLabel: "Sub-process",
      kindColor: "#F59E0B",
      rel: "bellbird:serving",
    },
    {
      key: "sub-eod",
      target: "End-of-day reconciliation",
      kindLabel: "Sub-process",
      kindColor: "#F59E0B",
      rel: "bellbird:serving",
    },
    {
      key: "fact-sales",
      target: "Sales transactions",
      kindLabel: "Fact",
      kindColor: "#34D399",
      rel: "bellbird:manages",
    },
    {
      key: "dim-menu",
      target: "Menu items",
      kindLabel: "Dimension",
      kindColor: "#34D399",
      rel: "bellbird:manages",
    },
  ],
  bars: [
    { label: "Serving", count: 2 },
    { label: "Manages", count: 2 },
  ],
  meta: "SELECT · 4 rows · 0.8 s · grounded in v14",
};

const ASK_RESULT: AskResult = {
  shape: "ask",
  answer: "Yes",
  body: "Every component touching card_pan is influenced by PCI-DSS compliance — grounded in v14.",
  canvasLabel: "See the constraint on the canvas",
  canvasNodeId: "con-pci",
  meta: "ASK · boolean · 0.3 s",
};

const DESCRIBE_RESULT: AskResult = {
  shape: "describe",
  focusId: "cmp-square",
  focusName: "Square POS",
  neighbors: [
    { id: "sub-order", name: "Order handling", kindColor: "#F59E0B" },
    { id: "sub-eod", name: "End-of-day reconciliation", kindColor: "#F59E0B" },
    { id: "fact-sales", name: "Sales transactions", kindColor: "#34D399" },
    { id: "con-pci", name: "PCI-DSS compliance", kindColor: "#E879F9" },
  ],
  meta: "DESCRIBE · graph of 5 nodes · grounded in v14",
};

const meta = {
  title: "Templates/AskTemplate",
  component: AskTemplate,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div style={{ height: "100dvh" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    question: SELECT_EXAMPLE.question,
    onQuestionChange: fn(),
    sparql: SELECT_EXAMPLE.sparql,
    onSparqlChange: fn(),
    examples: ASK_EXAMPLES,
    activeExampleId: "select",
    onPickExample: fn(),
    onRun: fn(),
    result: SELECT_RESULT,
    onOpenInExplore: fn(),
    onRetry: fn(),
  },
} satisfies Meta<typeof AskTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SelectTable: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("4 bindings")).toBeInTheDocument();
    await expect(canvas.getByText(/grounded in v14/)).toBeInTheDocument();
    // The SPARQL block is editable and re-runnable.
    await userEvent.type(canvas.getByLabelText("SPARQL query"), "X");
    await expect(args.onSparqlChange).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Run" }));
    await expect(args.onRun).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: /ASK · boolean/ }));
    await expect(args.onPickExample).toHaveBeenCalledWith("ask");
  },
};

export const AskBoolean: Story = {
  args: {
    question: ASK_EXAMPLES[1].question,
    sparql: ASK_EXAMPLES[1].sparql,
    activeExampleId: "ask",
    result: ASK_RESULT,
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("Yes")).toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "See the constraint on the canvas" }),
    );
    await expect(args.onOpenInExplore).toHaveBeenCalledWith("con-pci");
  },
};

export const DescribeGraph: Story = {
  args: {
    question: ASK_EXAMPLES[2].question,
    sparql: ASK_EXAMPLES[2].sparql,
    activeExampleId: "describe",
    result: DESCRIBE_RESULT,
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText(/graph of 5 nodes/)).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Open in Explore/ }));
    await expect(args.onOpenInExplore).toHaveBeenCalledWith("cmp-square");
  },
};

export const Timeout: Story = {
  args: {
    question: ASK_EXAMPLES[3].question,
    sparql: ASK_EXAMPLES[3].sparql,
    activeExampleId: "timeout",
    result: { shape: "timeout" },
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText(/Query timed out after 10 s/)).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};
