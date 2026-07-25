import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, waitFor, within } from "storybook/test";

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
    stats: {
      entities: graph.nodes.length,
      relations: graph.edges.length,
      violations: 2,
      warnings: 3,
    },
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
    // Select a node → the inspector opens with typed relationships + wiki row.
    await userEvent.click(await canvas.findByRole("button", { name: "Square POS" }));
    const inspector = await canvas.findByRole("complementary", {
      name: "Square POS inspector",
    });
    await expect(inspector).toHaveTextContent("Component · Technology");
    await expect(inspector).toHaveTextContent("bellbird:component/square-pos");
    await expect(inspector).toHaveTextContent("Serving");
    await expect(inspector).toHaveTextContent("Wiki page:");
    // Relationship click-through re-targets the inspector.
    await userEvent.click(within(inspector).getByRole("button", { name: "Payments API" }));
    await expect(
      await canvas.findByRole("complementary", { name: "Payments API inspector" }),
    ).toBeInTheDocument();
  },
};

export const LegendFilterGreysOut: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Component\b/ }));
    await waitFor(() => {
      expect(
        canvasElement.querySelector('[data-node-id="cmp-square"]'),
      ).toHaveClass("gc-dim");
    });
    // Grey-out, not hide — and other kinds stay lit.
    await expect(
      canvasElement.querySelector('[data-node-id="dom-foh"]'),
    ).not.toHaveClass("gc-dim");
    // Reset clears the filter.
    await userEvent.click(canvas.getByRole("button", { name: "reset" }));
    await waitFor(() => {
      expect(
        canvasElement.querySelector('[data-node-id="cmp-square"]'),
      ).not.toHaveClass("gc-dim");
    });
  },
};

export const DragMovesNode: Story = {
  play: async ({ canvas, canvasElement }) => {
    const handle = await canvas.findByRole("button", { name: "Square POS" });
    const nodeGroup = () => canvasElement.querySelector('[data-node-id="cmp-square"]');
    const before = nodeGroup()?.getAttribute("transform");
    fireEvent.pointerDown(handle, { clientX: 400, clientY: 300, pointerId: 7 });
    fireEvent.pointerMove(handle, { clientX: 460, clientY: 340, pointerId: 7 });
    fireEvent.pointerUp(handle, { clientX: 460, clientY: 340, pointerId: 7 });
    await waitFor(() => {
      expect(nodeGroup()?.getAttribute("transform")).not.toBe(before);
    });
  },
};

export const NewEntityFlow: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "New entity" }));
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
    await userEvent.click(await canvas.findByRole("button", { name: "Square POS" }));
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
  play: async ({ canvas, canvasElement, userEvent }) => {
    // Ask → canned grounded answer + canvas spotlight (non-matches dim).
    await userEvent.click(canvas.getByRole("button", { name: "Ask" }));
    await expect(
      await canvas.findByText(/entities are directly linked to Square POS/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(canvasElement.querySelector('[data-node-id="cmp-square"]')).toHaveClass(
        "gc-spot",
      );
    });
    await userEvent.click(canvas.getByRole("button", { name: "Close answer" }));
  },
};

export const ViewToggleKeepsSelection: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    // Select a node in 2D.
    await userEvent.click(await canvas.findByRole("button", { name: "Square POS" }));
    await expect(
      await canvas.findByRole("complementary", { name: "Square POS inspector" }),
    ).toBeInTheDocument();
    // Switch to 3D → the 2D canvas swaps out for the WebGL strata view, and the
    // inspector (selection) survives the switch.
    await userEvent.click(canvas.getByRole("button", { name: "3D" }));
    await waitFor(() => {
      expect(canvasElement.querySelector('[aria-label="3D strata view"]')).not.toBeNull();
    });
    await expect(canvasElement.querySelector('[aria-label="Model graph"]')).toBeNull();
    await expect(
      canvas.getByRole("complementary", { name: "Square POS inspector" }),
    ).toBeInTheDocument();
    // Back to 2D → still selected (maintained both directions).
    await userEvent.click(canvas.getByRole("button", { name: "2D" }));
    await waitFor(() => {
      expect(canvasElement.querySelector('[aria-label="Model graph"]')).not.toBeNull();
    });
    await expect(
      canvas.getByRole("complementary", { name: "Square POS inspector" }),
    ).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { ready: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Laying out the graph…")).toBeInTheDocument();
  },
};
