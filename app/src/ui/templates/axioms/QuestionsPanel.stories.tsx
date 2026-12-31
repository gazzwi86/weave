import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import type { SavedCompetencyQuestion } from "@/lib/schemas/competency";

import { QuestionsPanel } from "./QuestionsPanel";

/**
 * QuestionsPanel story (Phase 3b task 4). The panel self-fetches — see the
 * doc comment on QuestionsPanel.tsx for why — so this story stubs
 * `window.fetch` rather than passing props. No msw in this repo's Storybook
 * setup; a plain fetch stub is the lazy option that's also enough for one
 * component's two endpoints.
 */
const QUESTIONS: SavedCompetencyQuestion[] = [
  {
    id: "cq-pci-constraint",
    question: "Is PCI-DSS compliance modelled as a constraint?",
    sparql: "ASK { ... }",
    expectKind: "ask",
    expectValue: "true",
    enabled: true,
    source: "Data Governance Policy v2",
    enforceable: true,
    inertReason: null,
  },
  {
    id: "cq-owner-role",
    question: "Is a workspace owner role recorded against the admin domain?",
    sparql: "ASK { ... }",
    expectKind: "ask",
    expectValue: "true",
    enabled: true,
    source: null,
    enforceable: false,
    inertReason: "https://ont.bellbird.coffee/ownerRole",
  },
];

const RESULTS = {
  passed: 1,
  total: 2,
  results: [
    {
      id: "cq-pci-constraint",
      question: "Is PCI-DSS compliance modelled as a constraint?",
      passed: true,
      inert: false,
      expected: "true",
      got: "true",
    },
    {
      id: "cq-owner-role",
      question: "Is a workspace owner role recorded against the admin domain?",
      passed: false,
      inert: true,
      expected: "true",
      got: "cannot run: no type, property or entity named 'https://ont.bellbird.coffee/ownerRole'",
    },
  ],
};

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function stubFetch() {
  window.fetch = (input: RequestInfo | URL) => {
    const url = urlOf(input);
    // useGates (via the panel) reads the caller's role from /api/v1/members and
    // expects an array. No member row means "role unknown", which gates nothing.
    if (url.includes("/api/v1/members")) {
      return Promise.resolve(new Response(JSON.stringify([])));
    }
    if (url.endsWith("/run")) {
      return Promise.resolve(new Response(JSON.stringify(RESULTS)));
    }
    return Promise.resolve(new Response(JSON.stringify({ questions: QUESTIONS })));
  };
}

const meta = {
  title: "Templates/Axioms/QuestionsPanel",
  component: QuestionsPanel,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <Story />
        </ToastProvider>
      </QueryClientProvider>
    ),
  ],
  loaders: [
    () => {
      stubFetch();
      return Promise.resolve({});
    },
  ],
} satisfies Meta<typeof QuestionsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One pass, one inert — the score up top, inert row distinct from failing. */
export const MixedResults: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(async () => {
      await expect(canvas.getByText("1")).toBeVisible();
    });
    await expect(canvas.getByText(/inert/)).toBeVisible();
    await expect(canvas.getByText("Add the term")).toBeVisible();
  },
};
