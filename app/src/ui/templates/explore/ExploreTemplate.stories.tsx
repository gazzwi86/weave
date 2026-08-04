import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import graph from "@seed/data/graph.json";
import terms from "@seed/data/terms.json";
import wiki from "@seed/data/wiki.json";

import { GATE_REASONS, NO_KEY_REASON } from "@ui/templates/permissions";

import {
  askAnswerFromResult,
  termTipsFrom,
  wikiIndexFrom,
  withStratumColors,
} from "./derive";
import { draftsFrom, entityChange, relationshipChange } from "./drafts";
import { ExploreTemplate } from "./ExploreTemplate";
import type { ExploreGraphData } from "./types";

// Same derivations the route container runs — stories bind the template to the
// real mock JSON, no fetching (numbers stay honest: 43 nodes / 60 edges).
const GRAPH: ExploreGraphData = {
  strata: withStratumColors(graph.strata),
  kinds: graph.kinds,
  connectors: graph.connectors,
  nodes: graph.nodes,
  edges: graph.edges,
};

const meta = {
  title: "Templates/Explore",
  component: ExploreTemplate,
  // ExploreTemplate reads/writes `?select=`/`?isolateKind=`/`?stratum=` via
  // next/navigation — appDirectory mounts the app-router mocks those hooks need.
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true } },
  decorators: [
    (Story) => (
      <ToastProvider>
        <div style={{ height: "100dvh" }}>
          <Story />
        </div>
      </ToastProvider>
    ),
  ],
  args: {
    graph: GRAPH,
    versions: graph.versions,
    currentVersion: graph.currentVersion,
    termTips: termTipsFrom(terms),
    wikiPages: wikiIndexFrom(wiki.pages),
    // A stand-in for the reasoner's own edges (Phase 4 task 6 now reads
    // these from `urn:weave:graph:derived` server-side, so there is nothing
    // left to derive client-side here) — one plausible transitive fact over
    // real seeded node ids, dashed on the canvas same as a live run's.
    inferredEdges: [{ source: "dom-admin", target: "task-drink", connector: "owns" }],
    ready: true,
    onAsk: fn(),
    onCreateEntity: fn(),
    onCreateRelationship: fn(),
    onDraftTerm: fn(),
    onOpenVersions: fn(),
    onOpenWikiPage: fn(),
  },
} satisfies Meta<typeof ExploreTemplate>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    // Select a node (via the 3D view's keyboard-accessible node list) → the
    // inspector opens with typed relationships + wiki row.
    await userEvent.click(await canvas.findByRole("button", { name: /^Square POS —/ }));
    const inspector = await canvas.findByRole("complementary", {
      name: "Square POS inspector",
    });
    await expect(inspector).toHaveTextContent("Component · Technology");
    await expect(inspector).toHaveTextContent("bellbird:component/square-pos");
    await expect(inspector).toHaveTextContent("Serving");
    await expect(inspector).toHaveTextContent("Wiki page:");
    // Relationship click-through re-targets the inspector — selectNode() ran
    // again, pushing the new id onto `?select=` (see IsolateKindFromUrl for
    // the URL-driven direction of this same wiring).
    await userEvent.click(
      within(inspector).getByRole("button", { name: "Payments API" }),
    );
    await expect(
      await canvas.findByRole("complementary", { name: "Payments API inspector" }),
    ).toBeInTheDocument();
  },
};

/**
 * The command palette's "isolate to kind" fires `?isolateKind=<id>` — Explore
 * applies it via the legend's own isolate mechanics (same isolateToggle the
 * legend's hover-"only" button calls) and shows a dismissible "Only: X ✕"
 * chip driven off the resulting filter state.
 */
