import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { MAIN_GRAPH } from "@/lib/store/triples";
import type {
  ApplyRunResponse,
  DerivationRunDetailView,
  DerivationRunsResponse,
  ExcludeFactsResponse,
  ProofResponse,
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
      bodyHash: null,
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
      bodyHash: null,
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

const PROOF: ProofResponse = {
  proof: {
    sentence: "Payments API is governed",
    axiomIri: "urn:weave:policy:axiom:owned-governed",
    axiomLabel: "Owned components are governed",
    staleRule: false,
    children: [
      {
        sentence: "Payments API is owned by Platform Team",
        axiomIri: null,
        axiomLabel: null,
        staleRule: false,
        children: [],
      },
      {
        sentence: "Platform Team governs Gateway",
        axiomIri: "urn:weave:policy:axiom:transitive-governance",
        axiomLabel: "Governance is transitive",
        staleRule: false,
        children: [
          {
            sentence: "Platform Team governs Payments API",
            axiomIri: null,
            axiomLabel: null,
            staleRule: false,
            children: [],
          },
        ],
      },
    ],
  },
};

function fetchStub(): typeof fetch {
  return (input) => {
    const url = urlOf(input);
    // useGates (via the panel) reads the caller's role from /api/v1/members and
    // expects an array. No member row means "role unknown", which gates nothing.
    if (url.includes("/api/v1/members")) {
      return Promise.resolve(jsonResponse([]));
    }
    if (url.includes("/proof")) {
      return Promise.resolve(jsonResponse(PROOF));
    }
    if (url.includes("/exclusions")) {
      const body: ExcludeFactsResponse = { excluded: 1 };
      return Promise.resolve(jsonResponse(body));
    }
    if (url.includes("/apply")) {
      const body: ApplyRunResponse = { proposalId: "prop-1", applied: 1, excluded: 1 };
      return Promise.resolve(jsonResponse(body));
    }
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
          <ToastProvider>
            <Story />
          </ToastProvider>
        </QueryClientProvider>
      );
    },
  ],
} satisfies Meta<typeof DerivationsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A card expanded, one fact unticked and the exclusion confirmed — the
 * Apply count drops from 2 to 1. Excluding is permanent and unconfirmed
 * clicks must not fire the mutation (council remediation T10, finding 2):
 * unchecking opens a ConfirmModal first, and only a Cancel-then-confirm
 * round trip actually excludes the fact.
 */
export const CardExpandedWithTicks: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => {
      expect(canvas.getByText(/fires on 2 facts across 2 entities/)).toBeInTheDocument();
    });
    await userEvent.click(canvas.getByText(/Preview 2 facts/));
    await expect(canvas.getByText("Payments API is governed")).toBeInTheDocument();
    await expect(canvas.getByText("safe · only adds facts")).toBeInTheDocument();
    await expect(
      canvas.getByRole("button", { name: /Apply 2 facts as one proposal/ }),
    ).toBeInTheDocument();

    // Unchecking opens the confirm modal — nothing is excluded yet.
    await userEvent.click(canvas.getByLabelText('Keep "Till Sync is governed"'));
    await expect(body.getByText(/permanent/i)).toBeInTheDocument();
    await expect(body.getByText(/never.*propose/i)).toBeInTheDocument();
    await expect(
      canvas.getByRole("button", { name: /Apply 2 facts as one proposal/ }),
    ).toBeInTheDocument();
    await expect(canvas.getByText("Till Sync is governed")).not.toHaveClass(
      "line-through",
    );

    // Cancel leaves the fact untouched.
    await userEvent.click(body.getByRole("button", { name: "Cancel" }));
    await expect(canvas.getByText("Till Sync is governed")).not.toHaveClass(
      "line-through",
    );
    // Let the dialog finish closing first. Its native `close` event is queued,
    // and if it lands after the next uncheck reopens the modal, ConfirmModal's
    // onClose shuts the new one straight away.
    await waitFor(() => {
      expect(body.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Uncheck again and confirm — now it excludes.
    await userEvent.click(canvas.getByLabelText('Keep "Till Sync is governed"'));
    await userEvent.click(await body.findByRole("button", { name: "Exclude" }));
    await expect(
      canvas.getByRole("button", { name: /Apply 1 facts as one proposal/ }),
    ).toBeInTheDocument();
    await expect(canvas.getByText("Till Sync is governed")).toHaveClass("line-through");
  },
};

/** Why? drawer over a branching proof (§19.7 task 6's "Done when"): opens
 *  from a fact row, shows the fixed `because the rule "..." fired on:`
 *  sentence at every derived node, and the asserted leaves underneath them
 *  with no further "because" clause. */
export const WhyDrawerOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByText(/fires on 2 facts across 2 entities/)).toBeInTheDocument();
    });
    await userEvent.click(canvas.getByText(/Preview 2 facts/));
    // Fact order mirrors RUN.facts: seq 0 (Payments API) renders first.
    await userEvent.click(canvas.getAllByRole("button", { name: "Why?" })[0]);
    await waitFor(() => {
      expect(
        canvas.getByText(
          'Payments API is governed because the rule "Owned components are governed" fired on: Payments API is owned by Platform Team; Platform Team governs Gateway',
        ),
      ).toBeInTheDocument();
    });
    await expect(
      canvas.getByText(
        'Platform Team governs Gateway because the rule "Governance is transitive" fired on: Platform Team governs Payments API',
      ),
    ).toBeInTheDocument();
    await expect(canvas.getAllByText("asserted").length).toBeGreaterThan(0);
  },
};
