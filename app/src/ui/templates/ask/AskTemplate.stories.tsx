import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";

import { NO_KEY_REASON } from "@ui/templates/permissions";

import type { QueryResponse } from "@/lib/schemas/query";

import { ASK_EXAMPLES } from "./askExamples";
import { AskTemplate } from "./AskTemplate";

const BB = "https://ont.bellbird.coffee/";
const [SELECT_EXAMPLE, UNOWNED_EXAMPLE, ASK_EXAMPLE, DESCRIBE_EXAMPLE] = ASK_EXAMPLES;

/* Fixtures are verbatim BFF responses — the same JSON /api/v1/query returns. */
const SELECT_RESULT: QueryResponse = {
  form: "SELECT",
  tookMs: 4,
  vars: ["rel", "target"],
  rows: [
    { rel: `${BB}manages`, target: "Menu items" },
    { rel: `${BB}manages`, target: "Sales transactions" },
    { rel: `${BB}serving`, target: "End-of-day reconciliation" },
    { rel: `${BB}serving`, target: "Order placed" },
  ],
  truncated: false,
};

const ASK_RESULT: QueryResponse = {
  form: "ASK",
  tookMs: 1,
  boolean: true,
  truncated: false,
};

const DESCRIBE_RESULT: QueryResponse = {
  form: "DESCRIBE",
  tookMs: 1,
  triples: [
    { s: `${BB}component/square-pos`, p: `${BB}manages`, o: `${BB}dataset/menu-items` },
    { s: `${BB}component/square-pos`, p: `${BB}serving`, o: `${BB}event/order-placed` },
  ],
  truncated: false,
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
    question: "",
    onQuestionChange: fn(),
    onAskQuestion: fn(),
    asking: false,
    sparql: SELECT_EXAMPLE.sparql,
    onSparqlChange: fn(),
    onRun: fn(),
    running: false,
    result: SELECT_RESULT,
    examples: ASK_EXAMPLES,
    activeExampleId: "select",
    onPickExample: fn(),
    entityByIri: {
      [`${BB}dataset/menu-items`]: { id: "dim-menu", name: "Menu items" },
      [`${BB}event/order-placed`]: { id: "evt-order", name: "Order placed" },
    },
    onOpenInExplore: fn(),
  },
} satisfies Meta<typeof AskTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

/** SELECT → a table whose columns come from the result's own variables. */
export const SelectTable: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("4 bindings")).toBeInTheDocument();
    await expect(
      canvas.getByRole("columnheader", { name: "?target" }),
    ).toBeInTheDocument();
    await userEvent.type(canvas.getByLabelText("SPARQL query"), "X");
    await expect(args.onSparqlChange).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Run" }));
    await expect(args.onRun).toHaveBeenCalled();
  },
};

/** The governance query the compliance officer actually asks. */
export const UnownedComponents: Story = {
  args: {
    sparql: UNOWNED_EXAMPLE.sparql,
    activeExampleId: "unowned",
    result: {
      form: "SELECT",
      tookMs: 1,
      vars: ["component", "domain"],
      rows: [
        { component: "Deputy", domain: "Admin" },
        { component: "Web ordering", domain: "Front of House" },
      ],
      truncated: false,
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("2 bindings")).toBeInTheDocument();
  },
};

export const AskBoolean: Story = {
  args: { sparql: ASK_EXAMPLE.sparql, activeExampleId: "ask", result: ASK_RESULT },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Yes")).toBeInTheDocument();
  },
};

/** DESCRIBE → triples; an object that is a known entity pivots to the canvas. */
export const DescribeGraph: Story = {
  args: {
    sparql: DESCRIBE_EXAMPLE.sparql,
    activeExampleId: "describe",
    result: DESCRIBE_RESULT,
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByText("2 triples")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: /Menu items/ }));
    await expect(args.onOpenInExplore).toHaveBeenCalledWith("dim-menu");
  },
};

/** The honest empty: the query ran, the graph just holds nothing that matches. */
export const HonestEmptyAnswer: Story = {
  args: {
    question: "which components have no owner?",
    askNote:
      "The query ran but the model holds no data matching it — likely a coverage gap in the graph rather than a wrong question.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/coverage gap in the graph/)).toBeInTheDocument();
  },
};

/** Translation in flight: the Ask button reports it and refuses double-fires. */
export const Asking: Story = {
  args: { question: "which components have no owner?", asking: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Asking…" })).toBeDisabled();
  },
};

/**
 * Streaming, real-event-driven: the button and the Result pane both read the
 * phase/token state the server actually reported (never a timer), plus
 * elapsed time and the model from the ledger (Settings → Models). The raw
 * preview is shown exactly as the model wrote it — fences and all — because
 * that is honest about it not being the final query yet.
 */
export const AskingWithActivity: Story = {
  args: {
    question: "which components have no owner?",
    asking: true,
    running: true,
    result: undefined,
    activity: {
      phase: { phase: "generating", attempt: 1 },
      tokenKind: "reasoning",
      preview: "",
      elapsedMs: 4200,
      model: "deepseek-r1:14b",
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Thinking…" })).toBeDisabled();
    await expect(canvas.getByText(/deepseek-r1:14b/)).toBeInTheDocument();
  },
};

/** A parse error is the caller's own input, so it renders as an answer, not a crash. */
export const ParseError: Story = {
  args: {
    result: undefined,
    sparql: "SELECT ?t WHERE { bellbird:component/square-pos ?r ?t }",
    error: {
      type: "https://weave.dev/problems/validation-failed",
      title: "Validation failed",
      status: 400,
      detail: "The store could not run this query: error at 2:30: expected one of …",
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(/error at 2:30/);
  },
};

/** Zero rows and no GRAPH clause — the silent-empty trap, named. */
export const EmptyDefaultGraph: Story = {
  args: {
    sparql: "SELECT ?s WHERE { ?s ?p ?o } LIMIT 5",
    result: { form: "SELECT", tookMs: 0, vars: [], rows: [], truncated: false },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/the default graph is empty on purpose/)).toBeVisible();
  },
};

export const Running: Story = {
  args: { running: true, result: undefined },
};

/**
 * No model key connected: the ask control is pre-emptively gated (elicitation
 * 2026-07-31) — `aria-disabled`, never plain `disabled`, so it stays reachable
 * and its reason is announced (see PermissionNote).
 */
export const NoModelKey: Story = {
  args: { gates: { ask: NO_KEY_REASON } },
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText("Ask a question in plain language");
    const button = canvas.getByRole("button", { name: "Ask" });
    await expect(input).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toBeEnabled(); // in the tab order, not `disabled`
    await expect(canvas.getByText(NO_KEY_REASON)).toBeVisible();
  },
};