export const IsolateKindFromUrl: Story = {
  parameters: { nextjs: { navigation: { query: { isolateKind: "component" } } } },
  play: async ({ canvas }) => {
    const chip = await canvas.findByText("Only: Component");
    await expect(chip).toBeInTheDocument();
    // The row this isolates reads pressed (isolated), same as a legend "only" click.
    await expect(canvas.getByRole("button", { name: /^Component\b/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
};

/** Dismissing the isolate chip clears the underlying filter — the row un-isolates. */
export const ClearIsolateChip: Story = {
  parameters: { nextjs: { navigation: { query: { isolateKind: "component" } } } },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByText("Only: Component");
    await userEvent.click(canvas.getByRole("button", { name: "Remove Only: Component" }));
    await waitFor(() => {
      expect(canvas.queryByText("Only: Component")).toBeNull();
    });
    await expect(canvas.getByRole("button", { name: /^Component\b/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
};

/** Legend toggles stay wired — the row reports its id and reset reappears. */
export const LegendFilterToggles: Story = {
  play: async ({ canvas, userEvent }) => {
    const row = canvas.getByRole("button", { name: /^Component\b/ });
    await userEvent.click(row);
    // Grey-out, not hide: the row stays listed, reading as un-pressed.
    await expect(row).toHaveAttribute("aria-pressed", "false");
    // Reset clears the filter.
    await userEvent.click(canvas.getByRole("button", { name: "reset" }));
    await expect(row).toHaveAttribute("aria-pressed", "true");
  },
};

/*
 * ── DRAFTS ──────────────────────────────────────────────────────────────────
 * "Add to draft" stages a proposal change (.SPEC.md §4) and the canvas reads the
 * staged-but-unmerged ones back, so these two stories are the two halves of that:
 * the call the drawer makes, and what a fresh mount renders from what came back.
 */
const DRAFT_ENTITY = entityChange({
  name: "Gift card ledger",
  kind: "dataset",
  domain: "Company-wide",
  description: "Balances by card, drafted on the canvas.",
});
const DRAFT_LINK = relationshipChange(
  { source: "cmp-square", connector: "manages", target: "draft-gift-card-ledger" },
  [
    ...graph.nodes,
    {
      id: "draft-gift-card-ledger",
      name: "Gift card ledger",
      iri: "bellbird:dataset/gift-card-ledger",
    },
  ],
  "Manages",
);

/** The proposal rows those two changes become — what GET /proposals answers with. */
const STAGED = [DRAFT_ENTITY, DRAFT_LINK].flatMap((change) =>
  change === null ? [] : [{ ...change, reviewed: false }],
);

/**
 * THE REGRESSION TEST for the old client-only state: this template is mounted
 * fresh, with no interaction at all, and the drafted entity and relationship are
 * on the canvas — because they were rebuilt from the staged proposal changes, the
 * way the container rebuilds them after a reload.
 */
export const DraftSurvivesReload: Story = {
  args: (() => {
    const drafts = draftsFrom(STAGED, graph.nodes);
    return {
      graph: {
        ...GRAPH,
        nodes: [...graph.nodes, ...drafts.nodes],
        edges: [...graph.edges, ...drafts.edges],
      },
    };
  })(),
  play: async ({ args, canvas }) => {
    const node = await canvas.findByRole("button", { name: /^Gift card ledger —/ });
    await expect(node).toBeInTheDocument();
    // Rebuilt, not re-entered: nothing on this screen was clicked.
    await expect(args.onCreateEntity).not.toHaveBeenCalled();
    await expect(args.onCreateRelationship).not.toHaveBeenCalled();
    // And the drafted edge came back too — the inspector lists it as a relation.
    await expect(draftsFrom(STAGED, graph.nodes).edges).toEqual([
      { source: "cmp-square", target: "draft-gift-card-ledger", connector: "manages" },
    ]);
  },
};

export const NewEntityFlow: Story = {
  // The "New entity" button moved to Topbar in the header refit (impl-sync
  // 2026-07-31: Topbar, src/ui/organisms/topbar/Topbar.tsx) — it's a sibling of
  // this template now, not a descendant, so this story drives the drawer the
  // way Topbar's click actually does: via `openNewEntityToken`, the same
  // `?newEntity=` query token WorkspaceChrome bumps on every click.
  args: { openNewEntityToken: "story-open" },
  play: async ({ args, canvas, userEvent }) => {
    const dialog = await canvas.findByRole("dialog");
    // Validation blocks an empty save with inline messages.
    await userEvent.click(canvas.getByRole("button", { name: "Add to draft" }));
    await expect(canvas.getByText("Give the entity a name.")).toBeInTheDocument();
    await expect(canvas.getByText("Pick a type.")).toBeInTheDocument();
    await expect(args.onCreateEntity).not.toHaveBeenCalled();
    // Fill and save → callback + toast.
    await userEvent.type(canvas.getByLabelText("Name *"), "Gift card ledger");
    await userEvent.selectOptions(canvas.getByLabelText("Type *"), "dataset");
    await userEvent.click(canvas.getByRole("button", { name: "Add to draft" }));
    await expect(args.onCreateEntity).toHaveBeenCalledWith({
      name: "Gift card ledger",
      kind: "dataset",
      domain: "Company-wide",
      description: "",
    });
    await waitFor(() => {
      expect(dialog).not.toBeVisible();
    });
    // The toast waits for the staging POST to land — a success before it would be
    // a claim the next reload contradicts, so it is asserted as an ASYNC arrival.
    await expect(
      await canvas.findByText(/“Gift card ledger” staged as a draft/),
    ).toBeInTheDocument();
  },
};

export const AddRelationshipFromInspector: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Square POS —/ }));
    await userEvent.click(
      await canvas.findByRole("button", { name: "+ Add relationship" }),
    );
    // Source arrives prefilled with the selected node.
    const source = await canvas.findByLabelText("Source *");
    await expect(source).toHaveValue("cmp-square");
    await userEvent.selectOptions(canvas.getByLabelText("Connector type"), "manages");
    await userEvent.selectOptions(canvas.getByLabelText("Target *"), "fact-loyal");
    await userEvent.click(canvas.getByRole("button", { name: "Add to draft" }));
    await expect(args.onCreateRelationship).toHaveBeenCalledWith({
      source: "cmp-square",
      connector: "manages",
      target: "fact-loyal",
    });
  },
};

/** A Reader holds no `stage` — the inspector's "+ Add relationship" stays
 *  visible but disabled, with a reason (contrast the Topbar/palette New menu,
 *  which hides its entries instead). */
export const GatedForReader: Story = {
  args: { gates: { stage: GATE_REASONS.stage } },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Square POS —/ }));
    const addRelationship = await canvas.findByRole("button", {
      name: "+ Add relationship",
    });
    await expect(addRelationship).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(addRelationship);
    await expect(args.onCreateRelationship).not.toHaveBeenCalled();
    await expect(canvas.getByText(GATE_REASONS.stage)).toBeInTheDocument();
  },
};

