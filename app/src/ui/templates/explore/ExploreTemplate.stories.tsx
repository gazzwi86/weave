import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import graph from "@seed/data/graph.json";
import terms from "@seed/data/terms.json";
import wiki from "@seed/data/wiki.json";

import {
  askAnswerFrom,
  inferredEdgesFrom,
  termTipsFrom,
  wikiIndexFrom,
  withStratumColors,
} from "./derive";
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
  parameters: { layout: "fullscreen" },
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
    inferredEdges: inferredEdgesFrom(graph.edges),
    askAnswer: askAnswerFrom(GRAPH),
    ready: true,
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
    // Relationship click-through re-targets the inspector.
    await userEvent.click(
      within(inspector).getByRole("button", { name: "Payments API" }),
    );
    await expect(
      await canvas.findByRole("complementary", { name: "Payments API inspector" }),
    ).toBeInTheDocument();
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
    await userEvent.selectOptions(canvas.getByLabelText("Type *"), "fact");
    await userEvent.click(canvas.getByRole("button", { name: "Add to draft" }));
    await expect(args.onCreateEntity).toHaveBeenCalledWith({
      name: "Gift card ledger",
      kind: "fact",
      domain: "Company-wide",
      description: "",
    });
    await waitFor(() => {
      expect(dialog).not.toBeVisible();
    });
    await expect(
      canvas.getByText(/“Gift card ledger” added to the draft/),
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

export const AskSpotlights: Story = {
  play: async ({ canvas, userEvent }) => {
    // Ask → canned grounded answer; the spotlight set dims the 3D scene
    // (material opacity — asserted in solids3d.test, not against the DOM).
    await userEvent.click(canvas.getByRole("button", { name: "Ask" }));
    await expect(
      await canvas.findByText(/entities are directly linked to Square POS/),
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Close answer" }));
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
