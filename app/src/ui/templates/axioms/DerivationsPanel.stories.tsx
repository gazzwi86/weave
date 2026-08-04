import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { MAIN_GRAPH } from "@/lib/store/triples";
import type {
  DerivationRunDetailView,
  DerivationRunsResponse,
} from "@/lib/schemas/reason";

import { DerivationsPanel } from "./DerivationsPanel";

/**
 * DerivationsPanel.stories — Phase 3b task 2. Self-contained rather than
 * folded into AxiomsTemplate.stories.tsx on purpose: three sibling worktrees
 * (Derivations/Vocabulary/Questions) each ship "a story" in the same fan-out
 * window, and a shared stories file is exactly the collision §19.6 fans
 * this work out to avoid (same reasoning as each panel's own derive file).
 */

const RUN: DerivationRunDetailView = {
  id: "run-1",
  graph: MAIN_GRAPH,
  status: "done",
  requestedBy: "reasoner",
  startedAt: "2026-08-04T09:00:00Z",
  finishedAt: "2026-08-04T09:00:04Z",
  iterations: 2,
  derived: 2,
  detail: null,
  facts: [
    {
      runId: "run-1",
      seq: 0,
      axiomIri: "urn:weave:policy:axiom:owned-governed",
      iteration: 1,
      s: "urn:weave:e:payments-api",
      p: "urn:weave:governed",
      o: "true",
      oKind: "Literal",
      oDatatype: "http://www.w3.org/2001/XMLSchema#boolean",
      oLang: "",
      premises: {},
      status: "pending",
      sentence: "Payments API is governed",
      monotonic: true,
      monotonicDetail: null,
    },
    {
      runId: "run-1",
      seq: 1,
      axiomIri: "urn:weave:policy:axiom:owned-governed",
      iteration: 1,
      s: "urn:weave:e:till-sync",
      p: "urn:weave:governed",
      o: "true",
      oKind: "Literal",
      oDatatype: "http://www.w3.org/2001/XMLSchema#boolean",
      oLang: "",
      premises: {},
      status: "pending",
      sentence: "Till Sync is governed",
      monotonic: true,
      monotonicDetail: null,
    },
  ],
};

const RUNS: DerivationRunsResponse = {
  runs: [
    {
      id: RUN.id,
      graph: RUN.graph,
      status: RUN.status,
      requestedBy: RUN.requestedBy,
      startedAt: RUN.startedAt,
      finishedAt: RUN.finishedAt,
      iterations: RUN.iterations,
      derived: RUN.derived,
      detail: RUN.detail,
    },
  ],
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function fetchStub(): typeof fetch {
  return (input) => {
    const url = urlOf(input);
    if (url.includes("/api/v1/derivations/runs/run-1")) {
      return Promise.resolve(jsonResponse(RUN));
    }
    if (url.includes("/api/v1/derivations/runs")) {
      return Promise.resolve(jsonResponse(RUNS));
    }
    return Promise.resolve(jsonResponse({}));
  };
}

const meta = {
  title: "Templates/Axioms/DerivationsPanel",
  component: DerivationsPanel,
  // "Edit rule and re-preview" calls useRouter() directly — opt into the
  // addon's App Router mock, same as AxiomsTemplate.stories.tsx.
  parameters: { layout: "padded", nextjs: { appDirectory: true } },
  decorators: [
    (Story) => {
      globalThis.fetch = fetchStub();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return (
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      );
    },
  ],
} satisfies Meta<typeof DerivationsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A card expanded, one fact unticked — the Apply count drops from 2 to 1. */
export const CardExpandedWithTicks: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText(/fires on 2 facts across 2 entities/)).toBeInTheDocument();
    });
    await userEvent.click(canvas.getByText(/Preview the 2 facts/));
    await expect(canvas.getByText("Payments API is governed")).toBeInTheDocument();
    await expect(canvas.getByText("safe · only adds facts")).toBeInTheDocument();
    await expect(
      canvas.getByRole("button", { name: /Apply 2 facts as one proposal/ }),
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByLabelText('Keep "Till Sync is governed"'));
    await expect(
      canvas.getByRole("button", { name: /Apply 1 facts as one proposal/ }),
    ).toBeInTheDocument();
    await expect(canvas.getByText("Till Sync is governed")).toHaveClass("line-through");
  },
};