/*
 * ── ASK ─────────────────────────────────────────────────────────────────────
 * impl-sync 2026-07-31: the ask pill moved to the ⌘K palette's Ask row — these
 * stories now drive it the way the palette actually does, via `askQuestion`
 * (the `?ask=` query token), not a local input. /api/v1/ask still posts and
 * this still shows what came back. Three stories, the three states that
 * response has: an answer, an honest non-answer, and no model key at all.
 */
const BELLBIRD = "https://ont.bellbird.coffee/";
const ANSWERED = askAnswerFromResult(
  {
    sparql: `SELECT ?entity WHERE {\n  GRAPH <urn:weave:graph:main> { <${BELLBIRD}component/square-pos> ?rel ?entity }\n}`,
    repaired: false,
    result: {
      form: "SELECT",
      tookMs: 12,
      truncated: false,
      vars: ["entity"],
      rows: [{ entity: `${BELLBIRD}event/order-placed` }],
    },
  },
  GRAPH,
);

export const AskSpotlights: Story = {
  args: { askAnswer: ANSWERED, askQuestion: "what does Square POS serve?" },
  play: async ({ args, canvas, userEvent }) => {
    await expect(args.onAsk).toHaveBeenCalledWith("what does Square POS serve?");
    // The answer is the real result, counted — never a sentence about a fixture.
    await expect(
      await canvas.findByText(
        "1 binding from the published graph. 1 matching entity highlighted on the canvas.",
      ),
    ).toBeInTheDocument();
    // The generated query is inspectable, verbatim.
    await userEvent.click(canvas.getByRole("button", { name: "Generated SPARQL" }));
    await expect(await canvas.findByText(/GRAPH <urn:weave:graph:main>/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Close answer" }));
  },
};

/** The query ran and matched nothing, or could not run — /ask says which, and so does this. */
export const AskCouldNotRun: Story = {
  args: {
    askQuestion: "list everything",
    askAnswer: askAnswerFromResult(
      { sparql: "SELECT ?x WHERE { ?x ?y ?z", repaired: true },
      GRAPH,
    ),
    askNote:
      "The generated query could not run: Parse error at line 1 — expected '}' before end of input.",
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("The generated query could not run."),
    ).toBeVisible();
    await expect(canvas.getByText(/Parse error at line 1/)).toBeVisible();
  },
};

/**
 * No model key: a question that arrives via `askQuestion` while `gates.ask` is
 * set never reaches `onAsk` — the SAME `Gates` map every other AI surface uses,
 * just surfaced as a toast now the control isn't a local input to disable (see
 * ExploreTemplate's `useOpenOnToken(props.askQuestion, …)`, and AskTemplate's
 * own NoModelKey for the pattern this mirrors).
 */
export const AskNoModelKey: Story = {
  args: { gates: { ask: NO_KEY_REASON }, askQuestion: "list everything" },
  play: async ({ args, canvas }) => {
    await waitFor(() => expect(canvas.getByText(NO_KEY_REASON)).toBeVisible());
    await expect(args.onAsk).not.toHaveBeenCalled();
  },
};

/**
 * §5's core pivot gesture: expand the selection's neighbours one link type at a
 * time, then expand again from what lit up. Everything else greys out (Bloom's
 * grey-out-never-hide rule), so the walk stays in the context of the whole graph.
 */
export const SearchAroundPivot: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Square POS —/ }));
    const group = await canvas.findByRole("group", {
      name: "Expand neighbours by link type",
    });
    await userEvent.click(within(group).getByRole("button", { name: /Serving/ }));
    // Square POS serves two things, so three nodes are lit and the rest dim.
    await expect(await canvas.findByText(/3 lit · Serving/)).toBeVisible();
    // Pivot: select a node the expansion lit, expand again — the set GROWS.
    const inspector = await canvas.findByRole("complementary", {
      name: "Square POS inspector",
    });
    await userEvent.click(
      within(inspector).getByRole("button", { name: "Order placed" }),
    );
    const group2 = await canvas.findByRole("group", {
      name: "Expand neighbours by link type",
    });
    await userEvent.click(within(group2).getByRole("button", { name: /Serving/ }));
    await expect(await canvas.findByText(/^[4-9] lit · Serving$/)).toBeVisible();
    // And there is a way back out.
    await userEvent.click(canvas.getByRole("button", { name: "Clear" }));
  },
};

/** A brand-new workspace's canvas — the first-run state, not a broken screen. */
export const EmptyGraph: Story = {
  args: {
    graph: { ...GRAPH, nodes: [], edges: [] },
    inferredEdges: [],
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Nothing on the canvas yet")).toBeVisible();
  },
};
